import { app } from './app.js';
import { env } from './config/env.js';
import http from 'http';

const server = http.createServer(app);
const PORT = env.PORT || 3000;
const HOST = env.HOST || '0.0.0.0';

server.listen(PORT, HOST, () => {
    const baseUrl = HOST === '0.0.0.0' ? `http://localhost:${PORT}`: `http://${HOST}:${PORT}`;

    console.log(`Server is running at ${baseUrl}`);
});