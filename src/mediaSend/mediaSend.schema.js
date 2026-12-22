import { z } from 'zod';

export const conversationParams = z.object({ conversation_id:  z.coerce.number().int().positive() });
export const mediaParams = z.object({ media_id: z.uuid() });
export const mediaBody = z.object({ media_ids: z.array(z.uuid()) });