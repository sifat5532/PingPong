import { pool } from "../db/pool.js";

// the other person of a DIRECT conversation + my name and picture (shown on their ringing screen)
// returns null if it is not a direct conversation, I am not a member, or one of us blocked the other
export async function findCallPeer({ conversation_id, user_id }) {
    const { rows } = await pool.query(
        `SELECT other.user_id AS peer_id, u.name AS my_name, u.profile_pic_url AS my_pic
           FROM conversations c
           JOIN conversation_members me ON me.conversation_id = c.id AND me.user_id = $2 AND me.left_at IS NULL
           JOIN conversation_members other ON other.conversation_id = c.id AND other.user_id <> $2 AND other.left_at IS NULL
           JOIN users u ON u.id = me.user_id
          WHERE c.id = $1 AND c.type = 'direct'
            AND NOT EXISTS (
                SELECT 1 FROM blocks b
                 WHERE (b.blocker_id = $2 AND b.blocked_id = other.user_id)
                    OR (b.blocker_id = other.user_id AND b.blocked_id = $2)
            )`,
        [conversation_id, user_id]
    );
    return rows[0] ?? null;
}
