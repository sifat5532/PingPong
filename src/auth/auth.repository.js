import e from "express";
import { pool } from "../db/pool.js";

export async function insertUser({ username, name, email, passwordHash }) {
    const { rows } = await pool.query(
        `INSERT INTO users (username, name, email, password_hash)
     VALUES ($1, $2, $3, $4)
     RETURNING id, name, username, email, created_at AS "createdAt"` ,
        [username, name, email, passwordHash]
    );
    return rows[0];
}

export async function findUserByIdentity({ identity }) {
    const { rows } = await pool.query(
        `SELECT * FROM USERS WHERE username = $1 OR email = $1`,
        [identity]
    );
    return rows[0] ?? null;
}


// Everything below takes a transaction client (`db`).
export async function lockUser(db, { user_id }) {
    await db.query(`SELECT id FROM users WHERE id = $1 FOR UPDATE`, [user_id]);
}

export async function revokeDevicesByFcmToken(db, { fcm_token }) {
    await db.query(
        `UPDATE devices SET revoked_at = now(), fcm_token = NULL
         WHERE fcm_token = $1 AND revoked_at IS NULL`,
        [fcm_token]
    );
}

export async function countLoggedInDevicesByUserId(db, { user_id }) {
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
         RETURNING id, user_id, fcm_token, public_key`,
        [user_id, device_name, platform, fcm_token, public_key]
    );
    return rows[0];
}

export async function insertRefreshToken(db, { device_id, token_hash, refresh_expires_at }) {
    const { rows } = await db.query(
        `INSERT INTO refresh_tokens (device_id, token_hash, refresh_expires_at)
         VALUES ($1, $2, $3)
         RETURNING id, device_id, refresh_expires_at`,
        [device_id, token_hash, refresh_expires_at]
    );
    return rows[0];
}

export async function findRefreshTokenByHash(db, { token_hash }) {
    const { rows } = await db.query(
        `SELECT r.*, d.user_id, d.revoked_at
         FROM refresh_tokens r
         JOIN devices d ON d.id = r.device_id
         WHERE r.token_hash = $1
         FOR UPDATE OF r`,
        [token_hash]
    );
    return rows[0] ?? null;
}

export async function revokeDeviceById(db, { device_id }) {
    const { rowCount } = await db.query(
        `UPDATE devices
         SET revoked_at = now(), fcm_token = NULL
         WHERE id = $1 AND revoked_at IS NULL`,
        [device_id]
    );
    return rowCount > 0;
}

export async function markRefreshTokenAsUsed(db, { token_hash, used_at }) {
    const { rowCount } = await db.query(
        `UPDATE refresh_tokens
         SET token_used_at = $1
         WHERE token_hash = $2 AND token_used_at IS NULL`,
        [used_at, token_hash]
    );
    return rowCount > 0;
}

export async function findActiveDevice({ device_id, user_id }) {
    const { rows } = await pool.query(
        `SELECT id, user_id FROM devices
         WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL`,
        [device_id, user_id]
    );
    return rows[0] ?? null;
}



export async function getUserConvoParticipants({user_id}){
  const { rows } = await pool.query(
    `SELECT  cm.conversation_id , cm.user_id , cm.last_delivered_msg_seq_num ,
    cm.last_seen_msg_seq_num  
    FROM conversation_members cm 
    JOIN conversation_members me ON me.conversation_id = cm.conversation_id
    WHERE me.user_id = $1 AND cm.user_id <> $1 AND cm.left_at IS null ` ,
    [user_id]
  );
  return rows ? rows : [];
}
