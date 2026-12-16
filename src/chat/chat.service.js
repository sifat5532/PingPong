import { IsUserMemberOfConversation } from '../chat/chat.repository.js';
import { IsLastMessageSeqCorrect } from '../chat/chat.repository.js';
import { getParticipantsOfConversation } from '../chat/chat.repository.js';
import { getPresence } from '../realtime/realtime.service.js';
import * as chatRepo from './chat.repository.js';
import { getSocketByDeviceId } from '../ws/connection.manager.js';
import { sendWithAck } from '../ws/ack.js';
import { withTransaction } from '../db/pool.js';
import { pool } from '../db/pool.js';

const socketsOfOpenedConvoByOtherUserUserId = new Map();

export async function sendMessage(socket, data) {
    if (!socket.openedConversation || socket.openedConversation.id === -1 || socket.openedConversation.id !== data.conversation_id) {
        return { sent: false, message: 'User has not opened the conversation', conversation_id: data.conversation_id };
    }

    // store the messages to the database first (short transaction, so the lock is released quickly)
    const { isInserted, seq_num } = await withTransaction(async (db) => {
        await chatRepo.lockConversation(db, { conversation_id: data.conversation_id }); // avoid race conditions
        const seq_num = await chatRepo.updateLastSeqOfConversation(db, { conversation_id: data.conversation_id });
        const isInserted = await chatRepo.insertPendingMessages(db, {
            event_id: data.event_id,
            conversation_id: data.conversation_id,
            sender_device_id: socket.session.device_id,
            recipient_device_ids: data.recipients.map(r => r.recipient_device_id),
            ciphertexts: data.recipients.map(r => r.ciphertext),
            conversation_seq: seq_num,
        });
        return { isInserted, seq_num };
    });

    if (!isInserted) {
        return { sent: false, event_id: data.event_id, message: 'Failed to insert pending messages into the temporary queue, Please try again', conversation_id: data.conversation_id };
    }

    // send the messages to the recipients through websocket if they are online otherwise send through push notification
    // For now we will just send through websocket and later we will implement push notification
    const deliveredRecipients = [];
    const deliveredDeviceIds = [];
    const ackPromises = [];

    for (let i = 0; i < data.recipients.length; i++) {
        const recipient_socket = getSocketByDeviceId(data.recipients[i].recipient_device_id);
        if (recipient_socket && recipient_socket.readyState === 1) {
            const p = sendWithAck(recipient_socket, 'message:receive', {
                event_id: data.event_id,
                conversation_id: data.conversation_id,
                sender_id: socket.session.user_id,
                sender_device_id: socket.session.device_id,
                ciphertext: data.recipients[i].ciphertext,
                conversation_seq: seq_num,
            }).then((ok) => {
                if (ok) {
                    deliveredRecipients.push(recipient_socket.session.user_id);
                    deliveredDeviceIds.push(recipient_socket.session.device_id);
                } else {
                    // send the message to the recipient through push notification
                    // IMP NOTE: FOR THE RECIPIENT TO RECEIVE THROUGH PUSH NOTIFICATION, THE DELIVERED STATUS WILL BE SENT THROUGH A TRIGGER/PUSH USING WS OR HTTP LATER

                }
            });
            ackPromises.push(p);
        } else {
            // send the message to the recipient through push notification
            // IMP NOTE: FOR THE RECIPIENT TO RECEIVE THROUGH PUSH NOTIFICATION, THE DELIVERED STATUS WILL BE SENT THROUGH A TRIGGER/PUSH USING WS OR HTTP LATER

        }
    }

    await Promise.all(ackPromises); // wait until every online device acked or timed out

    const uniqueDeliveredRecipients = Array.from(new Set(deliveredRecipients));

    // clean up the database for the delivered recipients' devices
    if (deliveredDeviceIds.length > 0) {
        await chatRepo.deletePendingMsgByDeviceList(pool, {
            event_id: data.event_id,
            conversation_id: data.conversation_id,
            delivered_device_ids: deliveredDeviceIds,
            last_message_seq_num: seq_num,
        });
    }

    return { sent: true, event_id: data.event_id, message: 'Message sent successfully', conversation_id: data.conversation_id, uniqueDeliveredRecipients, deliveredDeviceIds };
}

export async function conversationOpenOrExit(socket, data) {
    const { conversation_id, action } = data;
    if (action === 'open') {
        // When a Conversation is opened, mark all messages as read for the user in that conversation
        if (await IsUserMemberOfConversation(socket.session.user_id, conversation_id)) {
            if (await IsLastMessageSeqCorrect(socket.session.user_id, conversation_id, data.last_message_seq_num)) {
                // For the other users in the conversation, send a notification that this user has opened the conversation to update their msg seen status
                // First need to check if the other user is online or not. if online send through ws otherwise send through push notification

                // Update the participants of the opened conversation for this socket
                socket.openedConversation.participants = await getParticipantsOfConversation(conversation_id);
                socket.openedConversation.id = conversation_id;
                // deleting the current user from the participants list as we don't need to send typing indicator to the user who opened the conversation
                socket.openedConversation.participants = socket.openedConversation.participants.filter(user_id => user_id !== socket.session.user_id);
                const participants = socket.openedConversation.participants;
                const presence = participants.length === 1 ? await getPresence(participants[0]) : null;
                if (participants.length === 1) {
                    let sockets = socketsOfOpenedConvoByOtherUserUserId.get(participants[0]);
                    if (!sockets) {
                        sockets = new Set();
                        socketsOfOpenedConvoByOtherUserUserId.set(participants[0], sockets);
                    }
                    sockets.add(socket);
                }
                // send ack to the client that the conversation is opened successfully
                return { opened: true, message: 'Opened conversation', conversation_id, presence };
            } else {
                return { opened: false, message: 'Last message sequence number is incorrect', conversation_id };
            }
        } else {
            return { opened: false, message: 'User is not a member of the conversation', conversation_id };
        }
    } else if (action === 'exit') {
         const participants = socket.openedConversation.participants;
        if (participants.length === 1) {
            let sockets = socketsOfOpenedConvoByOtherUserUserId.get(participants[0]);
            if (sockets) {
                sockets.delete(socket);
                if (sockets.size === 0) {
                    socketsOfOpenedConvoByOtherUserUserId.delete(participants[0]);
                }
            }
        }
        // Add logic to handle exiting the conversation
        socket.openedConversation.id = -1;
        socket.openedConversation.participants = [];
        socket.isTyping = false; // Reset typing status when exiting the conversation
        return { exited: true, message: 'Exited conversation', conversation_id };
    }
}

export function getSocketsOfOpenedConvoByOtherUserUserId(user_id) {   
    return socketsOfOpenedConvoByOtherUserUserId.get(user_id) ?? new Set();
}