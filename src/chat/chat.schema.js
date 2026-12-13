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