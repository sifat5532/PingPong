import { IsUserMemberOfConversation } from '../chat/chat.repository.js';
import { IsLastMessageSeqCorrect } from '../chat/chat.repository.js';
import { getParticipantsOfConversation } from '../chat/chat.repository.js';
import { getPresence } from '../realtime/realtime.service.js';

export async function sendMessage() {
    console.log('sendMessage called');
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
                // send ack to the client that the conversation is opened successfully
                return { opened: true, message: 'Opened conversation', conversation_id , presence };
            } else {
                return { opened: false, message: 'Last message sequence number is incorrect', conversation_id  };
            }
        } else {
            return { opened: false, message: 'User is not a member of the conversation', conversation_id };
        }
    } else if (action === 'exit') {
        // Add logic to handle exiting the conversation
        socket.openedConversation.id = -1;
        socket.openedConversation.participants = [];
        socket.isTyping = false; // Reset typing status when exiting the conversation
        return { exited: true, message: 'Exited conversation', conversation_id };
    }
}