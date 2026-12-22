import { AppError } from '../errors/AppError.js';
import fs from 'fs';
import * as mediaRepo from './mediaSend.repository.js';
import { MEDIA_DIR } from './mediaSend.middleware.js';      
export async function insertMedia({files , conversation_id , uploader_id}){
    if(!files?.length) throw new AppError(400 , 'No media files provided');
    try{
          return await mediaRepo.insertMedia(files , conversation_id , uploader_id );
      }  
    catch (error)
    {     await Promise.all(files.map(f => fs.promises.unlink(f.path).catch(()=>{})));
    console.error('Error inserting media:', error);
            throw new AppError(500 , 'Failed to insert media');}
    
}

export async function getMediaById({res , user_id , media_id}){
    const media = await mediaRepo.getMediaById(user_id , media_id);
    if(!media) throw new AppError(404 , 'Media not found or you are not a member of this conversation');
    res.type('application/octet-stream')
    .sendFile(media.id , { root: MEDIA_DIR } , err => {
        if(!err) return;
        console.error('Error sending file:', err);
        if(!res.headersSent) {
            res.status(404).json({ error: 'File not found' });
        }   
    }
    
    );
}