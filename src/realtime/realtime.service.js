import { success } from 'zod';
import * as realTimeRepo from './realtime.repository.js';
import { getSockets, getSocketsByUserId, isUserOnline } from '../ws/connection.manager.js';
import { getSocketsOfOpenedConvoByOtherUserUserId } from '../chat/chat.service.js';

const OFFLINE_GRACE_MS = 5000;
const offlineTimers = new Map();

export async function updateDeviceLastSeen(deviceId) {
    await realTimeRepo.updateDeviceLastSeen(deviceId);
}

// maybe I need to make a generic function for all types of trigger events, gonna think about it later.
function sendTriggerToParticipants(socket, conversation_id, action) {
    const participants = socket.openedConversation.participants;
    const user_id = socket.session.user_id;
    participants.forEach((participant_id) => {
        const sockets = getSocketsByUserId(participant_id);
        if (sockets) {
            sockets.forEach((participantSocket) => {
                if (participantSocket.readyState !== 1) return;
                participantSocket.send(JSON.stringify({ type: "trigger", event: "typing:startOrEnd", data: { conversation_id, user_id, action } }));
            });
        }
    });
}

export async function handleTypingIndicator(socket, { conversation_id, action }) {
    const user_id = socket.session.user_id;
    if (socket.openedConversation.id !== conversation_id) {
        return { action, success: false, message: 'You are not in this conversation' };
    } else if (socket.openedConversation.id === conversation_id) {
        socket.isTyping = action === 'start';
        sendTriggerToParticipants(socket, conversation_id, action);
        return { action, success: true, message: `Typing indicator ${action} sent to participants` };
    }
};

// Called when a socket closes. If it was typing, the other participants would otherwise see "typing…" forever.
// Must run BEFORE removeSocketWithDevice(), because that calls clearOpenedConversation() which wipes
// openedConversation.id, participants and isTyping.
export function stopTypingOnClose(socket) {
    if (!socket.isTyping) return;
    const conversation_id = socket.openedConversation?.id;
    socket.isTyping = false;
    if (conversation_id === undefined || conversation_id === -1) return;
    sendTriggerToParticipants(socket, conversation_id, 'end');
}

export async function getPresence(user_id) {
    const row = await realTimeRepo.findPresence(user_id);
    if (!row) return null;
    const online = isUserOnline(user_id) || offlineTimers.has(user_id);
    return {
        user_id: user_id,
        online,
        last_seen_at: online || row.hidden ? null : row.last_seen_at,
    }
}

function braoadcast(user_id, data) {
    const msg = JSON.stringify({
        type: 'event',
        event: 'presence:update',
        data: { user_id: user_id, ...data }
    });
    const sockets = getSocketsOfOpenedConvoByOtherUserUserId(user_id);
    for (const s of sockets) {
        if (
            s.readyState === 1 &&
            s.session.user_id !== user_id &&
            s.openedConversation.participants.includes(user_id)
        ) {
            s.send(msg);
        }
    }
}
export function userConnected(user_id) {
    const timer = offlineTimers.get(user_id);
    if (timer) {
        clearTimeout(timer);
        offlineTimers.delete(user_id);

    }
    braoadcast(user_id, { online: true });
}

export function userDisconnected(user_id) {
    if (isUserOnline(user_id)) return;
    if (offlineTimers.has(user_id)) return;

    offlineTimers.set(user_id, setTimeout(async () => {
        offlineTimers.delete(user_id);
        if (isUserOnline(user_id)) return;
        try {
            const { last_seen_at, hidden } = await realTimeRepo.updateUserLastSeen(user_id);
            braoadcast(user_id, { online: false, last_seen_at: hidden ? null : last_seen_at });
        }
        catch (err) {
            console.error("Error updating user last seen:", err);
        }
    }, OFFLINE_GRACE_MS));
}