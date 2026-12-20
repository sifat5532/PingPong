// One place that decides how a message looks when it is sent to a device.
// Rule: bytes inside the server (Buffer / bytea), base64 STRING on the wire (JSON).

export function ciphertextToBase64(ciphertext) {
    if (typeof ciphertext === 'string') return ciphertext; // already base64
    if (Buffer.isBuffer(ciphertext)) return ciphertext.toString('base64');
    if (ciphertext instanceof Uint8Array) return Buffer.from(ciphertext).toString('base64');
    throw new Error('Unsupported ciphertext type');
}

// Used for EVERY "message:receive" payload (live websocket, pending sync, HTTP pending list)
export function toReceivePayload(row) {
    return {
        event_id: row.event_id,
        conversation_id: row.conversation_id,
        sender_id: row.sender_id,
        sender_device_id: row.sender_device_id,
        ciphertext: ciphertextToBase64(row.ciphertext),
        conversation_seq: Number(row.conversation_seq), // pg returns BIGINT as a string
    };
}
