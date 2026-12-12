import { z } from "zod";

export const registrationSchema = z.object({
    username: z.string().trim().min(1, "Username is required").max(50, "Username must be at most 50 characters").regex(
        /^[a-z][a-z0-9_]{0,49}$/,
        "Must start with a lowercase letter and contain only lowercase letters, digits, or underscores"
    ),
    name: z.string().trim().min(1, "Name is required").max(100, "Name must be at most 100 characters")
    ,
    email: z.string().trim().toLowerCase().email().max(254),
    password: z.string().min(6, "Your password must containt at least 6 characters")
        .max(50, "Your password must be within 50 characters")
});

export const loginSchema = z.object({
    identity: z.string().trim().min(1, "Enter email or username").max(254, "Invalid credentials"),
    password: z.string().max(50, "Too long password"),
    device_name: z.string().trim().max(100, "Device name must be within 100 characters"),
    platform: z.string().trim().max(16, "Platform name must be within 16 characters"),
    fcm_token: z.string().trim().max(170, "fcm_token size can not be larger than 170"),
    public_key: z.string().trim().max(64, "Public key length should not be larger than 64 characters")
});

export const refreshTokenSchema = z.object({
    refresh_token: z.string().trim().min(1, "Refresh token is required").max(512, "Refresh token is too long")
});
