import { z } from "zod";

export const userSearchSchema = z.object({
    query: z.string().trim().min(2, "Query must be at least 2 characters").max(50),
    limit: z.number().int().min(1).max(20).optional().default(10),
});