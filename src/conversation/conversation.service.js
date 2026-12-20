import * as conversationRepo from "./conversation.repository.js";
import { getConvoUsers , getConvoUserDevices , IsUserMemberOfConversation }  from "../chat/chat.repository.js";
import { AppError } from "../errors/AppError.js";
export async function getMyConversations({ user_id }) {
    const conversations = await conversationRepo.getConversationsOfUser({ user_id });
    const members = await conversationRepo.getMembersOfConversations({
        conversation_ids: conversations.map((c) => c.conversation_id),
    });

    const membersByConversation = new Map(); // conversation_id -> member list
    const usersById = new Map();             // each user once, even if he is in many conversations

    for (const m of members) {
        if (!membersByConversation.has(m.conversation_id)) membersByConversation.set(m.conversation_id, []);
        membersByConversation.get(m.conversation_id).push({
            user_id: m.user_id,
            role: m.role,
            joined_at: m.joined_at,
            left_at: m.left_at,
            // BIGINT comes out of pg as a string, the app wants numbers
            last_delivered_seq: Number(m.last_delivered_msg_seq_num),
            last_seen_seq: Number(m.last_seen_msg_seq_num),
        });
        if (!usersById.has(m.user_id)) {
            usersById.set(m.user_id, {
                user_id: m.user_id,
                username: m.username,
                name: m.name,
                bio: m.bio,
                profile_pic_url: m.profile_pic_url,
            });
        }
    }

    return {
        conversations: conversations.map((c) => ({
            ...c,
            my_last_seen_seq: Number(c.my_last_seen_seq),
            members: membersByConversation.get(c.conversation_id) ?? [],
        })),
        users: [...usersById.values()],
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