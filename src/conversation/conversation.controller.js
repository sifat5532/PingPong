import * as conversationService from "./conversation.service.js";

export async function getMyConversations(req, res) {
    const data = await conversationService.getMyConversations({ user_id: req.loggedInUser.user_id , device_id: req.loggedInUser.device_id });
    res.status(200).json({ success: true, data });
}
export async function getConveroParticipantsInfo(req, res) {
    const data = await conversationService.convoparticipantsInfo({user_id: req.loggedInUser.user_id, conversation_id: req.params.conversation_id });
    res.status(200).json({ success: true, data });
}