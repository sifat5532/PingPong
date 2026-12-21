import * as profileService from "./profile.service.js"



export async function uploadDP(req, res) {
    const result = await profileService.uploadDP({req , file: req.file});
    res.status(200).json({ success: true, data: { message: 'uploaded successfully', ...result } });
}

export async function getUserProfile(req, res) {
    const userProfile = await profileService.getUserProfile(req.params.userId);
    res.status(200).json({ success: true, data: userProfile });
}
export async function updateUserProfile(req, res) { 
    const userId = req.loggedInUser.user_id;
    if(!userId) throw new AppError(400 , 'User ID is required');
    const result = await profileService.updateUserProfile(userId, req.validated.body);
    res.status(200).json({ success: true, data: result });
}
