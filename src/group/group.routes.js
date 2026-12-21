import { Router } from 'express';
import { upload } from '../profile/profile.middleware.js'; // same multer config as the dp upload (memory, 5 MB, jpeg/png/webp)
import { requireAuth } from '../auth/auth.middleware.js';
import { validate } from '../middlewares/validate.js';
import { groupPictureParamsSchema } from './group.schema.js';
import * as ctrl from './group.controller.js';

const router = Router();

router.post(
    '/:conversationId/picture',
    requireAuth,
    validate(groupPictureParamsSchema, 'params'),
    upload.single('pic'),
    ctrl.uploadGroupPicture
);

export default router;