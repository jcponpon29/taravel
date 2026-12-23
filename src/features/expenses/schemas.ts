import { z } from 'zod';

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isValidIsoDateStr(value: string): boolean {
  const match = ISO_DATE_RE.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === day
  );
}

export const expenseCategorySchema = z.enum([
  'food',
  'stay',
  'transport',
  'flights',
  'activities',
  'shopping',
  'essentials',
  'other',
]);

export const budgetCategoryKeySchema = z.enum([
  'overall',
  'food',
  'stay',
  'transport',
  'flights',
  'activities',
  'shopping',
  'essentials',
  'other',
]);

export const expenseSplitTypeSchema = z.enum(['equal', 'exact', 'percentage', 'shares']);

export const paymentMethodSchema = z.enum(['cash', 'card', 'ewallet', 'bank']);

export const expenseSplitEntrySchema = z.object({
  participant_id: z.string().trim().min(1, 'Select a traveler.'),
  amount_cents: z
    .number()
    .int('Split amount must be in whole minor units.')
    .min(0, 'Split amount cannot be negative.')
    .max(100_000_000_000, 'Split amount is too large.'),
  percentage: z.number().min(0).max(100).nullable().optional(),
  shares: z.number().min(0).max(1000).nullable().optional(),
});

export const expenseFormSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Give this expense a title.')
      .max(140, 'Expense title must be 140 characters or fewer.'),
    category: expenseCategorySchema,
    amount_cents: z
      .number()
      .int()
      .min(1, 'Enter an amount greater than 0.')
      .max(100_000_000_000, 'Amount exceeds the maximum allowed limit.'),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, 'Select a 3-letter currency code.'),
    exchange_rate: z
      .number()
      .positive('Exchange rate must be greater than 0.')
      .max(1_000_000, 'Exchange rate is out of range.')
      .default(1),
    converted_amount_cents: z
      .number()
      .int()
      .min(1, 'Converted amount must be greater than 0.')
      .max(100_000_000_000, 'Converted amount exceeds the maximum allowed limit.'),
    expense_date: z
      .string()
      .trim()
      .refine(isValidIsoDateStr, 'Choose a valid expense date (YYYY-MM-DD).'),
    paid_by_participant_id: z.string().trim().min(1, 'Select who paid for this expense.'),
    split_type: expenseSplitTypeSchema,
    splits: z.array(expenseSplitEntrySchema).min(1, 'Assign this expense to at least one traveler.'),
    payment_method: paymentMethodSchema.default('cash'),
    itinerary_item_id: z.string().trim().nullable().optional(),
    notes: z.string().trim().max(1000, 'Notes must be 1,000 characters or fewer.').default(''),
  })
  .superRefine((values, ctx) => {
    const sumCents = values.splits.reduce((sum, entry) => sum + entry.amount_cents, 0);
    if (sumCents !== values.converted_amount_cents) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['splits'],
        message: 'Split amounts must add up exactly to the expense total.',
      });
    }
  });

export type ExpenseFormInput = z.input<typeof expenseFormSchema>;
export type ExpenseFormValues = z.infer<typeof expenseFormSchema>;

export const budgetLimitSchema = z.object({
  category: budgetCategoryKeySchema,
  limit_cents: z
    .number()
    .int()
    .min(0, 'Budget cap cannot be negative.')
    .max(100_000_000_000, 'Budget cap is too large.'),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, 'Select a 3-letter currency code.'),
  alert_threshold_pct: z.number().int().min(10).max(100).default(80),
});

export type BudgetLimitValues = z.infer<typeof budgetLimitSchema>;

export const participantFormSchema = z.object({
  display_name: z
    .string()
    .trim()
    .min(1, 'Enter a traveler name.')
    .max(60, 'Traveler name must be 60 characters or fewer.'),
  avatar_emoji: z.string().trim().min(1).max(16).default('🧳'),
  avatar_color: z
    .string()
    .trim()
    .regex(/^#[0-9A-Fa-f]{6}$/, 'Pick a valid avatar color.')
    .default('#0A7CFF'),
});

export type ParticipantFormValues = z.infer<typeof participantFormSchema>;

export const settlementFormSchema = z
  .object({
    from_participant_id: z.string().trim().min(1, 'Select who is paying.'),
    to_participant_id: z.string().trim().min(1, 'Select who is receiving.'),
    amount_cents: z
      .number()
      .int()
      .min(1, 'Settlement amount must be greater than 0.')
      .max(100_000_000_000, 'Settlement amount is too large.'),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, 'Select a 3-letter currency code.'),
    settlement_date: z
      .string()
      .trim()
      .refine(isValidIsoDateStr, 'Choose a valid settlement date (YYYY-MM-DD).'),
    payment_method: paymentMethodSchema.default('cash'),
    notes: z.string().trim().max(500, 'Notes must be 500 characters or fewer.').default(''),
  })
  .superRefine((values, ctx) => {
    if (values.from_participant_id === values.to_participant_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['to_participant_id'],
        message: 'Payer and receiver must be different travelers.',
      });
    }
  });

export type SettlementFormInput = z.input<typeof settlementFormSchema>;
export type SettlementFormValues = z.infer<typeof settlementFormSchema>;
