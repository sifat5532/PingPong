// register, login, logout, refresh token, forgot password, reset password

import { Router }   from "express";
import * as ctrl from "./auth.controller.js"
import { validate } from "../middlewares/validate.js";
import * as authSchema from "./auth.schema.js";
import * as authMiddleware from "./auth.middleware.js";

const router = Router();

router.post("/register" , validate(authSchema.registrationSchema , "body") , ctrl.register);
router.post("/login" , validate(authSchema.loginSchema , "body") , ctrl.login);
router.post('/refresh-token', validate(authSchema.refreshTokenSchema , "body") , ctrl.refreshToken);
router.post("/logout" , authMiddleware.requireAuth , validate(authSchema.refreshTokenSchema , "body")  , ctrl.logout);

export default router;