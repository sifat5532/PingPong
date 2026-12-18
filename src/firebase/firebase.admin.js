import { readFileSync } from 'node:fs';
import path from 'node:path';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { env } from '../config/env.js';

function loadServiceAccount() {
    return JSON.parse(readFileSync(path.resolve(env.FIREBASE_SERVICE_ACCOUNT_PATH), 'utf8'));
}

const app = getApps().length > 0
    ? getApps()[0]
    : initializeApp({ credential: cert(loadServiceAccount()) });

export const messaging = getMessaging(app);