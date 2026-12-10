import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from '../db/pool.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATION_DIR = path.resolve(__dirname, '../../migration');
const LOCK_KEY = 727001; // arbitrary number, stops two migrate runs overlapping

const CREATE_MIGRATION_TABLE = `
CREATE TABLE IF NOT EXISTS db_migration (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    version VARCHAR(50) NOT NULL, -- e.g. '0001' or '2026.12.10.01'
    description VARCHAR(255) NOT NULL,
    checksum CHAR(64), -- sha256 hex of the migration file, detects edited migrations
    applied_by VARCHAR(63) NOT NULL DEFAULT current_user,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    execution_time_ms INTEGER,
    success BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT db_migration_version_key UNIQUE (version),
    CONSTRAINT db_migration_version_not_blank CHECK (char_length(btrim(version)) > 0),
    CONSTRAINT db_migration_checksum_format CHECK (
        checksum IS NULL
        OR checksum ~ '^[0-9a-f]{64}$'
    ),
    CONSTRAINT db_migration_exec_time_check CHECK (
        execution_time_ms IS NULL
        OR execution_time_ms >= 0
    )
)`;

// "001initialSchema.sql" -> { version: '001', description: 'initialSchema' }
// "2026.12.10.01_add_users.sql" -> { version: '2026.12.10.01', description: 'add_users' }
function parseFileName(file) {
    const match = file.match(/^(\d[\d.]*)(?:[_-]?(.*))?\.sql$/);
    if (!match) return null;
    return {
        file,
        version: match[1],
        description: match[2] || match[1],
    };
}

// Compare versions segment by segment: '2' < '10', '001' < '002'
function compareVersions(a, b) {
    const pa = a.split('.').map(Number);
    const pb = b.split('.').map(Number);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
        const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
        if (diff !== 0) return diff;
    }
    return 0;
}

const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

async function readMigrationFiles() {
    const names = await fs.readdir(MIGRATION_DIR);
    const migrations = [];

    for (const name of names) {
        if (!name.endsWith('.sql')) continue;
        const parsed = parseFileName(name);
        if (!parsed) {
            console.warn(`Skipping "${name}": file name must start with a version number.`);
            continue;
        }
        const sql = await fs.readFile(path.join(MIGRATION_DIR, name), 'utf8');
        migrations.push({ ...parsed, sql, checksum: sha256(sql) });
    }

    migrations.sort((a, b) => compareVersions(a.version, b.version));
    return migrations;
}

async function migrate() {
    const client = await pool.connect();

    try {
        await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);

        // 1. Make sure the tracking table exists
        await client.query(CREATE_MIGRATION_TABLE);

        // 2. Find the last applied migration
        const { rows: lastRows } = await client.query(
            'SELECT version FROM db_migration WHERE success = TRUE ORDER BY id DESC LIMIT 1'
        );
        const lastVersion = lastRows[0]?.version ?? null;
        console.log(`Last applied migration: ${lastVersion ?? 'none'}`);

        // 3. Verify already-applied files were not edited
        const { rows: appliedRows } = await client.query(
            'SELECT version, checksum FROM db_migration WHERE success = TRUE'
        );
        const applied = new Map(appliedRows.map((r) => [r.version, r.checksum]));

        const migrations = await readMigrationFiles();

        for (const m of migrations) {
            const savedChecksum = applied.get(m.version);
            if (savedChecksum && savedChecksum !== m.checksum) {
                throw new Error(
                    `Migration ${m.version} (${m.file}) was edited after being applied. ` +
                    `Create a new migration instead of changing an old one.`
                );
            }
        }

        // 4. Run everything newer than the last applied version
        const pending = migrations.filter(
            (m) => lastVersion === null || compareVersions(m.version, lastVersion) > 0
        );

        if (pending.length === 0) {
            console.log('Database is up to date.');
            return;
        }

        for (const m of pending) {
            const start = Date.now();
            console.log(`Applying ${m.version} - ${m.description}...`);

            try {
                await client.query('BEGIN');
                await client.query(m.sql);
                await client.query(
                    `INSERT INTO db_migration (version, description, checksum, execution_time_ms)
                     VALUES ($1, $2, $3, $4)`,
                    [m.version, m.description, m.checksum, Date.now() - start]
                );
                await client.query('COMMIT');
                console.log(`Applied ${m.version} in ${Date.now() - start}ms.`);
            } catch (err) {
                await client.query('ROLLBACK');
                throw new Error(`Migration ${m.version} failed: ${err.message}`);
            }
        }

        console.log('Migration completed successfully.');
    } finally {
        await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => { });
        client.release();
    }
}

migrate()
    .catch((err) => {
        console.error('Migration script encountered an error:', err);
        process.exitCode = 1;
    })
    .finally(async () => {
        await pool.end();
    });