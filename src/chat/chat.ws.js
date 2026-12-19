import { registerHandler } from '../ws/ws.router.js';
import { pendingMessageSchema } from './chat.schema.js';
import { conversationOpenOrExitSchema } from './chat.schema.js';
import { conversationCreateSchema } from './chat.schema.js';
import { messageSeenSchema } from './chat.schema.js';
import * as chatService from './chat.service.js';

registerHandler('message:send', {
    schema: pendingMessageSchema,
    handler: async (socket, data) =>{
        return chatService.sendMessage(socket, data);
    }
});

registerHandler('conversation:openOrExit', {
    schema: conversationOpenOrExitSchema,
    handler: async (socket, data) =>{
        return await chatService.conversationOpenOrExit(socket, data);
    }
});

registerHandler('message:seen', {
    schema: messageSeenSchema,
    handler: async (socket, data) =>{
        return await chatService.messageSeen(socket, data);
    }
});

registerHandler('conversation:create', {
    schema: conversationCreateSchema,
    handler: async (socket, data) =>{
        return await chatService.createConversation(socket, data);
    }
});