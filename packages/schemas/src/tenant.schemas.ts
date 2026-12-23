import { z } from 'zod';

// Zod 4's URL parser trims whitespace; preserve the original Zod 3 output.
const url = z.url();

export const UpdateTenantSchema = z.object({
  name: z.string().min(2).max(100).optional(),
  logo: z
    .string()
    .refine((value) => url.safeParse(value).success, { error: 'Invalid url' })
    .optional(),
  subdomain: z.string().min(3).max(50).optional(),
});

export type UpdateTenantDto = z.infer<typeof UpdateTenantSchema>;
