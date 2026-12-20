import { env } from '../config/env.js';
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import * as authRepo from "./auth.repository.js";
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
        if (existingUser.username === username) {
            throw new AppError(400, "Username already taken. Please choose a different username.");
        } else if (existingUser.email === email) {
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
    const { convo, convoParticipants, convoParticipantsDevice, otherDevices } = await getUserConversations({ user_id: user.id });
    sendNewDeviceInfo([...convoParticipantsDevice, ...otherDevices], device)
    .catch((err) => console.error('Sending new device info failed:', err));
    return {
        accessToken: createAccessToken({ device_id: device.id, user_id: user.id }),
        accessTokenExpiresInSeconds: ACCESS_TOKEN_EXP_SECONDS,
        refreshToken,
        device_id: device.id,
        user_id: user.id,
        username: user.username,
        user_name: user.name,
        user_profile_picture: user.profile_pic_url,
        conversations: convo,
        conversationParticipants: convoParticipants,
        conversationParticipantsDevices: convoParticipantsDevice,
        otherDevices: otherDevices
    };
}

export async function refreshToken({ refresh_token }) {
    const refresh_token_hash = hashToken(refresh_token);

    const result = await withTransaction(async (db) => {
        const rec = await authRepo.findRefreshTokenByHash(db, { token_hash: refresh_token_hash });
        if (!rec) throw new AppError(401, "Invalid refresh token");
        if (rec.refresh_expires_at < new Date()) throw new AppError(401, "Refresh token expired");
        if (rec.revoked_at) throw new AppError(401, "Logged out from this device earlier. Please login again.");

        if (rec.token_used_at) {
            await authRepo.revokeDeviceById(db, { device_id: rec.device_id });
            return { reuseDetected: true };
        }

        const marked = await authRepo.markRefreshTokenAsUsed(db, { token_hash: refresh_token_hash, used_at: new Date() });
        if (!marked) throw new AppError(409, "Refresh token already used");

        const newRefreshToken = createRefreshToken();
        await authRepo.insertRefreshToken(db, {
            device_id: rec.device_id,
            token_hash: hashToken(newRefreshToken),
            refresh_expires_at: new Date(Date.now() + REFRESH_TOKEN_EXP_SECONDS * 1000),
        });
        return { newRefreshToken, device_id: rec.device_id, user_id: rec.user_id };
    });

    if (result.reuseDetected) {
        throw new AppError(401, "Refresh token reuse detected. You have been logged out from this device.");
    }

    return {
        accessToken: createAccessToken({ device_id: result.device_id, user_id: result.user_id }),
        accessTokenExpiresInSeconds: ACCESS_TOKEN_EXP_SECONDS,
        refreshToken: result.newRefreshToken,
    };
}


export async function logout({ refresh_token }, req) {
    const refresh_token_hash = hashToken(refresh_token);

    await withTransaction(async (db) => {
        const rec = await authRepo.findRefreshTokenByHash(db, { token_hash: refresh_token_hash });
        if (!rec) throw new AppError(401, "Invalid refresh token");
        if (req.loggedInUser.user_id != rec.user_id) throw new AppError(401, "Your are not allowed to logout from this device");
        if (rec.refresh_expires_at < new Date()) throw new AppError(401, "Refresh token expired");
        if (rec.revoked_at) throw new AppError(401, "Logged out from this device earlier. Please login again.");

        return await authRepo.revokeDeviceById(db, { device_id: rec.device_id });
    });
}


export async function getUserConversations({ user_id , device_id }) {
    const convo = await authRepo.getUserConvo({ user_id });
    const convoMembers = await authRepo.getUserConvoMembers({ user_id });
    const convoParticipants = await authRepo.getUserConvoParticipants({ user_id });
    const convoParticipantsDevice = await authRepo.getUserConvoParticipantDevices({ user_id });
    const otherDevices = await authRepo.getUserOtherDevices({ user_id, device_id });
    return { convo, convoMembers, convoParticipants, convoParticipantsDevice, otherDevices };
}
async function sendNewDeviceInfo(targetDevices, newDevice) {
    const payload = {
        user_id: newDevice.user_id,
        device_id: newDevice.id,
        device_name: newDevice.device_name,
        platform: newDevice.platform,
        public_key: newDevice.public_key,
    };
    const pushDeviceIds = [];
    const acks = [];

    for (const d of targetDevices) {
        const socket = getSocketByDeviceId(d.device_id);
        if (socket && socket.readyState === 1) {
            acks.push(
                sendWithAck(socket, 'device:new', payload).then((ok) => {
                    if (!ok) pushDeviceIds.push(d.device_id);
                })
            );
        } else {
            pushDeviceIds.push(d.device_id);
        }
    }
    await Promise.all(acks);

    if (pushDeviceIds.length) {
        await sendPushToDevices(pushDeviceIds, {
            type: 'device:new',
            user_id: String(payload.user_id),
            device_id: String(payload.device_id),
            device_name: String(payload.device_name ?? ''),
            platform: String(payload.platform ?? ''),
            public_key: String(payload.public_key),
        });
    }
}