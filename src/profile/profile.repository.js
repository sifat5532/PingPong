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
export async function getUserById(userId) {
    const query = 'SELECT id, username, name, email , bio , profile_pic_url FROM users WHERE id = $1';
    const values = [userId];
    const { rows } = await pool.query(query, values);
    return rows[0] || null;
}

export async function updateUserProfile(userId, { username, name , email , bio }) {    
   await pool.query(
        `UPDATE users SET username = COALESCE($1, username), name = COALESCE($2, name), email = COALESCE($3, email), bio = COALESCE($4, bio) WHERE id = $5`,
        [username, name , email , bio , userId]
    );
}