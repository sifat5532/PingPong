import { WebSocketServer } from 'ws';
import { authenticateUpgrade } from './ws.auth.js';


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

    wss.on('connection', (ws) => {
        console.log('New WebSocket connection', ws.session);
    });

    return wss;
}