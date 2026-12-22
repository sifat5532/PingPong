import { AppError } from '../errors/AppError.js';
import fs from 'fs';
import path from 'path';
import * as mediaRepo from './mediaSend.repository.js';
import { MEDIA_DIR } from './mediaSend.middleware.js';
import { notifyUsers } from '../group/group.service.js';
export async function insertMedia({ files, conversation_id, uploader_id }) {
    if (!files?.length) throw new AppError(400, 'No media files provided');
    try {
        return await mediaRepo.insertMedia(files, conversation_id, uploader_id);
    }
    catch (error) {
        await Promise.all(files.map(f => fs.promises.unlink(f.path).catch(() => { })));
        throw new AppError(500, 'Failed to insert media');
    }

}

export async function getMediaById({ res, user_id, media_id }) {
    const media = await mediaRepo.getMediaById(user_id, media_id);
    if (!media) throw new AppError(404, 'Media not found or you are not a member of this conversation');
    res.type('application/octet-stream')
        .sendFile(media.id, { root: MEDIA_DIR }, err => {
            if (!err) return;
            console.error('Error sending file:', err);
            if (!res.headersSent) {
                res.status(404).json({ error: 'File not found' });
            }
        }

        );
}


export async function deleteMediaById({ user_id, media_ids }) {
    const media = await mediaRepo.deleteMediaById(user_id, media_ids);

    if (!media || media.length === 0) throw new AppError(404, 'Media not found');

    for (const { id } of media) {
        try {
            await fs.promises.unlink(path.join(MEDIA_DIR, id));
        } catch (error) {
            console.error('Error deleting media file:', error);
        }
    }
    notifyUsers('media:deleted', media[0].conversation_id, {
        media_ids: media.map(m => m.id),
        removed_by: user_id
    });


}
async function deleteExpiredMedia() {
    const rows = await mediaRepo.getExpiredMedia();
    for (const { id } of rows) {
        try {
            await fs.promises.unlink(path.join(MEDIA_DIR, id));
        } catch (err) {
            if (err.code !== 'ENOENT') { console.error(err); continue; } // retry next time
        }
        await mediaRepo.deleteExpiredMediaById(id);
    }
}

setInterval(() => deleteExpiredMedia().catch(console.error), 60 * 60 * 1000); // every hour