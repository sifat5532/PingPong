import { registerHandler } from '../ws/ws.router.js';
import {
    addMembersSchema,
    conversationIdSchema,
    memberActionSchema,
} from './group.schema.js';
import * as groupService from './group.service.js';

registerHandler('group:addMembers', {
    schema: addMembersSchema,
    handler: (socket, data) => groupService.addMembers(socket, data),
});

registerHandler('group:makeAdmin', {
    schema: memberActionSchema,
    handler: (socket, data) => groupService.makeAdmin(socket, data),
});

registerHandler('group:leave', {
    schema: conversationIdSchema,
    handler: (socket, data) => groupService.leaveGroup(socket, data),
});

registerHandler('group:delete', {
    schema: conversationIdSchema,
    handler: (socket, data) => groupService.deleteGroup(socket, data),
});

registerHandler('group:members', {
    schema: conversationIdSchema,
    handler: (socket, data) => groupService.getMembers(socket, data),
});

registerHandler('group:kick', {
    schema: memberActionSchema,
    handler: (socket, data) => groupService.kickMember(socket, data),
});