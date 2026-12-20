import { WebSocketServer } from 'ws';
import { authenticateUpgrade } from './ws.auth.js';
import { addSocketWithDevice } from './connection.manager.js';
import { removeSocketWithDevice } from './connection.manager.js';
import { routeMessage } from './ws.router.js';
import './handler.js'; // registers all *.ws.js event handlers
import { updateDeviceLastSeen, userConnected, userDisconnected, stopTypingOnClose } from '../realtime/realtime.service.js';
import { syncPendingMsg } from '../syncPending/syncPending.service.js';
import { getLastDeliveredNSeenSeqnum } from '../syncPending/syncPending.repository.js';

const HEARTBEAT_INTERVAL_SECONDS = 30;

export function createWebSocketServer(server) {
    const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });

    server.on('upgrade', async (req, socket, head) => {
        socket.on('error', () => { });
        if (!req.url.startsWith('/ws')) return socket.destroy();

        try {
            const session = await authenticateUpgrade(req);
            wss.handleUpgrade(req, socket, head, (ws) => {
                ws.session = session;
                wss.emit('connection', ws, req);
            });
        } catch (err) {
            if (!err.status) console.error('WS upgrade failed:', err);
            socket.end(`HTTP/1.1 ${err.status === 401 ? '401 Unauthorized' : '500 Internal Server Error'}\r\nConnection: close\r\n\r\n`);
        }
    });

    wss.on('connection', async (socket) => {

        // socket specific properties
        socket.isAlive = true;
        socket.isSyncing = false;
        socket.openedConversation = {};
        socket.openedConversation.id = -1 // -1 means no conversation is opened. And only one conversation can be opened at a time per socket.
        socket.openedConversation.participants = []; // array of user_ids of participants in the opened conversation. used for sending typing indicator and other notifications to the participants of the opened conversation.

        socket.isTyping = false; // true if a conversation is open and user is typing, false otherwise

        // pong part
        socket.on('pong', () => { socket.isAlive = true; });

        socket.on('message', (raw) => {
            let message;
            try {
                message = JSON.parse(raw.toString());
            } catch (e) {
                console.log(e);
                return socket.send(JSON.stringify({ success: false, data: { error: 'Invalid JSON' } }));
            }
            routeMessage(socket, message);
        });

        socket.on('error', (err) => console.error('WS error:', err.message));
        socket.on('close', async () => {
            stopTypingOnClose(socket); // must stay BEFORE removeSocketWithDevice
            removeSocketWithDevice(socket);
            userDisconnected(socket.session.user_id);
            await updateDeviceLastSeen(socket.session.device_id);
        });
        addSocketWithDevice(socket);
        userConnected(socket.session.user_id);
        syncPendingMsg(socket).catch((err) => socket.send(JSON.stringify({ success: false, data: { error: 'Failed to sync pending messages' } })));
        try {
            const receipts = await getLastDeliveredNSeenSeqnum({ user_id: socket.session.user_id });
            if (receipts && receipts.length > 0) {
                socket.send(JSON.stringify({
                    event: 'message:receipts_status',
                    data: { receipts }
                }));
            }
        } catch (err) {
            console.log(err);
            socket.send(JSON.stringify({ success: false, data: { error: 'Failed to fetch message receipts' } }));
        }
    });

    const interval = setInterval(() => {
        wss.clients.forEach((socket) => {
            if (socket.isAlive === false) {
                return socket.terminate();
            }

            socket.isAlive = false;
            socket.ping();
        })
    }, HEARTBEAT_INTERVAL_SECONDS * 1000);

    return wss;
}