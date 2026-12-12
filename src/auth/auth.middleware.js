import { env } from '../config/env.js';
const JWT_ACCESS_SECRET = env.JWT_SECRET;
import  jwt from "./auth.service.js";

export const requireAuth = (req, res, next) => {
    const authHeader = req.headers.authorization || '';
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({ message: "No token provided" });
    }

    const token = authHeader.slice('Bearer '.length).trim();
    try {
        req.loggedInUser = jwt.verify(token, JWT_ACCESS_SECRET, { algorithms: ['HS256'] });
        return next();
    } catch (err) {
        if (err.name === 'TokenExpiredError') {
        return res.status(401).json({ success: false, data: { msg: 'Access Token expired' }});
        }
        return res.status(401).json({ success: false, data: { msg: 'Invalid Access token' }});
    }
}
