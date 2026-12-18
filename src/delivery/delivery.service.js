import * as chatRepo from '../chat/chat.repository.js';
import * as deliveryRepo from './delivery.repository.js';
import {  getSocketsByUserId } from '../ws/connection.manager.js';

import { pool , withTransaction} from '../db/pool.js';

export function toReceivePayload(row) {
    return {
        event_id: row.event_id,
        conversation_id: row.conversation_id,
        sender_id: row.sender_id,
        sender_device_id: row.sender_device_id,
        ciphertext: Buffer.isBuffer(row.ciphertext) ? row.ciphertext.toString('base64') : row.ciphertext,
        conversation_seq: row.conversation_seq,
    };
}
export async function fetchPending({device_id ,  after_id = 0 , limit = 100}){
    const rows = await deliveryRepo.getPendingMessagesForDevice(pool, { device_id, after_id, limit });
    return {
        messages: rows.map(r => ({pending_id: r.id, ...toReceivePayload(r) })),
        next_cursor: rows.length > 0 ? rows[rows.length - 1].pending_id : null,
        has_more: rows.length === limit,
    }
}
export async function finalizePendingDelivered(db , { user_id , deletedRows}){
    const best = new Map();
    for (const r of deletedRows) {
        if(r.sender_id === user_id)  continue; // skip the sender's own devices
        const key = `${r.conversation_id}:${r.sender_id}`;
        const existing = best.get(key);
        if (!existing || r.conversation_seq > existing.conversation_seq) {
            best.set(key, r);
        }

    }
    // fixed lock order, so two concurrent acks can't deadlock on conversation_members rows
    const ordered = [...best.values()].sort((a, b) => a.conversation_id - b.conversation_id);

    const notifications = [];
    for(const r of ordered){
        const changed = await chatRepo.updateLastDeliveredSeqOfMembers(db , {
            conversation_id: r.conversation_id,
            user_ids: [user_id],
            last_delivered_seq_num: r.conversation_seq,
        });
        if (changed)  notifications.push({sender_user_id: r.sender_id , row: r});

}
   return notifications; 
}
function sendNotifications(notifications , recipient_user_id){
    for(const {sender_user_id , row} of notifications){
        notifySenderDelivered(sender_user_id , row , recipient_user_id);
    }}
function notifySenderDelivered(sender_user_id , row , recipient_user_id){
    const msg = JSON.stringify({
        type: 'trigger',
        event: 'message:delivered',
        data: {
            event_id: row.event_id,
            conversation_id: row.conversation_id,
            conversation_seq: row.conversation_seq,
            user_id: recipient_user_id,
        },
    });
    getSocketsByUserId(sender_user_id)?.forEach(s => { if (s.readyState === 1) s.send(msg); });
    // sender offline: the status is already in the DB, and a push can wake the device up later
}
export async function ackByIds({ device_id , user_id , ids }){
    const { count , notifications} = await withTransaction(async (db) => {
        const deletedRows = await deliveryRepo.deletePendingMessagesByIds(db , { device_id , ids });
        const notifications = await finalizePendingDelivered(db , { user_id , deletedRows });
        return { count: deletedRows.length , notifications };
    });
    sendNotifications(notifications , user_id);
    return count;
}
// when user is send msg directly to the device, then the device can ack by event_id instead of pending_id. This is useful when the device has no websocket and receives the message through push notification.
export async function ackByEvent({ device_id, user_id, sender_device_id, event_id }) {
    const { count , notifications} = await withTransaction(async (db) => {
        const deletedRows = await chatRepo.deletePendingMessagesByEvent(db , { device_id, sender_device_id, event_id });
        const notifications = await finalizePendingDelivered(db , { user_id , deletedRows });
        return { count: deletedRows.length , notifications };
    });
    sendNotifications(notifications , user_id);
    return count;
}