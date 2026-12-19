import { registerHandler } from '../ws/ws.router.js';
import { userSearchSchema } from './user.schema.js';
import * as userService from './user.service.js';

registerHandler('user:search', {
    schema: userSearchSchema,
    handler: async (socket, data) => {
        return userService.searchUsers(socket, data);
    }
});