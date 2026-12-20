import { pool } from "../db/pool.js";

// every conversation the user is still an active member of, plus the user's own member row
export async function getConversationsOfUser({ user_id }) {
    const { rows } = await pool.query(
        `SELECT c.id AS conversation_id, c.type, c.name, c.picture_url, c.created_by, c.created_at,
                me.role AS my_role, me.muted_until, me.last_seen_msg_seq_num AS my_last_seen_seq
           FROM conversation_members me
           JOIN conversations c ON c.id = me.conversation_id
          WHERE me.user_id = $1 AND me.left_at IS NULL
          ORDER BY c.id`,
        [user_id]
    );
    return rows;
}

// all members of those conversations (left members too, so a late message from someone who left
// can still be shown) together with their public profile
export async function getMembersOfConversations({ conversation_ids }) {
    if (conversation_ids.length === 0) return [];
    const { rows } = await pool.query(
        `SELECT cm.conversation_id, cm.user_id, cm.role, cm.joined_at, cm.left_at,
                cm.last_delivered_msg_seq_num, cm.last_seen_msg_seq_num,
                u.username, u.name, u.bio, u.profile_pic_url
           FROM conversation_members cm
           JOIN users u ON u.id = cm.user_id
          WHERE cm.conversation_id = ANY($1::int[])
          ORDER BY cm.conversation_id, cm.joined_at, cm.user_id`,
        [conversation_ids]
    );
    return rows;
}