import { AppError } from '../errors/AppError.js';

const handlers = new Map(); // 'message:send' => { schema, handler }

// called by the functions that handles this event, to register the handler for this event
export function registerHandler(event, { schema, handler }) {
    handlers.set(event, { schema, handler });
}

// called by the WebSocket server when a message is received
export async function routeMessage(socket, message) {
    const { event, event_id, data } = message ?? {};
    const reply = (success, body) => socket.send(JSON.stringify({ success, event, event_id, data: body }));

    try {
        const entry = handlers.get(event);
        if (!entry) return reply(false, { error: `No handler registered for event '${event}'` });

        const payload = entry.schema.safeParse(data);
        if (!payload.success) {
            return reply(false, {
                error: `Invalid payload for event '${event}'`,
                details: payload.error.flatten().fieldErrors,
            });
        }

        const result = await entry.handler(socket, payload.data);
        reply(true, result ?? null);
    } catch (err) {
        if (err instanceof AppError) return reply(false, { error: err.message, details: err.details });
        console.error(`WS handler '${event}' failed:`, err);
        reply(false, { error: 'Internal server error' });
    }
}