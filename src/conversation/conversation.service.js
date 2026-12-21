import * as conversationRepo from "./conversation.repository.js";
import { getConvoUsers , getConvoUserDevices , IsUserMemberOfConversation }  from "../chat/chat.repository.js";
import { getUserConvoParticipantDevices , getUserOtherDevices , getUserConvoParticipants , getUserConvoMembers}   from "../auth/auth.repository.js"
import { AppError } from "../errors/AppError.js";
export async function getMyConversations({ user_id , device_id }) {
    const conversations = await conversationRepo.getConversationsOfUser({ user_id });
    const member = await getUserConvoMembers({user_id});
    const membersInfo = await getUserConvoParticipants({user_id});
    const memberDevices = await getUserConvoParticipantDevices({user_id});
    const otherDevices = await getUserOtherDevices({user_id, device_id});
    return {
        conversations: conversations,
        member: member,
        membersInfo: membersInfo,
        memberDevices: memberDevices,
        otherDevices: otherDevices
    };
}

export async function convoparticipantsInfo({user_id, conversation_id}){
    const isMember = await IsUserMemberOfConversation( user_id, conversation_id);
    if (!isMember) {
        throw new AppError(  400 , "User is not a member of the conversation");
    }
    const users = await getConvoUsers({conversation_id});
    const userIds = users.map(u => u.user_id);
    const devices = await getConvoUserDevices({conversation_id});
    return { users : users, devices: devices };
}