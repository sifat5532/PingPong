import { IsUserMemberOfConversation } from '../chat/chat.repository.js';
import { IsLastMessageSeqCorrect } from '../chat/chat.repository.js';
import { getParticipantsOfConversation } from '../chat/chat.repository.js';
import { getPresence } from '../realtime/realtime.service.js';
import * as chatRepo from './chat.repository.js';
import { getSocketByDeviceId, getSocketsByUserId, setOpenedConversation, clearOpenedConversation } from '../ws/connection.manager.js';
import { sendWithAck } from '../ws/ack.js';
import { withTransaction } from '../db/pool.js';
import { pool } from '../db/pool.js';
import { AuthorizationError } from '../errors/AppError.js';
import { IsLastMessageSeqCorrectForDelete } from '../chat/chat.repository.js';
import { updateLastDeliveredSeqOfUser } from '../chat/chat.repository.js';
import { sendPushToDevices } from '../firebase/firebase.service.js';
import { toReceivePayload } from './chat.payload.js';

const socketsOfOpenedConvoByOtherUserUserId = new Map();
export async function sendMessage(socket, data) {
    if (!socket.openedConversation || socket.openedConversation.id === -1 || socket.openedConversation.id !== data.conversation_id) {
        return { sent: false, message: 'User has not opened the conversation', conversation_id: data.conversation_id };
    }

    // store the messages to the database first (short transaction, so the lock is released quickly)
    let res;
    try {
        res = await withTransaction(async (db) => {
            // first need to check if the list of devices is correct
            const isAllDeviceCorrect = await chatRepo.areDevicesBelongToThatConvo(db, { conversation_id: data.conversation_id, recipient_device_ids: data.recipients.map(r => r.recipient_device_id) });
            if (!isAllDeviceCorrect) {
                return { isInserted: false, seq_num: null, correctDevices: false };
            }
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
            if (!isInserted) {
                throw new Error('Failed to insert pending messages into the temporary queue');
            }
            return { isInserted, seq_num, correctDevices: true };
        });
    } catch (err) {
        console.error('Error in sendMessage transaction:', err);
        return { sent: false, event_id: data.event_id, message: 'Internal server error', conversation_id: data.conversation_id };
    }
    if (!res.correctDevices) {
        return { sent: false, event_id: data.event_id, message: 'Some recipient devices are not correct', conversation_id: data.conversation_id };
    }
    if (!res.isInserted) {
        return { sent: false, event_id: data.event_id, message: 'Failed to insert pending messages into the temporary queue, Please try again', conversation_id: data.conversation_id };
    }

    // the message is safely stored in the queue, so the sender gets the single tick right now.
    // the delivery runs in the background, the sender is told who received the message later through a trigger
    deliverMessage(socket, data, res.seq_num).catch((err) => console.error('Delivering message failed:', err));
    return { sent: true, event_id: data.event_id, seq_num: res.seq_num, message: 'Message sent successfully', conversation_id: data.conversation_id };
}

