import { Router } from "express";
import * as ctrl from "./conversation.controller.js";
import { requireAuth } from "../auth/auth.middleware.js";

const router = Router();

router.get("/", requireAuth, ctrl.getMyConversations);
router.get("/participants/:conversation_id", requireAuth, ctrl.getConveroParticipantsInfo);
export default router;