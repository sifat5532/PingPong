import { env } from '../config/env.js';
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import * as authRepo from "../repositories/auth.repository.js";
import { withTransaction } from "../db/pool.js";
import { AppError } from "../errors/AppError.js";

const saltRounds = 10;
const MAX_DEVICES = 5;
const ACCESS_TOKEN_EXP_SECONDS = Number(env.ACCESS_TOKEN_EXP_SECONDS);
const REFRESH_TOKEN_EXP_SECONDS = Number(env.REFRESH_TOKEN_EXP_SECONDS);
const JWT_ACCESS_SECRET = env.JWT_SECRET;
if (!JWT_ACCESS_SECRET || !Number.isFinite(ACCESS_TOKEN_EXP_SECONDS) || !Number.isFinite(REFRESH_TOKEN_EXP_SECONDS)) {
    throw new Error("Missing or invalid JWT env variables");
}

// Makes "user not found" take as long as "wrong password".
const DUMMY_HASH = await bcrypt.hash("dummy-password-for-timing", saltRounds);

const hashPassword = (password) => bcrypt.hash(password, saltRounds);
const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
const createRefreshToken = () => crypto.randomBytes(48).toString('hex');

function createAccessToken({ device_id, user_id }) {
    return jwt.sign(
        { device_id, user_id },
        JWT_ACCESS_SECRET,
        { algorithm: 'HS256', expiresIn: ACCESS_TOKEN_EXP_SECONDS, jwtid: crypto.randomUUID() }
    );
}

export async function register({ username, name, email, password }) {
    // Check if username or email already exists
    const existingUser = await authRepo.findUserByIdentity({ identity: username }) || await authRepo.findUserByIdentity({ identity: email });
    if (existingUser) {
        if(existingUser.username === username) {
            throw new AppError(400, "Username already taken. Please choose a different username.");
        }else if(existingUser.email === email) {
            throw new AppError(400, "Cannot Complete the registration. Please try again later.");
        }
    }
    const passwordHash = await hashPassword(password);
    return authRepo.insertUser({ username, name, email, passwordHash });
}

export async function login({ identity, password, device_name, platform, fcm_token, public_key }) {
    const user = await authRepo.findUserByIdentity({ identity });

    const match = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
    if (!user || !match) throw new AppError(401, "Invalid credentials");

    const refreshToken = createRefreshToken();
    const refresh_expires_at = new Date(Date.now() + REFRESH_TOKEN_EXP_SECONDS * 1000);
    const refresh_token_hash = hashToken(refreshToken);

    // One transaction: if anything throws (including the 403), the revoke is rolled back too.
    const device = await withTransaction(async (db) => {
        await authRepo.lockUser(db, { user_id: user.id }); // serializes concurrent logins for this user

        // Same phone logging in again (or as another account): free its old device slot.
        await authRepo.revokeDevicesByFcmToken(db, { fcm_token });

        const count = await authRepo.countLoggedInDevicesByUserId(db, { user_id: user.id });
        if (count >= MAX_DEVICES) {
            throw new AppError(403, "Maximum number of devices reached. Please logout from another device before logging in.");
        }

        const device = await authRepo.insertDevice(db, {
            user_id: user.id, device_name, platform, fcm_token, public_key,
        });
        await authRepo.insertRefreshToken(db, {
            device_id: device.id, token_hash: refresh_token_hash, refresh_expires_at,
        });
        return device;
    });

    return {
        accessToken: createAccessToken({ device_id: device.id, user_id: user.id }),
        accessTokenExpiresInSeconds: ACCESS_TOKEN_EXP_SECONDS,
        refreshToken,
        device_id: device.id,
        user_id: user.id,
        username: user.username,
        user_name: user.name,
        user_profile_picture: user.profile_pic_url,
    };
}