import { z } from 'zod';

import { travelStylesFieldSchema } from '@/features/auth/passport-utils';
import { SUPPORTED_CURRENCIES } from '@/types/database';

export const profileFormSchema = z.object({
  full_name: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters')
    .max(80, 'Full name must be 80 characters or fewer'),
  username: z
    .string()
    .trim()
    .refine(
      (value) => value === '' || /^[a-zA-Z0-9_]{3,30}$/.test(value),
      'Username must be 3–30 characters using only letters, numbers, and underscores'
    ),
  home_base: z
    .string()
    .trim()
    .refine(
      (value) => value === '' || (value.length >= 2 && value.length <= 80),
      'Home base must be 2–80 characters'
    ),
  travel_styles: travelStylesFieldSchema,
  preferred_currency: z.enum(SUPPORTED_CURRENCIES),
});

export type ProfileFormValues = z.infer<typeof profileFormSchema>;
