import * as profileService from "./profile.service.js"



export async function uploadDP(req, res) {
    const result = await profileService.uploadDP({req , file: req.file});
    res.status(200).json({ success: true, data: { message: 'uploaded successfully', ...result } });
}
