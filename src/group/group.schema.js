import { z } from "zod";

const id = z.number().int().positive();

export const conversationIdSchema = z.object({
    conversation_id: id,
});

export const addMembersSchema = z.object({
    conversation_id: id,
    user_ids: z.array(id).min(1).max(50),
});

// used by both makeAdmin and kick
export const memberActionSchema = z.object({
    conversation_id: id,
    user_id: id,
});

export const groupPictureParamsSchema = z.object({
    conversationId: z.coerce.number().int().positive(),
});