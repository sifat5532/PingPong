import { z } from "zod";

export const typingSchema = z.object({
    conversation_id: z.number().int().positive(),
    action: z.enum(['start', 'end']),
});