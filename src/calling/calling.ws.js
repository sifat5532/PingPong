import { registerHandler } from '../ws/ws.router.js';
import * as callingService from './calling.service.js';
import {
    emptySchema,
    callStartSchema,
    callAnswerSchema,
    callSignalSchema,
    callEndSchema,
} from './calling.schema.js';

registerHandler('call:iceServers', {
    schema: emptySchema,
    handler: () => callingService.iceServers(),
});

registerHandler('call:pending', {
    schema: emptySchema,
    handler: (socket) => callingService.pendingCall(socket),
});

registerHandler('call:start', {
    schema: callStartSchema,
    handler: (socket, data) => callingService.startCall(socket, data),
});

registerHandler('call:answer', {
    schema: callAnswerSchema,
    handler: (socket, data) => callingService.answerCall(socket, data),
});

registerHandler('call:signal', {
    schema: callSignalSchema,
    handler: (socket, data) => callingService.signalCall(socket, data),
});

registerHandler('call:end', {
    schema: callEndSchema,
    handler: (socket, data) => callingService.endCall(socket, data),
});
