import { z } from "zod";

export const emptySchema = z.object({}).optional().default({});

export const callStartSchema = z.object({
    call_id: z.string().uuid(),
    conversation_id: z.number().int().positive(),
    is_video: z.boolean(),
    sdp: z.string().min(1).max(100000),
});

export const callAnswerSchema = z.object({
    call_id: z.string().uuid(),
    sdp: z.string().min(1).max(100000),
});

// data is passed to the other person as it is (ICE candidate or video on/off)
export const callSignalSchema = z.object({
    call_id: z.string().uuid(),
    data: z.record(z.string(), z.any()),
});

export const callEndSchema = z.object({
    call_id: z.string().uuid(),
    reason: z.enum(['hangup', 'declined', 'busy', 'failed']),
});
