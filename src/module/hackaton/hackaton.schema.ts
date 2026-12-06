import { z } from 'zod';

// ISO 8601 with an offset ("2026-12-10T09:00:00Z"). Strings only: z.coerce.date() would turn
// `null` into 1970-01-01 instead of rejecting it.
const dateTime = z.iso.datetime({ offset: true }).pipe(z.coerce.date());

// Compared against the clock on every parse, so it must stay in application code: a
// "date > now()" CHECK in Postgres would only be tested on writes and would go stale.
const futureDateTime = (field: 'startDate' | 'endDate') =>
  dateTime.refine((date) => date.getTime() > Date.now(), {
    message: `${field} must be a future date`,
  });

const name = z.string().trim().min(1).max(200);
const description = z.string().trim().max(5000);

export const hackatonIdSchema = z.uuid();

export const createHackatonSchema = z
  .object({
    name,
    description: description.optional(),
    startDate: futureDateTime('startDate'),
    endDate: futureDateTime('endDate'),
    isActive: z.boolean().default(true),
  })
  .refine((hackaton) => hackaton.endDate > hackaton.startDate, {
    message: 'endDate must be after startDate',
    path: ['endDate'],
  });

// Every field optional; `description: null` clears it. Unknown keys such as authorId are dropped.
// Dates are only checked when sent, so an ongoing hackaton can still be renamed or deactivated.
export const updateHackatonSchema = z
  .object({
    name: name.optional(),
    description: description.nullable().optional(),
    startDate: futureDateTime('startDate').optional(),
    endDate: futureDateTime('endDate').optional(),
    isActive: z.boolean().optional(),
  })
  .refine((changes) => Object.values(changes).some((value) => value !== undefined), {
    message: 'Send at least one field to update',
  })
  .refine(
    ({ startDate, endDate }) => !startDate || !endDate || endDate > startDate,
    { message: 'endDate must be after startDate', path: ['endDate'] },
  );

export type CreateHackatonDto = z.output<typeof createHackatonSchema>;
export type UpdateHackatonDto = z.output<typeof updateHackatonSchema>;
