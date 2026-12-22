import * as service from './mediaSend.service.js';
import { notifyUsers } from '../group/group.service.js';
export async function sendMedia(req, res) {
  try{
    
    const media = await service.insertMedia({ files: req.files, conversation_id: req.validated.params.conversation_id, uploader_id: req.loggedInUser.user_id });
    res.status(201).json({ message: "Media uploaded successfully", mediaIds: req.files.map(m => m.filename) });
  } catch (error) {
    res.status(500).json({ error: "Failed to upload media" });
  }
}

export async function getMediaById(req, res) {
  try{
    await service.getMediaById({ res , user_id: req.loggedInUser.user_id , media_id: req.validated.params.media_id });
    res.status(200).json({ message: "Media retrieved successfully" });
   
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message || "Failed to retrieve media" });
  }
}
export async function deleteMediaById(req, res) {
  try{
    await service.deleteMediaById({ user_id: req.loggedInUser.user_id , media_ids: req.validated.body.media_ids });
    res.status(200).json({ message: "Media deleted successfully" });
   
  } catch (error) {
    res.status(error.status || 500).json({ error:  error.message ||  "Failed to delete media" });
  }
}