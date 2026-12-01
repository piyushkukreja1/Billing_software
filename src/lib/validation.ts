import { z } from 'zod';

export const itemInputSchema = z.object({
  name: z
    .string()
    .transform((s) => s.trim())
    .refine((s) => s.length > 0, 'Item name is required.')
    .refine((s) => s.length <= 300, 'Item name must be 300 characters or fewer.'),
  sale_price: z
    .number({ invalid_type_error: 'Sale price must be a valid number.' })
    .finite('Sale price must be finite.')
    .min(0, 'Sale price cannot be negative.')
    .max(999_999_999.99, 'Sale price is too large.'),
  purchase_price: z
    .number({ invalid_type_error: 'Purchase price must be a valid number.' })
    .finite('Purchase price must be finite.')
    .min(0, 'Purchase price cannot be negative.')
    .max(999_999_999.99, 'Purchase price is too large.')
    .nullable()
    .optional()
    .transform((v) => (v === undefined ? null : v)),
});

export const importAddSchema = z.object({
  mode: z.literal('add'),
  rows: z.array(itemInputSchema).min(1, 'At least one valid row is required.').max(2000),
});

export const importReplaceSchema = z.object({
  mode: z.literal('replace'),
  confirmText: z.literal('REPLACE', {
    errorMap: () => ({ message: 'Type REPLACE in capital letters to confirm replacement.' }),
  }),
  rows: z.array(itemInputSchema).min(1, 'Replacement inventory cannot be empty.').max(50000),
});

export const checkDuplicatesSchema = z.object({
  names: z.array(z.string().min(1).max(300)).min(1).max(2000),
});

export const estimateLineItemSchema = z.object({
  inventory_item_id: z.string().uuid().nullable().optional().default(null),
  item_name: z
    .string()
    .transform((s) => s.trim())
    .refine((s) => s.length > 0, 'Item name is required.')
    .refine((s) => s.length <= 300, 'Item name is too long.'),
  quantity: z
    .number({ invalid_type_error: 'Quantity must be a number.' })
    .finite()
    .positive('Quantity must be greater than zero.')
    .max(999_999_999, 'Quantity is too large.'),
  unit: z
    .string()
    .transform((s) => s.trim())
    .refine((s) => s.length > 0 && s.length <= 20, 'Unit must be between 1 and 20 characters.'),
  rate: z
    .number({ invalid_type_error: 'Rate must be a number.' })
    .finite()
    .min(0, 'Rate cannot be negative.')
    .max(999_999_999.99, 'Rate is too large.'),
  amount: z
    .number({ invalid_type_error: 'Amount must be a number.' })
    .finite()
    .min(0, 'Amount cannot be negative.')
    .max(999_999_999_999.99, 'Amount is too large.'),
  is_amount_overridden: z.boolean().default(false),
  is_custom_item: z.boolean().default(false),
  display_order: z.number().int().min(0).default(0),
});

export const saveEstimateSchema = z
  .object({
    id: z.string().uuid().nullable().optional(),
    party_name: z.string().max(200, 'Party name is too long.').transform((s) => s.trim()),
    estimate_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Estimate date must be in YYYY-MM-DD format.'),
    estimate_time: z
      .string()
      .transform((s) => s.trim())
      .refine((s) => s.length > 0 && s.length <= 20, 'Estimate time is required.'),
    status: z.enum(['draft', 'saved']).default('saved'),
    items: z.array(estimateLineItemSchema).max(500, 'Maximum 500 items per estimate.'),
  })
  .superRefine((data, ctx) => {
    if (data.status === 'saved') {
      if (data.party_name.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['party_name'],
          message: 'Party name is required to save an estimate.',
        });
      }
      if (data.items.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['items'],
          message: 'Add at least one item before saving.',
        });
      }
    }
  });

export const settingsUpdateSchema = z.object({
  business_name: z.string().trim().min(1).max(120).optional(),
  show_business_name_on_estimate: z.boolean().optional(),
  default_estimate_heading: z.string().trim().min(1).max(60).optional(),
  default_unit: z.string().trim().min(1).max(20).optional(),
  date_format: z.enum(['DD-MM-YYYY']).optional(),
  time_format: z.enum(['12h']).optional(),
  timezone: z.string().trim().min(1).max(64).optional(),
  paper_size: z.literal('A5').optional(),
  paper_orientation: z.literal('portrait').optional(),
  show_estimate_number: z.boolean().optional(),
  show_day: z.boolean().optional(),
  show_time: z.boolean().optional(),
  compact_print_spacing: z.boolean().optional(),
  estimate_number_prefix: z
    .string()
    .trim()
    .min(1)
    .max(15)
    .regex(/^[A-Za-z0-9_-]+$/, 'Prefix may only contain letters, numbers, hyphens, and underscores.')
    .optional(),
  pdf_filename_pattern: z.string().trim().min(1).max(80).optional(),
  appearance_theme: z.enum(['light', 'dark', 'system']).optional(),
});

export const passwordChangeSchema = z.object({
  newPassword: z
    .string()
    .min(8, 'New password must be at least 8 characters long.')
    .max(128, 'Password is too long.'),
});
