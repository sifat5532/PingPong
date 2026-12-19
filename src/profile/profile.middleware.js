import multer from 'multer';
import {AppError} from '../errors/AppError.js';

export const upload = multer({
    storage: multer.memoryStorage(),
    limits: {fileSize: 5 * 1024 * 1024}, // Limit file size to 5MB
    fileFilter: (req, file, cb) => {
        const ok = ['image/jpeg' , 'image/png' , 'image/webp'].includes(file.mimetype);
        ok ? cb(null, true) : cb(new AppError(400 ,'Only JPEG, PNG, and WEBP images are allowed'));
    }

});
