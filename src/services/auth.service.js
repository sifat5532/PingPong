import { env } from '../config/env.js';
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import jwt from 'jsonwebtoken'
import * as authRepo from "../repositories/auth.repository.js";

import { AppError, NotFoundError } from "../errors/AppError.js";

const saltRounds = 10;
const ACCESS_TOKEN_EXP_SECONDS = Number(env.ACCESS_TOKEN_EXP_SECONDS); // e.g. 900
const REFRESH_TOKEN_EXP_SECONDS = Number(env.REFRESH_TOKEN_EXP_SECONDS); // e.g. 604800
const JWT_ACCESS_SECRET = env.JWT_SECRET;
if (!JWT_ACCESS_SECRET || !Number.isFinite(ACCESS_TOKEN_EXP_SECONDS) || !Number.isFinite(REFRESH_TOKEN_EXP_SECONDS)) {
    throw new Error("Missing or invalid JWT env variables");
}

const now = () => Math.floor(Date.now());

async function hashPassword(password) {
    return bcrypt.hash(password, saltRounds);
}
export async function register({ username, name, email, password }) {
    const passwordHash = await hashPassword(password);

    return await authRepo.insertUser({ username, name, email, passwordHash });
}

function hashToken(token) {
    return crypto.createHash('sha256').update(token).digest('hex');
}

function createAccessToken(device) {
    return jwt.sign(
        { sub: device.id, user: device.user_id },
        JWT_ACCESS_SECRET,
        {
            algorithm: 'HS256',
            expiresIn: ACCESS_TOKEN_EXP_SECONDS, // a number = seconds
            jwtid: crypto.randomUUID(),
        }
    );
}

function createRefreshToken() {
    const rawToken = crypto.randomBytes(48).toString('hex');
    return rawToken;
}

export async function login({ identity, password, device_id, device_name, platform, fcm_token, public_key }) {
    const user = await authRepo.findUserByIdentity({ identity });

    if (!user) throw new AppError(401, "user credentials");

    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) throw new AppError(401, "Invalid credentials");

    const refreshToken = createRefreshToken();
    const refresh_expires_at = new Date(Date.now() + REFRESH_TOKEN_EXP_SECONDS * 1000);
    const refresh_token_hash = hashToken(refreshToken);

    let device = null;
    if (device_id) {
        device = await authRepo.findDeviceByDeviceId_UserId({
            user_id: user.id,
            device_id,
        });
    }
    if (device) {
        const active = device.revoked_at === null && new Date(device.refresh_expires_at) > new Date();
        if (active) throw new AppError(409, "Already logged in on this device");
    }

    if (device?.id) {
        await authRepo.updateRefreshToken({
            device_id,
            refresh_token_hash,
            refresh_expires_at,
            fcm_token: fcm_token ?? null,
        });
    } else {
        device = await authRepo.insertDevice({
            user_id: user.id,
            device_name,
            platform,
            fcm_token: fcm_token ?? null,
            refresh_token_hash,
            refresh_expires_at,
            public_key,
        });
    }

    return {
        accessToken: createAccessToken(device),
        accessTokenExpiresInSeconds: ACCESS_TOKEN_EXP_SECONDS,
        refreshToken,
        device_id: device.id,
        user_id: user.id,
        username: user.username,
        user_name: user.name,
        user_profile_picture: user.user_profile_picture
    };


}