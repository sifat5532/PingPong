import { pool } from "../db/pool.js";

export async function IsUserMemberOfConversation(user_id, conversation_id) {
    const rows = await pool.query(
        `SELECT 1 FROM conversation_members
         WHERE user_id = $1 AND conversation_id = $2`,
        [user_id, conversation_id]
    );
    return rows.rowCount > 0;
}

export async function IsLastMessageSeqCorrect(user_id, conversation_id, last_message_seq_num) {
    const { rows } = await pool.query(
        `SELECT c.last_seq FROM conversations c
         WHERE c.id = $1`,
        [conversation_id]
    );
    if (rows.length === 0) {
        return false; // User is not a member of the conversation
    }
    const current_last_message_seq_num = rows[0].last_seq;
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

export async function lockConversation(db, { conversation_id }) {
    await db.query(`SELECT 1 FROM conversations WHERE id = $1 FOR UPDATE`, [conversation_id]);
}

export async function updateLastSeqOfConversation(db, { conversation_id }) {
    const res = await db.query(
        `UPDATE conversations
         SET last_seq = last_seq + 1
         WHERE id = $1
         RETURNING last_seq`,
        [conversation_id]
    );
    return res.rows[0].last_seq;
}

export async function insertPendingMessages(db, { event_id, conversation_id, sender_device_id, recipient_device_ids, ciphertexts, conversation_seq }) {
    const result = await db.query(
        `INSERT INTO pending_messages
            (event_id, conversation_id, sender_device_id, recipient_device_id, ciphertext, expires_at, conversation_seq)
        SELECT $1, $2, $3, r.recipient_device_id, r.ciphertext, now() + interval '30 days', $6
        FROM unnest($4::int[], $5::bytea[]) AS r(recipient_device_id, ciphertext)`,
        [
            event_id,
            conversation_id,
            sender_device_id,
            recipient_device_ids,
            ciphertexts,
            conversation_seq,
        ]
    );
    return result.rowCount === recipient_device_ids.length;
}

export async function deletePendingMsgByDeviceList(db, { event_id, conversation_id, delivered_device_ids, last_message_seq_num }) {
    await db.query(
        `DELETE FROM pending_messages
         WHERE event_id = $1 AND conversation_id = $2 AND recipient_device_id = ANY($3::int[]) AND conversation_seq = $4`,
        [event_id, conversation_id, delivered_device_ids, last_message_seq_num]
    );
}