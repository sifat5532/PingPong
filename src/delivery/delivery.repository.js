import { pool } from "../db/pool.js";


export async function getSenderId(db , {rows}){
    if(rows.length === 0){
        return [];
    }
    const { rows: devs} = await db.query(
        `SELECT id , user_id FROM devices WHERE id = ANY($1::int[])` ,
        [[...new Set(rows.map(r => r.sender_device_id))]]
    );
    const senderMap = new Map(devs.map(d => [d.id, d.user_id]));
    return rows.map(r => ({
        ...r,
        sender_user_id: senderMap.get(r.sender_device_id) || null
    }));

}
export async function getPendingMessagesForDevice(db, { device_id, after_id, limit }) {
    const { rows } = await db.query(
        `SELECT pm.id, pm.event_id, pm.conversation_id, pm.sender_device_id,
                d.user_id AS sender_id, pm.ciphertext, pm.conversation_seq
           FROM pending_messages pm
           JOIN devices d ON d.id = pm.sender_device_id
          WHERE pm.recipient_device_id = $1 AND pm.id > $2 AND pm.expires_at > now()
          ORDER BY pm.id
          LIMIT $3`,
        [device_id, after_id, limit]
    );
    return rows;
}

export async function deletePendingMessagesByIds(db, {device_id , ids }) {
    if (ids.length === 0) return [];
   const { rows } = await db.query(
        `DELETE FROM pending_messages
         WHERE recipient_device_id = $1 AND id = ANY($2::int[]) 
          RETURNING id, event_id, conversation_id, sender_device_id, conversation_seq`,
        [device_id, ids]
    );
    return getSenderId(db , {rows});
}
