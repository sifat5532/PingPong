import { app } from './app.js';
import { env } from './config/env.js';
import http from 'http';
import os from 'os';
import { createWebSocketServer } from './ws/index.js';

const server = http.createServer(app);
createWebSocketServer(server);

const PORT = env.PORT;
const HOST = env.HOST;

function getLanIPs() {
    return Object.values(os.networkInterfaces())
        .flat()
        .filter((i) => i.family === 'IPv4' && !i.internal)
        .map((i) => i.address);
}

server.listen(PORT, HOST, () => {
    console.log('Server is running. You can use Network url to access the server from other devices in the same network (Wifi).');
    if (env.NODE_ENV === 'development') {
        console.log(`Local:   http://localhost:${PORT}`);
    }
    if (HOST === '0.0.0.0') {
        getLanIPs().forEach((ip) => console.log(`Network: http://${ip}:${PORT}`));
    }
});