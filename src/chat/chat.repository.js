import { pool } from "../db/pool.js";

export async function IsUserMemberOfConversation(user_id, conversation_id) {
    const { rows } = await pool.query(
        `SELECT 1 FROM conversation_members
         WHERE user_id = $1 AND conversation_id = $2`,
        [user_id, conversation_id]
    );
    return rows.length > 0;
}

export async function IsLastMessageSeqCorrect(user_id, conversation_id, last_message_seq_num) {
    const { rows } = await pool.query(
        `SELECT last_message_seq_num FROM conversation_members
         WHERE user_id = $1 AND conversation_id = $2`,
        [user_id, conversation_id]
    );
    if (rows.length === 0) {
        return false; // User is not a member of the conversation
    }
    const current_last_message_seq_num = rows[0].last_message_seq_num;
    return current_last_message_seq_num >= last_message_seq_num;
}

export async function getParticipantsOfConversation(conversation_id) {
    const { rows } = await pool.query(
        `SELECT user_id FROM conversation_members
         WHERE conversation_id = $1`,
        [conversation_id]
    );
    return rows.map(row => row.user_id);
}