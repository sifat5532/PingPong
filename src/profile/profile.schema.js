import { z } from "zod";

export const profileUpdateSchema = z.object({
    username: z.string().trim().min(1, "Cannot be empty").max(50, "Username must be at most 50 characters").regex(
        /^[a-z][a-z0-9_]{0,49}$/ ,
        "Must start with a lowercase letter and contain only lowercase letters, digits, or underscores"
    ).optional(),
    name: z.string().trim().min(1, "Cannot be empty").max(100, "Name must be at most 100 characters").optional()
    ,
    email: z.string().trim().toLowerCase().email().min(1, "Cannot be empty").max(254).optional(),
    bio: z.string().trim().max(200, "Bio must be at most 200 characters").optional()
}
).refine(
    (data) => Object.values(data).some(value => value !== undefined),
    {
        message: "At least one field must be provided",
    })
;
