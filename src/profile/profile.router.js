import { Router } from 'express';
import { upload } from './profile.middleware.js';
import * as ctrl from './profile.controller.js';
import { requireAuth } from '../auth/auth.middleware.js';
const router = Router();

router.post('/uploadDP', requireAuth, upload.single('dp'), ctrl.uploadDP);

export default router;