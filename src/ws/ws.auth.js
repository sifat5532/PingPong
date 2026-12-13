import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AppError } from '../errors/AppError.js';
import * as authRepo from '../auth/auth.repository.js';

export async function authenticateUpgrade(req) {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
        throw new AppError(401, 'Missing or invalid Authorization header');
    }

    const token = authHeader.slice('Bearer '.length).trim();

    let payload;
    try {
        payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] });
    } catch (err) {
        if (err.name === 'TokenExpiredError') throw new AppError(401, 'Access token expired');
        throw new AppError(401, 'Invalid access token');
    }

    const device = await authRepo.findActiveDevice({
        device_id: payload.device_id,
        user_id: payload.user_id,
    });
    if (!device) throw new AppError(401, 'This device is logged out');

    return { user_id: device.user_id, device_id: device.id };
}