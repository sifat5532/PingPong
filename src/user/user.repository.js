import { pool } from "../db/pool.js";

// Escape LIKE wildcards so a user typing "%" or "_" can't match everything.
function escapeLike(s) {
    return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export async function searchUsers({ requester_id, query, limit }) {
    const q = escapeLike(query.toLowerCase());
    const { rows } = await pool.query(
        `SELECT u.id AS user_id, u.username, u.name, u.bio, u.profile_pic_url
           FROM users u
          WHERE u.id <> $1
            AND (u.username LIKE $2 || '%' ESCAPE '\\'
                 OR lower(u.name) LIKE '%' || $2 || '%' ESCAPE '\\')
            AND NOT EXISTS (
                SELECT 1 FROM blocks b
                 WHERE (b.blocker_id = $1 AND b.blocked_id = u.id)
                    OR (b.blocker_id = u.id AND b.blocked_id = $1)
            )
          ORDER BY (u.username = $4) DESC,
                   (u.username LIKE $2 || '%' ESCAPE '\\') DESC,
                   u.username
          LIMIT $3`,
        [requester_id, q, limit, query.toLowerCase()]
    );
    return rows;
}

// Needed later so the client can encrypt for every device of the user it just found.
export async function getActiveDevicesOfUser(user_id) {
    const { rows } = await pool.query(
        `SELECT id AS device_id, public_key FROM devices
          WHERE user_id = $1 AND revoked_at IS NULL`,
        [user_id]
    );
    return rows;
}