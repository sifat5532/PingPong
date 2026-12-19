import { Router }   from "express";
import * as ctrl from "./chat.controller.js"
import { validate } from "../middlewares/validate.js";
import * as chatSchema from "./chat.schema.js";
import { requireAuth } from "../auth/auth.middleware.js"

const router = Router();

router.get('/pending-msgs/:conversationId', requireAuth, validate(chatSchema.getPendingMessages, "params"), ctrl.getPendingMessages);
router.post('/delete-received-msgs', requireAuth, validate(chatSchema.deleteReceivedMessages, "body"), ctrl.deleteReceivedMessages);

export default router;