// runs in the background after the message is stored in the pending queue (sendMessage does not wait for it)
async function deliverMessage(socket, data, seq_num) {
    // send the messages to the recipients through websocket if they are online otherwise send through push notification
    // For now we will just send through websocket and later we will implement push notification
    const notifiedUserIds = new Set(); // users that the sender has already been told about (a user can have many devices)
    const ackPromises = [];

    // IMP NOTE: RECEIVER DEVICE TA KIVABE NOTIFICATION BANABE? FIRST E WEBSOCKET ER TA VABI
    // JDI WEBSOCKET ER MESSAGE:RECEIVE ER MADDHOME PAY TAHOLE DEKHBE JEI CONVO_ID R JONNO TA OPEN KINA
    /// JDI OPEN NA THAKE TAHOLE NOTIFICATION BANAYA FELBE
    // AR EKHN HOCCHE FCM, FCM ALERT KORAR POR MSG HTTP DIYE FETCH KORE NOTIFICATION BANABE. FOR ALL MESSAGES

    for (let i = 0; i < data.recipients.length; i++) {
        const recipient_socket = getSocketByDeviceId(data.recipients[i].recipient_device_id);
        if (recipient_socket && recipient_socket.readyState === 1) {
            const p = sendWithAck(recipient_socket, 'message:receive', toReceivePayload({
                event_id: data.event_id,
                conversation_id: data.conversation_id,
                sender_id: socket.session.user_id,
                sender_device_id: socket.session.device_id,
                ciphertext: data.recipients[i].ciphertext,
                conversation_seq: seq_num,
            })).then(async (ok) => {
                if (ok) {
                    // this device acked, so everything below runs right now, without waiting for the other devices
                    const recipient_user_id = recipient_socket.session.user_id;

                    // remove the message from the queue of this device only
                    await chatRepo.deletePendingMsgByDeviceList(pool, {
                        event_id: data.event_id,
                        conversation_id: data.conversation_id,
                        delivered_device_ids: [recipient_socket.session.device_id],
                        last_message_seq_num: seq_num,
                    });

                    // skip the sender's own other devices (they don't count as delivered to the recipients)
                    // and skip a user that the sender has already been told about (his other device acked first)
                    if (recipient_user_id === socket.session.user_id || notifiedUserIds.has(recipient_user_id)) return;
                    notifiedUserIds.add(recipient_user_id); // added before any await, so two acks at the same time can't both pass

                    // store the last delivered seq num of this user, so the sender can get the delivered status later even if he is offline now
                    await chatRepo.updateLastDeliveredSeqOfMembers(pool, {
                        conversation_id: data.conversation_id,
                        user_ids: [recipient_user_id],
                        last_delivered_seq_num: seq_num,
                    });

                    // tell the sender (all online devices of the sender) that this user has received the message
                    const senderSockets = getSocketsByUserId(socket.session.user_id);
                    if (senderSockets) {
                        senderSockets.forEach((senderSocket) => {
                            if (senderSocket.readyState === 1) {
                                senderSocket.send(JSON.stringify({
                                    type: 'trigger',
                                    event: 'message:delivered',
                                    data: {
                                        event_id: data.event_id,
                                        conversation_id: data.conversation_id,
                                        conversation_seq: seq_num,
                                        user_id: recipient_user_id,
                                    },
                                }));
                            }
                        });
                    }
                } else {
                    // send the message to the recipient through push notification
                    // IMP NOTE: FOR THE RECIPIENT TO RECEIVE THROUGH PUSH NOTIFICATION, THE DELIVERED STATUS WILL BE SENT THROUGH A TRIGGER/PUSH USING WS OR HTTP LATER
                    sendPushToDevices([recipient_socket.session.device_id], {
                        type: 'new_message',
                        conversation_id: data.conversation_id,
                        event_id: data.event_id,
                        sender_id: socket.session.user_id,
                        conversation_seq: seq_num,
                    });
                }
            });
            ackPromises.push(p);
        } else {
            // send the message to the recipient through push notification
            // IMP NOTE: FOR THE RECIPIENT TO RECEIVE THROUGH PUSH NOTIFICATION, THE DELIVERED STATUS WILL BE SENT THROUGH A TRIGGER/PUSH USING WS OR HTTP LATER
            sendPushToDevices([data.recipients[i].recipient_device_id], {
                type: 'new_message',
                conversation_id: data.conversation_id,
                event_id: data.event_id,
                sender_id: socket.session.user_id,
                conversation_seq: seq_num,
            });
        }
    }

    // nothing is waited for here anymore, every ack is handled above as it arrives.
    // this line only makes sure an error inside any of those handlers reaches the .catch of the caller (sendMessage)
    await Promise.all(ackPromises);
}

