import {pool} from '../db/pool.js';

export async function updateDeviceLastSeen(deviceId) {
    const now = new Date();
    await pool.query('UPDATE devices SET last_active_at = $1 WHERE id = $2', [now, deviceId]);
}