import express, { Router } from "express";
import * as ctrl from "./history.controller.js"
import { validate } from "../middlewares/validate.js";
import * as historySchema from "./history.schema.js";
import * as authMiddleware from "../auth/auth.middleware.js";

const router = Router();

router.post('/get-transfer-code', authMiddleware.requireAuth, ctrl.getTransferCode); // get the transfer code
router.post('/get-data/:transfer_code', validate(historySchema.getDataSchema, "params"), validate(historySchema.getDataBodySchema, "body"), ctrl.getData); // get the data by transfer code
router.post('/upload-data/:uploadId', authMiddleware.requireAuth, validate(historySchema.uploadDataSchema, "params"), express.raw({ type: "application/octet-stream", limit: "100mb" }), ctrl.uploadData); // get the data by upload id
export default router;