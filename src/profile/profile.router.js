import { Router } from 'express';
import { upload } from './profile.middleware.js';
import { validate } from "../middlewares/validate.js";
import * as ctrl from './profile.controller.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { profileUpdateSchema   } from './profile.schema.js';
const router = Router();

router.post('/uploadDP', requireAuth, upload.single('dp'), ctrl.uploadDP);
router.post('/updateprofile', requireAuth, validate(profileUpdateSchema , "body"), ctrl.updateUserProfile);
router.get('/getUser/:userId', requireAuth, ctrl.getUserProfile);
export default router;