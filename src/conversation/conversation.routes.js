import { Router } from "express";
import * as ctrl from "./conversation.controller.js";
import { requireAuth } from "../auth/auth.middleware.js";

const router = Router();

router.get("/", requireAuth, ctrl.getMyConversations);

export default router;