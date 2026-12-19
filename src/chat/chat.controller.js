import * as chatService from "./chat.service.js";


export async function getPendingMessages(req, res) {
    const messages = await chatService.getPendingMessages(req.loggedInUser.user_id, req.loggedInUser.device_id, req.validated.params.conversationId);
    res.status(201).json({ success: true, data: messages });
}

export async function deleteReceivedMessages(req, res) {
    const result = await chatService.deleteReceivedMessages(req.loggedInUser.user_id, req.loggedInUser.device_id, req.validated.body.conversation_id, req.validated.body.last_seq_num);
    res.status(201).json({ success: true, data: result });
}