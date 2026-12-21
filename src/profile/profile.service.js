import sharp from 'sharp';  
import fs from 'fs';    
import path from 'path';
import * as profileRepo from './profile.repository.js';
import { AppError } from "../errors/AppError.js";

fs.mkdirSync('uploads/dps' ,{recursive:true});

export async function uploadDP({req ,  file }) {

    if(!file) throw new AppError(400 , 'No file uploaded');
    const filename = `${req.loggedInUser.user_id}_${Date.now()}.jpg`;
    const oldFileName  = await profileRepo.getUserProfilePicture(req.loggedInUser.user_id);
   try{

    // Process the uploaded file
      await sharp(file.buffer)
      .rotate()                                  // fix phone photo orientation
      .resize(256, 256, { fit: 'cover' })        // square crop
      .jpeg({ quality: 80 })
      .toFile(path.join('uploads/dps', filename));
    const result = await profileRepo.updateUserProfilePicture(req.loggedInUser.user_id, filename);
      if(oldFileName){
        const oldFilePath = path.join('uploads/dps', oldFileName); 
        try {
            await fs.promises.unlink(oldFilePath);
        } catch (err) {
            if (err.code !== 'ENOENT') throw new AppError(500 , 'Error deleting old profile picture');
        }
    }
    return {message: 'DP uploaded successfully', filename: filename};
}
catch(err){
    throw new AppError(500 , 'Error processing the image'); 
}
}

export async function getUserProfile(userId) {
    if(!userId) throw new AppError(400 , 'User ID is required');
    const user = await profileRepo.getUserById(userId);
    if(!user) throw new AppError(404 , 'User not found');
    return user;
}

export async function updateUserProfile(userId, { username, name , email , bio }) {
    const user = await profileRepo.getUserById(userId);
    if(!user) throw new AppError(404 , 'User not found');
    await profileRepo.updateUserProfile(userId, { username, name , email , bio });
    return {message: 'Profile updated successfully'};
}