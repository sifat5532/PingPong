import { randomUUID } from 'crypto';

const pending = new Map(); // ack_id -> { resolve, timer }

// resolves true if client acked, false on timeout / closed socket
export function sendWithAck(socket, event, data, timeoutMs = 50000) {
    return new Promise((resolve) => {
        if (socket.readyState !== 1) return resolve(false);
        const ack_id = randomUUID();
        const timer = setTimeout(() => { pending.delete(ack_id); resolve(false); }, timeoutMs);
        pending.set(ack_id, { resolve, timer });
        console.log(`Sending message with ack_id ${ack_id} to socket ${socket.session.device_id}`);
        socket.send(JSON.stringify({ type: 'trigger', event, ack_id, data }));
    });
}

export function handleAck(ack_id) {
    const p = pending.get(ack_id);
    if (!p) return;
    clearTimeout(p.timer);
    pending.delete(ack_id);
    p.resolve(true);
}