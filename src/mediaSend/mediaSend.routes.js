import { Router } from "express";
import * as ctrl from "./mediaSend.controller.js";
import { requireAuth } from "../auth/auth.middleware.js";
import { requireMember , upload } from "./mediaSend.middleware.js";
import { conversationParams , mediaParams , mediaBody} from "./mediaSend.schema.js";
import { validate} from "../middlewares/validate.js";
const router = Router();



router.post("/:conversation_id/media" , requireAuth , validate(conversationParams , "params") , requireMember , upload.array('files' , 5) , ctrl.sendMedia);
router.get("/media/:media_id" , requireAuth , validate(mediaParams , "params") , ctrl.getMediaById);
router.delete("/media" , requireAuth , validate(mediaBody , "body") , ctrl.deleteMediaById);
export default router;