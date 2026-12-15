import { registerHandler } from '../ws/ws.router.js';
import * as realTimeService from './realtime.service.js';
import { typingSchema  } from './realtime.schema.js';


registerHandler('typing:startOrEnd', {
    schema: typingSchema,
    handler: async (socket, data) => {
        return realTimeService.handleTypingIndicator(socket, data);
    }
});

