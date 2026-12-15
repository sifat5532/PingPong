import {pool} from '../db/pool.js';

export async function updateDeviceLastSeen(deviceId) {
    const now = new Date();
    await pool.query('UPDATE devices SET last_active_at = $1 WHERE id = $2', [now, deviceId]);
}

export async function updateUserLastSeen(user_id){
    const { rows } = await pool.query(
        `UPDATE users SET last_seen_at = now() WHERE 
        id = $1 RETURNING last_seen_at , COALESCE((settings->>'hide_last_seen')::boolean , false)
        AS hidden` , [user_id]
    );
    return rows[0];
}
export async function findPresence(user_id){
    const { rows } = await pool.query(
        `SELECT last_seen_at , COALESCE((settings->>'hide_last_seen')::boolean , false) AS hidden
        FROM users WHERE id = $1` ,
        [user_id]
    );
    if(!rows)   return null;
    return rows[0];

}
