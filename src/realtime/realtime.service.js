import { success } from 'zod';
import * as realTimeRepo from './realtime.repository.js';
import { getSocketsByUserId } from '../ws/connection.manager.js';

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
                participantSocket.send(JSON.stringify({ type: "trigger", event: "typing:startOrEnd", data: { conversation_id, user_id, action } }));
            });
        }
    });
}

export async function handleTypingIndicator(socket, {conversation_id, action}) {
    const user_id = socket.session.user_id;
    if(socket.openedConversation.id !== conversation_id) {
        return { action, success: false, message: 'You are not in this conversation' };
    }else if(socket.openedConversation.id === conversation_id){
        sendTriggerToParticipants(socket, conversation_id, action);
        return { action, success: true, message: `Typing indicator ${action} sent to participants` };
    }
};