export async function conversationOpenOrExit(socket, data) {
    const { conversation_id, action } = data;
    if (action === 'open') {
        if (await IsUserMemberOfConversation(socket.session.user_id, conversation_id)) {
            if (await IsLastMessageSeqCorrect(socket.session.user_id, conversation_id, data.last_message_seq_num)) {
                // Update the participants of the opened conversation for this socket
                socket.openedConversation.participants = await getParticipantsOfConversation(conversation_id);
                setOpenedConversation(socket, conversation_id);                // deleting the current user from the participants list as we don't need to send typing indicator to the user who opened the conversation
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
        clearOpenedConversation(socket); // also resets participants and typing status
        return { exited: true, message: 'Exited conversation', conversation_id };
    }
}

// called when the user sees the messages of the opened conversation.
// last_seq_num means "I have seen every message of this conversation up to this seq num"
export async function messageSeen(socket, data) {
    const { msg_sender_id, event_id, conversation_id, last_seq_num } = data;
    const user_id = socket.session.user_id;

    // the conversation must be opened on this socket (opening already checked that the user is a member)
    if (conversation_id !== socket.openedConversation.id) {
        return { seen: false, message: 'User has not opened the conversation', conversation_id };
    }

    // a user can't see a message that doesn't exist yet (seq num bigger than the last seq of the conversation)
    if (!(await IsLastMessageSeqCorrect(user_id, conversation_id, last_seq_num))) {
        return { seen: false, message: 'Last message sequence number is incorrect', conversation_id };
    }

    // update the database first, so the sender can get the seen status later even if he is offline now
    // it returns false when nothing changed (duplicate or older event), then the sender doesn't need to be told again
    const isUpdated = await chatRepo.updateLastSeenSeqOfMember(pool, {
        conversation_id,
        user_id,
        last_seen_seq_num: last_seq_num,
    });
    if (!isUpdated) {
        return { seen: true, message: 'Already marked as seen', conversation_id, last_seq_num };
    }

    // tell the message sender in the background, the user who saw the messages doesn't wait for it
    sendSeenToMessageSender(socket, msg_sender_id, event_id, conversation_id, last_seq_num).catch((err) => console.error('Sending seen status failed:', err));

    return { seen: true, message: 'Messages marked as seen', conversation_id, event_id, last_seq_num };
}

// runs in the background after the seen seq num is stored in the database
async function sendSeenToMessageSender(socket, msg_sender_id, event_id, conversation_id, last_seq_num) {
    // all devices of the message sender, not only the online ones, so we know which devices have no websocket
    const deviceIds = await chatRepo.getActiveDeviceIdsOfUser(msg_sender_id);
    const ackPromises = [];

    for (const device_id of deviceIds) {
        const sender_socket = getSocketByDeviceId(device_id);
        if (sender_socket && sender_socket.readyState === 1) {
            const p = sendWithAck(sender_socket, 'message:seen', {
                conversation_id,
                event_id,
                user_id: socket.session.user_id, // who saw the messages
                last_seq_num,
            }).then((ok) => {
                if (!ok) {
                    // send the seen status to this device through push notification
                    // IMP NOTE: THE SEEN STATUS IS ALREADY IN THE DATABASE, SO THE PUSH ONLY NEEDS TO WAKE UP THE DEVICE TO FETCH IT LATER USING HTTP

                }
            });
            ackPromises.push(p);
        } else {
            // this device has no websocket, send the seen status through push notification
            // IMP NOTE: THE SEEN STATUS IS ALREADY IN THE DATABASE, SO THE PUSH ONLY NEEDS TO WAKE UP THE DEVICE TO FETCH IT LATER USING HTTP

        }
    }

    await Promise.all(ackPromises); // so that any error is caught by the .catch of the caller
}

export function getSocketsOfOpenedConvoByOtherUserUserId(user_id) {
    return socketsOfOpenedConvoByOtherUserUserId.get(user_id) ?? new Set();
}

export async function getPendingMessages(user_id, device_id, conversation_id) {
    // check if the user is a member of the conversation
    const isMember = await IsUserMemberOfConversation(user_id, conversation_id);
    if (!isMember) {
        throw new AuthorizationError('User is not a member of the conversation');
    }
    // get the pending messages for this user and device
    const pendingMessages = await chatRepo.getPendingMessages(pool, { user_id, device_id, conversation_id });
    return pendingMessages.map((r) => ({ pending_id: r.id, ...toReceivePayload(r) }));
}

export async function deleteReceivedMessages(user_id, device_id, conversation_id, last_seq_num) {
    // check if the user is a member of the conversation
    const isMember = await IsUserMemberOfConversation(user_id, conversation_id);
    if (!isMember) {
        throw new AuthorizationError('User is not a member of the conversation');
    }
    // check if the last_seq_num is correct
    const isLastSeqCorrect = await IsLastMessageSeqCorrectForDelete(user_id, device_id, conversation_id, last_seq_num);
    if (!isLastSeqCorrect) {
        throw new AuthorizationError('Last message sequence number is incorrect');
    }


    // delete the received messages for this user and device and get the deleted messages' sender_device_ids
    let deletedMsgSenderIds;
    deletedMsgSenderIds = await withTransaction(async (db) => {
        const deletedMsgSenderIds = await chatRepo.deleteReceivedMessages(db, { user_id, device_id, conversation_id, last_seq_num });
        await updateLastDeliveredSeqOfUser(db, { conversation_id, user_id, last_delivered_seq_num: last_seq_num });
        return deletedMsgSenderIds;
    });

    for (const sender_id of deletedMsgSenderIds) {
        const senderSockets = getSocketsByUserId(sender_id);
        for (const senderSocket of senderSockets) {
            if (senderSocket.readyState === 1) {
                senderSocket.send(JSON.stringify({
                    type: 'trigger',
                    event: 'message:delivered',
                    data: {
                        event_id: null,
                        conversation_id: conversation_id,
                        conversation_seq: last_seq_num,
                        user_id: user_id,
                    },
                }));
            }
        }
    }
    return { deleted: true, message: 'Received messages deleted successfully', conversation_id, last_seq_num };
}

export async function createConversation(socket, data) {
    const { type, participants, name } = data;

    if (type === 'direct') {
        if (participants.length !== 1) {
            return { created: false, message: 'Direct conversation must have exactly one participant', conversation_id: null };
        }
        const participant_id = participants[0];
        if (participant_id === socket.session.user_id) {
            return { created: false, message: 'Cannot create a direct conversation with yourself', conversation_id: null };
        }
        const direct_key = socket.session.user_id < participant_id ? `${socket.session.user_id}:${participant_id}` : `${participant_id}:${socket.session.user_id}`;
        let existingConversation = await chatRepo.getDirectConversationByKey(pool, direct_key);
        if (!existingConversation) {
            existingConversation = await withTransaction(async (db) => {
                const newConversation = await chatRepo.createDirectConversation(db, direct_key, socket.session.user_id, participant_id);
                await chatRepo.addMembersToConversation(db, newConversation.id, [socket.session.user_id, participant_id]);
                return newConversation;
            });
            notifyTheParticipants(type, socket.session.user_id, [socket.session.user_id, participant_id], newConversation.id, socket);
            sendConvoParticipantsInfo(newConversation.id);
        }
        if (!existingConversation) {
            return { created: false, message: 'Failed to create direct conversation', conversation_id: null };
        }

        return { created: true, message: 'Direct conversation created successfully', conversation_id: existingConversation.id };
    } else if (type === 'group') {
        if (participants.length < 1) {
            return { created: false, message: 'Group conversation must have at least one participant', conversation_id: null };
        }
        const memberIds = [...new Set([socket.session.user_id, ...participants.map(Number)])];
        let newConversation;
        try {
            newConversation = await withTransaction(async (db) => {
                const createdConversation = await chatRepo.createGroupConversation(db, name, socket.session.user_id);
                const ok = await chatRepo.addMembersToConversation(db, createdConversation.id, memberIds, [socket.session.user_id]);
                if (!ok) throw new Error('Failed to add members');
                return createdConversation;
            });
        } catch (err) {
            console.error('Error creating group conversation:', err);
            return { created: false, message: 'Failed to create group conversation', conversation_id: null };
        }
        if (!newConversation) {
            return { created: false, message: 'Failed to create group conversation', conversation_id: null };
        }
        notifyTheParticipants(type, socket.session.user_id, memberIds, newConversation.id, socket);
        sendConvoParticipantsInfo(newConversation.id);
        return { created: true, message: 'Group conversation created successfully', conversation_id: newConversation.id };
    }
}

async function notifyTheParticipants(type, creator_id, participant_ids, conversation_id, socket) {
    for (const participant_id of participant_ids) {
        const participantSockets = getSocketsByUserId(participant_id);
        for (const participantSocket of participantSockets) {
            if (participantSocket.readyState === 1 && participantSocket !== socket) {
                participantSocket.send(JSON.stringify({
                    type: 'trigger',
                    event: 'conversation:new',
                    data: {
                        conversation_id,
                        type,
                        creator_id
                    },
                }));
            }
        }
    }
}
async function sendConvoParticipantsInfo(db , conversation_id) {
    const participants = await chatRepo.getConvoUsers( {  conversation_id });
    const participantDevices = await chatRepo.getConvoUserDevices({  conversation_id });
    const ackPromises = [];

    for (let i = 0; i < participantDevices.length; i++) {
        const socket = getSocketByDeviceId(participantDevices[i].device_id);

        if (socket && socket.readyState === 1) {
            const p = sendWithAck(socket, 'convoparticipants:info', {
                conversation_id: conversation_id,
                participants: participants,
                participantDevices: participantDevices,
            }).then(async (ok) => {
              if(!ok) {
                    // send the message to the recipient through push notification
                    // IMP NOTE: FOR THE RECIPIENT TO RECEIVE THROUGH PUSH NOTIFICATION, THE DELIVERED STATUS WILL BE SENT THROUGH A TRIGGER/PUSH USING WS OR HTTP LATER
                    sendPushToDevices([socket.session.device_id], {
                        type: 'convoparticipants:info',
                        conversation_id:conversation_id
                    });
                }
                
            });
             ackPromises.push(p);
        } else {
            // send the message to the recipient through push notification
            // IMP NOTE: FOR THE RECIPIENT TO RECEIVE THROUGH PUSH NOTIFICATION, THE DELIVERED STATUS WILL BE SENT THROUGH A TRIGGER/PUSH USING WS OR HTTP LATER
            sendPushToDevices([participantDevices[i].device_id], {
                        type: 'convoparticipants:info',
                        conversation_id:conversation_id
            });
        }
}
 await Promise.all(ackPromises);
}