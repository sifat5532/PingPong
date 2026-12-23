import { z } from "zod";

export const getDataSchema = z.object({
    transfer_code: z.string().min(1, "transfer_code is required"),
});


export const getDataBodySchema = z.object({
    device_name: z.string().trim().max(100, "Device name must be within 100 characters"),
    platform: z.string().trim().max(16, "Platform name must be within 16 characters"),
    fcm_token: z.string().trim().max(170, "fcm_token size can not be larger than 170"),
    public_key: z.string().trim().max(64, "Public key length should not be larger than 64 characters")
});

export const uploadDataSchema = z.object({
    uploadId: z.uuid("Invalid uploadId"),
});