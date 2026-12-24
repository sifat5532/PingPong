import { env } from '../config/env.js';
import crypto from 'crypto';
import * as historyRepo from "./history.repository.js";
import { withTransaction } from "../db/pool.js";
import { AppError } from "../errors/AppError.js";
import jwt from 'jsonwebtoken';
import { notifyLater } from "../auth/auth.service.js";
import { getSocketByDeviceId } from "../ws/connection.manager.js";

const EXPIRY_TIME_IN_MINS = 30;
const GAP_BETWEEN_CODES_IN_MINS = 2;

const MAX_DEVICES = 5;
const UPLOAD_TIMEOUT_MS = 2 * 60 * 1000;
const ACCESS_TOKEN_EXP_SECONDS = Number(env.ACCESS_TOKEN_EXP_SECONDS);
const REFRESH_TOKEN_EXP_SECONDS = Number(env.REFRESH_TOKEN_EXP_SECONDS);

const pendingUploads = new Map(); // uploadId -> resolve
const uploadDevices = new Map(); // uploadId -> device_id allowed to upload

const hashCode = (code) => crypto.createHash('sha256').update(code).digest('hex');
const generateTransferCode = () => crypto.randomBytes(48).toString('hex');

export async function getTransferCode(userId, deviceId) {
    const existingCodeInfo = await historyRepo.getTransferCodeByUserId(userId, deviceId);
    if (existingCodeInfo && existingCodeInfo.created_at.getTime() + GAP_BETWEEN_CODES_IN_MINS * 60 * 1000 > Date.now()) {
        throw new AppError(400, `Transfer code already exists and it was created less than ${GAP_BETWEEN_CODES_IN_MINS} minutes ago. Please wait before requesting a new code.`);
    }
    // delete existing code if it exists
    if (existingCodeInfo) {
        await historyRepo.deleteTransferCodeByUserId(existingCodeInfo.id);
    }
    const transferCode = generateTransferCode();
    const expiresAt = new Date(Date.now() + EXPIRY_TIME_IN_MINS * 60 * 1000);
    const hashedTransferCode = hashCode(transferCode);
    await historyRepo.insertTransferCode({ userId, deviceId, hashedTransferCode, expiresAt, createdAt: new Date() });
    return transferCode;
}

function sendTrigger(socket, event, data) {
    socket?.send(JSON.stringify({ type: 'trigger', event, data }));
}

export async function getData(transferCode, { device_name, platform, fcm_token, public_key }) {
    const hashedTransferCode = hashCode(transferCode);
    const refreshToken = crypto.randomBytes(48).toString('hex');

    const result = await withTransaction(async (db) => {
        // lock the row for update to prevent race conditions
        const codeInfo = await historyRepo.lockTransferCode(db, { hashedTransferCode });
        if (!codeInfo || codeInfo.expires_at < new Date()) {
            throw new AppError(400, "Invalid, expired or already used transfer code");
        }

        const revoked = await historyRepo.revokeDevicesByFcmToken(db, { fcm_token });
        const count = await historyRepo.countLoggedInDevices(db, { user_id: codeInfo.user_id });
        if (count >= MAX_DEVICES) {
            throw new AppError(403, "Maximum number of devices reached. Please logout from another device before logging in.");
        }

        const senderSocket = getSocketByDeviceId(codeInfo.device_id);
        if (!senderSocket || senderSocket.readyState !== 1) {
            throw new AppError(400, "The other device is offline. Keep the app open on it to transfer history.");
        }

        // ask A to upload and wait here until it does
        const uploadId = crypto.randomUUID();
        const historyData = await new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                pendingUploads.delete(uploadId);
                uploadDevices.delete(uploadId);
                reject(new AppError(504, "The other device did not send the history in time."));
            }, UPLOAD_TIMEOUT_MS);

            pendingUploads.set(uploadId, (data) => {
                clearTimeout(timer);
                resolve(data);
            });
            uploadDevices.set(uploadId, codeInfo.device_id);
            sendTrigger(senderSocket, 'history:send', { uploadId, public_key });
        });

        await historyRepo.markTransferCodeAsUsed(db, { id: codeInfo.id });

        const device = await historyRepo.insertDevice(db, {
            user_id: codeInfo.user_id, device_name, platform, fcm_token, public_key,
        });
        await historyRepo.insertRefreshToken(db, {
            device_id: device.id,
            token_hash: hashCode(refreshToken),
            refresh_expires_at: new Date(Date.now() + REFRESH_TOKEN_EXP_SECONDS * 1000),
        });

        const senderPublicKey = await historyRepo.getDevicePublicKey(db, { device_id: codeInfo.device_id });

        return { device, revoked, historyData, senderPublicKey, senderDeviceId: codeInfo.device_id };
    });

    const { device, revoked, historyData, senderPublicKey, senderDeviceId } = result;

    notifyLater(device, 'device:new'); // no await
    revoked.forEach((d) => notifyLater(d, 'device:loggedout'));
    sendTrigger(getSocketByDeviceId(senderDeviceId), 'history:sendSuccessful', { device_id: device.id });

    return {
        accessToken: jwt.sign(
            { device_id: device.id, user_id: device.user_id },
            env.JWT_SECRET,
            { algorithm: 'HS256', expiresIn: ACCESS_TOKEN_EXP_SECONDS, jwtid: crypto.randomUUID() }
        ),
        accessTokenExpiresInSeconds: ACCESS_TOKEN_EXP_SECONDS,
        refreshToken,
        device_id: device.id,
        user_id: device.user_id,
        sender_public_key: senderPublicKey,
        history_data: historyData.toString('base64'),
    };
}

export function uploadData(uploadId, deviceId, data) {
    const resolve = pendingUploads.get(uploadId);
    if (!resolve) throw new AppError(404, "Invalid or expired uploadId");

    if (uploadDevices.get(uploadId) !== deviceId) {
        throw new AppError(403, "This device is not allowed to upload this history");
    }

    pendingUploads.delete(uploadId);
    uploadDevices.delete(uploadId);
    resolve(data);
}