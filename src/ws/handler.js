import { readdirSync } from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

// src/ folder (this file lives in src/ws/)
const srcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Find every *.ws.js file under src/ (e.g. src/chat/chat.ws.js)
const handlerFiles = readdirSync(srcDir, { recursive: true })
    .filter((file) => file.endsWith('.ws.js'));

// Importing each file runs its registerHandler(...) calls
for (const file of handlerFiles) {
    await import(pathToFileURL(path.join(srcDir, file)).href);
}

// console.log(`Loaded ${handlerFiles.length} WS handler file(s):`, handlerFiles);