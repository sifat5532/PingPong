import * as groupService from './group.service.js';

export async function uploadGroupPicture(req, res) {
    const result = await groupService.updateGroupPicture({
        user_id: req.loggedInUser.user_id,
        conversation_id: req.validated.params.conversationId,
        file: req.file,
    });
    res.status(200).json({ success: true, data: { message: 'Group picture updated', ...result } });
}