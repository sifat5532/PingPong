import { pool } from "../db/pool.js";

export async function IsUserMemberOfConversation(user_id, conversation_id) {
    const rows = await pool.query(
        `SELECT 1 FROM conversation_members
         WHERE user_id = $1 AND conversation_id = $2 AND left_at IS NULL`,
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
         WHERE conversation_id = $1 AND left_at IS NULL`,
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

export async function areDevicesBelongToThatConvo(db, { conversation_id, recipient_device_ids }) {
    const ids = [...new Set(recipient_device_ids)]; // dedupe so the count comparison is exact
    const { rows } = await db.query(
        `SELECT COUNT(*) AS ok_count
       FROM devices d
       JOIN conversation_members cm
         ON cm.user_id = d.user_id
        AND cm.conversation_id = $1
        AND cm.left_at IS NULL
      WHERE d.id = ANY($2::int[])`,
        [conversation_id, ids]
    );

    return Number(rows[0].ok_count) === ids.length;
}

export async function updateLastDeliveredSeqOfMembers(db, { conversation_id, user_ids, last_delivered_seq_num }) {
    const result = await db.query(
        `UPDATE conversation_members
         SET last_delivered_msg_seq_num = GREATEST(last_delivered_msg_seq_num, $3)
         WHERE conversation_id = $1 AND user_id = ANY($2::int[])`,
        [conversation_id, user_ids, last_delivered_seq_num]
    );
    return result.rowCount > 0;
}

export async function updateLastSeenSeqOfMember(db, { conversation_id, user_id, last_seen_seq_num }) {
    // GREATEST + the WHERE condition make sure the seen seq num only moves forward (older or duplicate events change nothing)
    // seen also bumps the delivered seq num, because a message that was seen must have been delivered
    const result = await db.query(
        `UPDATE conversation_members
         SET last_seen_msg_seq_num = GREATEST(last_seen_msg_seq_num, $3),
             last_delivered_msg_seq_num = GREATEST(last_delivered_msg_seq_num, $3)
         WHERE conversation_id = $1 AND user_id = $2 AND last_seen_msg_seq_num < $3`,
        [conversation_id, user_id, last_seen_seq_num]
    );
    return result.rowCount > 0; // false if nothing changed
}

// all the devices of a user (needed to know which devices have no websocket, so they can get a push notification later)
export async function getActiveDeviceIdsOfUser(user_id) {
    const { rows } = await pool.query(
        `SELECT id FROM devices
         WHERE user_id = $1 AND revoked_at IS NULL`,
        [user_id]
    );
    return rows.map(row => row.id);
}

export async function getPendingMessages(db, { user_id, device_id, conversation_id }) {
    const res = await db.query(
        `SELECT pm.id, pm.event_id, pm.conversation_id, d.user_id AS sender_id, pm.sender_device_id, pm.ciphertext, pm.conversation_seq
         FROM pending_messages pm
         JOIN devices d ON pm.sender_device_id = d.id
         WHERE pm.recipient_device_id = $1 AND pm.conversation_id = $2 ORDER BY pm.id`,
        [device_id, conversation_id]
    );
    return res.rows;
}

export async function IsLastMessageSeqCorrectForDelete(user_id, device_id, conversation_id, last_message_seq_num) {
    const { rows } = await pool.query(
        `SELECT * FROM pending_messages
         WHERE conversation_id = $1 AND recipient_device_id = $2 AND conversation_seq = $3`,
        [conversation_id, device_id, last_message_seq_num]
    );
    return rows.length > 0; // if there are any pending messages for this device with the given seq num, then it's correct
}

export async function deleteReceivedMessages(db, { user_id, device_id, conversation_id, last_seq_num }) {
    const result = await db.query(
        `WITH deleted AS (
            DELETE FROM pending_messages
            WHERE conversation_id = $1
              AND recipient_device_id = $2
              AND conversation_seq <= $3
            RETURNING sender_device_id
         )
         SELECT DISTINCT d.user_id
         FROM deleted
         JOIN devices d ON d.id = deleted.sender_device_id`,
        [conversation_id, device_id, last_seq_num]
    );
    return result.rows.map(r => r.user_id);
}

export async function updateLastDeliveredSeqOfUser(db, { conversation_id, user_id, last_delivered_seq_num }) {
    const result = await db.query(
        `UPDATE conversation_members
         SET last_delivered_msg_seq_num = GREATEST(last_delivered_msg_seq_num, $3)
         WHERE conversation_id = $1 AND user_id = $2`,
        [conversation_id, user_id, last_delivered_seq_num]
    );
    return result.rowCount > 0;
}

export async function getDirectConversationByKey(pool, direct_key) {
    const { rows } = await pool.query(
        `SELECT * FROM conversations
         WHERE type = 'direct' AND direct_key = $1`,
        [direct_key]
    );
    return rows[0] || null;
}

export async function createDirectConversation(db, direct_key) {
    const { rows } = await db.query(
        `INSERT INTO conversations (type, direct_key)
         VALUES ($1, $2)
         RETURNING *`,
        ['direct', direct_key]
    );
    return rows[0];
}

export async function addMembersToConversation(pool, conversationId, userIds, adminIds = []) {
    const sql = `
    INSERT INTO conversation_members (conversation_id, user_id, role)
    SELECT $1, u.user_id, CASE WHEN u.user_id = ANY($3::int[]) THEN 'admin' ELSE 'member' END
    FROM unnest($2::int[]) AS u(user_id)
    ON CONFLICT (conversation_id, user_id) DO UPDATE
      SET left_at   = NULL,
          joined_at = now()
      WHERE conversation_members.left_at IS NOT NULL
    RETURNING conversation_id, user_id, role, joined_at, left_at;
  `;

    const { rows } = await pool.query(sql, [conversationId, userIds, adminIds]);
    return rows.length === userIds.length;
}

export async function createGroupConversation(db, name, creator_user_id) {
    const { rows } = await db.query(
        `INSERT INTO conversations (type, name, created_by)
         VALUES ($1, $2, $3)
         RETURNING *`,
        ['group', name, creator_user_id]
    );
    return rows[0];
}
export async function getConvoUsers( {  conversation_id }) {
    const { rows } = await pool.query(
        `SELECT u.id AS user_id , u.email , u.username , 
        u.name , u.profile_pic_url , u.bio ,cm.conversation_id ,cm.role , cm.joined_at
        FROM users u
        JOIN conversation_members cm ON u.id = cm.user_id
        WHERE cm.conversation_id = $1 AND left_at IS NULL `,
        [conversation_id]
    );
    return rows;
}
export async function getConvoUserDevices( { conversation_id }) {
    const { rows } = await pool.query(
        `SELECT d.id AS device_id , d.user_id , d.device_name ,  d.platform , d.last_active_at , d.public_key , cm.conversation_id
        FROM devices d
        JOIN conversation_members cm ON d.user_id = cm.user_id
        WHERE cm.conversation_id = $1 AND cm.left_at IS NULL AND d.revoked_at IS NULL `,
        [conversation_id]
    );
    return rows;
}