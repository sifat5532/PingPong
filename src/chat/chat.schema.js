import { z } from "zod";

export const pendingMessageSchema = z.object({
    event_id: z.string().uuid(),
    conversation_id: z.number().int().positive(),
    created_at: z.coerce.date().optional(),
    sender_device_id: z.number().int().positive(),
    recipients: z.array(
        z.object({
            recipient_device_id: z.number().int().positive(),
            ciphertext: z.string()
                .transform((s) => Buffer.from(s, 'base64'))
                .refine(
                    (buf) => buf.length >= 1 && buf.length <= 1048576,
                    'Ciphertext must be between 1 byte and 1 MiB'
                ),
        })
    ).min(1),
});

export const conversationOpenOrExitSchema = z
    .object({
        conversation_id: z.number().int().positive(),
        action: z.enum(['open', 'exit']),
        last_message_seq_num: z.number().int().nonnegative().optional(),
    })
    .superRefine((data, ctx) => {
        if (data.action === 'open' && data.last_message_seq_num === undefined) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['last_message_seq_num'],
                message: 'last_message_seq_num is required when action is "open"',
            });
        }
    });