// register, login, logout, refresh token, forgot password, reset password

import { Router }   from "express";
import * as ctrl from "../controllers/auth.controller.js"
import { validate } from "../middlewares/validate.js";
import * as authSchema from "../schemas/auth.schema.js";

const router = Router();

router.post("/register" , validate(authSchema.registationSchema , "body") , ctrl.register);
router.post("/login" , validate(authSchema.loginSchema , "body") , ctrl.login);


export default router;