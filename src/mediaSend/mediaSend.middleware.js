import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import multer from 'multer';
import { AppError } from '../errors/AppError.js';
import * as mediaRepo from './mediaSend.repository.js';

const MEDIA_DIR = path.resolve('uploads/media');
fs.mkdirSync(MEDIA_DIR, { recursive: true });

const  upload = multer({
    storage: multer.diskStorage({
        destination : MEDIA_DIR, 
        filename : (req, file, cb) => cb(null, `${crypto.randomUUID()}`) ,
    }) ,
    limits : {fileSize: 25 * 1024 * 1024 , files: 5}, // Limit file size to 25MB 
    
});

async function requireMember(req, res, next) {
    try{
        const isMember = await mediaRepo.requireMember(req.loggedInUser.user_id , req.params.conversation_id);
        if(!isMember) throw new AppError(403 , 'You are not a member of this conversation');
        next();
    } catch (error) {
        next(error);
    }
}

export { upload , MEDIA_DIR , requireMember };