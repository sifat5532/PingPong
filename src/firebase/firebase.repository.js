import { pool } from '../db/pool.js';

// fcm tokens of the given devices (devices without a token or revoked devices are skipped)
export async function getFcmTokensByDeviceIds(device_ids) {
    if (device_ids.length === 0) return [];
    const { rows } = await pool.query(
        `SELECT fcm_token FROM devices
         WHERE id = ANY($1::int[]) AND fcm_token IS NOT NULL AND revoked_at IS NULL`,
        [device_ids]
    );
    return rows.map(row => row.fcm_token);
}

// FCM said these tokens are dead, so set them to NULL.
// matching by the token (not the device id) means a token that the device has already refreshed is never wiped by mistake
export async function clearFcmTokens(tokens) {
    if (tokens.length === 0) return;
    await pool.query(
        `UPDATE devices SET fcm_token = NULL
         WHERE fcm_token = ANY($1::text[])`,
        [tokens]
    );
}