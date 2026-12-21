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
    const { rows } =await db.query(
        `UPDATE devices SET revoked_at = now(), fcm_token = NULL
         WHERE fcm_token = $1 AND revoked_at IS NULL
         RETURNING id, user_id, device_name , public_key , platform`,
        [fcm_token]
    );
    return rows;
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
    const { rows } = await db.query(
        `UPDATE devices
         SET revoked_at = now(), fcm_token = NULL
         WHERE id = $1 AND revoked_at IS NULL
         RETURNING id, user_id, device_name , public_key , platform`,
        [device_id]
    );
        return rows[0] ?? null;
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

export async function getUserConvo({user_id}){
  const { rows } = await pool.query(
    `SELECT  c.id AS conversation_id , c.type , 
    c.direct_key , c.name , c.picture_url , c.created_by , c.created_at
    FROM conversations c 
    JOIN conversation_members cm ON cm.conversation_id = c.id   
    WHERE cm.user_id = $1 AND cm.left_at IS null` ,
    [user_id]
  );
  return rows ? rows : [];
}
export async function getUserConvoMembers({user_id}){
  const { rows } = await pool.query(
    `SELECT cm.conversation_id, cm.user_id, cm.role, cm.joined_at , cm.left_at
     FROM conversation_members cm
    JOIN conversation_members me ON me.conversation_id = cm.conversation_id
    WHERE me.user_id = $1  AND cm.left_at IS null AND me.left_at IS null ` ,
    [user_id]
  );
  return rows ;
}


export async function getUserConvoParticipants({user_id}){
  const { rows } = await pool.query(
    `SELECT DISTINCT u.id AS user_id , u.email , u.username , 
    u.name , u.bio , u.profile_pic_url 
    FROM users u
    JOIN conversation_members cm ON u.id = cm.user_id 
    JOIN conversation_members me ON me.conversation_id = cm.conversation_id
    WHERE me.user_id = $1 AND cm.user_id <> $1 AND cm.left_at IS null AND me.left_at IS null ` ,
    [user_id]
  );
  return rows ? rows : [];
}

export async function getUserConvoParticipantDevices({user_id}){
  const { rows } = await pool.query(
    `SELECT DISTINCT  d.id AS device_id , d.user_id , d.device_name ,  
    d.platform, d.public_key 
    FROM devices d
    JOIN conversation_members cm ON d.user_id = cm.user_id 
    JOIN conversation_members me ON me.conversation_id = cm.conversation_id
    WHERE me.user_id = $1 AND cm.user_id <> $1 AND cm.left_at IS null AND me.left_at IS null AND d.revoked_at IS NULL ` ,
    [user_id]
  );
  return rows;
}
export async function getUserOtherDevices({user_id, device_id}){
  const { rows } = await pool.query(
    `SELECT  d.id AS device_id , d.user_id , d.device_name ,  
    d.platform , d.last_active_at , d.public_key 
    FROM devices d
    WHERE d.user_id = $1 AND d.id <> $2 AND d.revoked_at IS NULL ` ,
    [user_id, device_id]
  );
  return rows ? rows : [];
}   