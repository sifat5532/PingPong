import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    HOST: z.string().optional().default('0.0.0.0'),
    DATABASE_URL: z.string().url(),
    JWT_SECRET: z.string().min(32),
    ACCESS_TOKEN_EXP_SECONDS: z.string(),
    REFRESH_TOKEN_EXP_SECONDS: z.string(),
    FIREBASE_SERVICE_ACCOUNT_PATH: z.string().optional(),
    METERED_TURN_USERNAME: z.string().optional(),
    METERED_TURN_CREDENTIAL: z.string().optional(),
    NODE_ENV: z.enum(['development', 'production', 'test']),
});

const result = envSchema.safeParse(process.env);

if (!result.success) {
    console.error('Invalid environment variables. Please create a valid .env file using .env.example\nErrors:');
    for (const issue of result.error.issues) {
        const path = issue.path.join('.') || '(root)';
        console.error(`  ${path}: ${issue.message}`);
    }
    process.exit(1);
}

export const env = result.data;