import { z } from "zod";

export const pendingMessageSchema = z.object({
    event_id: z.string().uuid(),
    conversation_id: z.number().int().positive(),
    created_at: z.coerce.date().optional(),
    recipients: z
        .array(
            z.object({
                recipient_device_id: z
                    .number({
                        required_error: 'recipient_device_id is required',
                        invalid_type_error: 'recipient_device_id must be a number (not null)',
                    })
                    .int()
                    .positive(),
                ciphertext: z.string()
                    .transform((s) => Buffer.from(s, 'base64'))
                    .refine(
                        (buf) => buf.length >= 1 && buf.length <= 1048576,
                        'Ciphertext must be between 1 byte and 1 MiB'
                    ),
            })
        )
        .min(1)
        .superRefine((recipients, ctx) => {
            const seen = new Set();
            recipients.forEach((r, i) => {
                const id = r.recipient_device_id;
                if (seen.has(id)) {
                    ctx.addIssue({
                        code: z.ZodIssueCode.custom,
                        message: `Duplicate recipient_device_id: ${id}`,
                        path: [i, 'recipient_device_id'],
                    });
                }
                seen.add(id);
            });
        }),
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

export const messageSeenSchema = z.object({
    msg_sender_id: z.number().int().positive(),
    event_id: z.string().uuid(),
    conversation_id: z.number().int().positive(),
    last_seq_num: z.number().int().nonnegative(),
});

export const getPendingMessages = z.object({
    conversationId: z.coerce.number().int().positive(),
});

export const deleteReceivedMessages = z.object({
    conversation_id: z.coerce.number().int().positive(),
    last_seq_num: z.coerce.number().int().nonnegative(),
});

export const conversationCreateSchema = z.object({
    type: z.enum(['direct', 'group']),
    participants: z.array(z.number().int().positive()).min(1),
    name: z.string().trim().optional(),
}).superRefine((data, ctx) => {
    if (data.type === 'group' && !data.name) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['name'],
            message: 'Name is required for group conversations',
        });
    }
});