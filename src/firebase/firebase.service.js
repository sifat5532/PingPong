import { messaging } from './firebase.admin.js';
import { getFcmTokensByDeviceIds, clearFcmTokens } from './firebase.repository.js';

const FCM_MULTICAST_LIMIT = 500; // FCM accepts at most 500 tokens per multicast call

// FCM error codes that mean the token will never work again
const DEAD_TOKEN_CODES = new Set([
    'messaging/registration-token-not-registered',
    'messaging/invalid-registration-token',
]);

// FCM data values must all be strings
function toStringData(data) {
    return Object.fromEntries(
        Object.entries(data).map(([key, value]) => [key, String(value)])
    );
}

// data-only + high priority: wakes the app even in Doze, the app fetches the real content over HTTP and builds the notification
function buildPayload(data) {
    return {
        data: toStringData(data),
        android: { priority: 'high' },
    };
}

/* ---------- low level: talk to FCM only ---------- */

// ONE device. returns { success, invalid } (invalid = true when the token is dead)
export async function sendToOneToken(token, data) {
    try {
        await messaging.send({ token, ...buildPayload(data) });
        return { success: true, invalid: false };
    } catch (err) {
        return { success: false, invalid: DEAD_TOKEN_CODES.has(err.code) };
    }
}

// MANY devices, any amount: goes through the tokens in chunks of 500
// returns { successCount, failureCount, invalidTokens }
export async function sendToManyTokens(tokens, data) {
    let successCount = 0;
    let failureCount = 0;
    const invalidTokens = [];

    for (let start = 0; start < tokens.length; start += FCM_MULTICAST_LIMIT) {
        const chunk = tokens.slice(start, start + FCM_MULTICAST_LIMIT);
        try {
            const res = await messaging.sendEachForMulticast({ tokens: chunk, ...buildPayload(data) });
            successCount += res.successCount;
            failureCount += res.failureCount;
            res.responses.forEach((r, i) => {
                if (!r.success && DEAD_TOKEN_CODES.has(r.error?.code)) invalidTokens.push(chunk[i]);
            });
        } catch (err) {
            // the whole chunk failed (network, auth...), keep going with the next chunk
            failureCount += chunk.length;
            console.error('FCM multicast chunk failed:', err);
        }
    }
    return { successCount, failureCount, invalidTokens };
}

/* ---------- generic: the ones you call from the app ---------- */

// give device ids (any amount) + data. It loads the tokens from the db, sends, and sets dead tokens to NULL.
// never throws, so a push problem can never break message delivery
export async function sendPushToDevices(device_ids, data) {
    try {
        const ids = [...new Set(device_ids)];
        const tokens = await getFcmTokensByDeviceIds(ids);
        if (tokens.length === 0) return { successCount: 0, failureCount: 0 };

        let result;
        let invalidTokens;
        if (tokens.length === 1) {
            const r = await sendToOneToken(tokens[0], data);
            result = { successCount: r.success ? 1 : 0, failureCount: r.success ? 0 : 1 };
            invalidTokens = r.invalid ? [tokens[0]] : [];
        } else {
            const r = await sendToManyTokens(tokens, data);
            result = { successCount: r.successCount, failureCount: r.failureCount };
            invalidTokens = r.invalidTokens;
        }

        await clearFcmTokens(invalidTokens);
        return result;
    } catch (err) {
        console.error('sendPushToDevices failed:', err);
        return { successCount: 0, failureCount: device_ids.length };
    }
}

// same, for a single device
export async function sendPushToDevice(device_id, data) {
    return sendPushToDevices([device_id], data);
}