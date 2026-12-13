import { IsUserMemberOfConversation } from '../chat/chat.repository.js';

export async function sendMessage() {
    console.log('sendMessage called');
}

export async function conversationOpenOrExit(socket, data) {
    const { conversation_id, action } = data;
    if (action === 'open') {
        socket.openedConversationId = conversation_id;
        // When a Conversation is opened, mark all messages as read for the user in that conversation
        if (await IsUserMemberOfConversation(socket.user_id, conversation_id)) {
            if(await IsLastMessageSeqCorrect(socket.user_id, conversation_id, data.last_message_seq_num)){
                // For the other users in the conversation, send a notification that this user has opened the conversation to update their msg seen status
                // First need to check if the other user is online or not. if online send through ws otherwise send through push notification

                // send ack to the client that the conversation is opened successfully
                return { success: true, data: { message: 'Opened conversation', conversation_id } };k
            } else {
                return { success: false, data: { message: 'Last message sequence number is incorrect', conversation_id } };
            }
        } else {
            return { success: false, data: { message: 'User is not a member of the conversation', conversation_id } };
        }
    } else if (action === 'exit') {
        // Add logic to handle exiting the conversation
        socket.openedConversationId = -1;
        return { success: true, data: { message: 'Exited conversation', conversation_id } };
    }
}