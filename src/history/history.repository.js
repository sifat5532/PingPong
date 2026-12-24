import { pool } from "../db/pool.js";

export async function getTransferCodeByUserId(userId, deviceId) {
    const query = `
        SELECT id, user_id, device_id, expires_at, created_at
        FROM history_transfer
        WHERE user_id = $1 AND device_id = $2
        ORDER BY id DESC
        LIMIT 1
    `;
    const result = await pool.query(query, [userId, deviceId]);
    return result.rows[0];
}

export async function deleteTransferCodeByUserId(id) {
    const query = `
        DELETE FROM history_transfer
        WHERE id = $1
    `;
    await pool.query(query, [id]);
}

export async function insertTransferCode({ userId, deviceId, hashedTransferCode, expiresAt, createdAt }) {
    const query = `
        INSERT INTO history_transfer (user_id, device_id, hashed_transfer_code, expires_at, created_at)
        VALUES ($1, $2, $3, $4, $5)
    `;
    await pool.query(query, [userId, deviceId, hashedTransferCode, expiresAt, createdAt]);
}

export async function getTransferCodeByHashedCode(hashedTransferCode) {
    const query = `
        SELECT user_id, device_id, expires_at, created_at
        FROM history_transfer
        WHERE hashed_transfer_code = $1
    `;
    const result = await pool.query(query, [hashedTransferCode]);
    return result.rows[0];
}


export async function lockTransferCode(db, { hashedTransferCode }) {
    const { rows } = await db.query(
        `SELECT id, user_id, device_id, expires_at
         FROM history_transfer
         WHERE hashed_transfer_code = $1 AND used_at IS NULL
         FOR UPDATE`,
        [hashedTransferCode]
    );
    return rows[0];
}

export async function markTransferCodeAsUsed(db, { id }) {
    await db.query(`UPDATE history_transfer SET used_at = now() WHERE id = $1`, [id]);
}

export async function countLoggedInDevices(db, { user_id }) {
    const { rows } = await db.query(
        `SELECT COUNT(*) FROM devices WHERE user_id = $1 AND revoked_at IS NULL`,
        [user_id]
    );
    return parseInt(rows[0].count, 10);
}

export async function insertDevice(db, { user_id, device_name, platform, fcm_token, public_key }) {
    const { rows } = await db.query(
        `INSERT INTO devices (user_id, device_name, platform, fcm_token, public_key)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, user_id, device_name, platform, public_key`,
        [user_id, device_name, platform, fcm_token, public_key]
    );
    return rows[0];
}

export async function insertRefreshToken(db, { device_id, token_hash, refresh_expires_at }) {
    await db.query(
        `INSERT INTO refresh_tokens (device_id, token_hash, refresh_expires_at)
         VALUES ($1, $2, $3)`,
        [device_id, token_hash, refresh_expires_at]
    );
}

export async function getDevicePublicKey(db, { device_id }) {
    const { rows } = await db.query(`SELECT public_key FROM devices WHERE id = $1`, [device_id]);
    return rows[0]?.public_key;
}


export async function revokeDevicesByFcmToken(db, { fcm_token }) {
    const { rows } = await db.query(
        `UPDATE devices SET revoked_at = now(), fcm_token = NULL
         WHERE fcm_token = $1 AND revoked_at IS NULL
         RETURNING id, user_id, device_name, public_key, platform`,
        [fcm_token]
    );
    return rows;
}