import { pool } from "../db/pool.js";


export async function updateUserProfilePicture(userId, filename) {
    const query = 'UPDATE users SET profile_pic_url  = $1 WHERE id = $2 RETURNING *';
    const values = [filename, userId];
    const { rows } = await pool.query(query, values);
    return rows[0];
}
export async function getUserProfilePicture(userId) {
    const query = 'SELECT profile_pic_url  FROM users WHERE id = $1';
    const values = [userId];
    const { rows } = await pool.query(query, values);
    return rows[0]?.profile_pic_url || null;
}