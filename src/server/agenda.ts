import { z } from "zod";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const timeSchema = z.string().regex(/^\d{2}:\d{2}$/).optional();

export const personalAgendaRecordSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
  kind: z.enum(["birthday", "work", "appointment", "event", "tasks"]),
  title: z.string().trim().min(1).max(160),
  startDate: dateSchema,
  time: z.string().max(10),
  endTime: timeSchema,
  breakRule: z.string().max(120).optional(),
  company: z.string().max(140).optional(),
  description: z.string().max(500),
  recurrence: z.enum(["none", "daily", "12x36", "weekly", "monthly", "yearly", "custom"]),
  customDates: z.array(dateSchema).max(120).optional(),
  favorite: z.boolean(),
  reminder: z.boolean(),
  reminderMinutesBefore: z.number().int().min(0).max(43200).optional(),
  completed: z.boolean().optional(),
  completedAt: z.string().max(40).optional(),
  linkedNoteId: z.string().max(160).optional(),
  linkedContactId: z.string().max(160).optional(),
  color: z.string().max(40).optional(),
  items: z.array(z.object({
    key: z.string().max(160),
    description: z.string().max(300),
    done: z.boolean().optional(),
  }).passthrough()).max(300),
}).strict();

export type PersonalAgendaInput = z.infer<typeof personalAgendaRecordSchema>;

export function parsePersonalAgendaInput(value: unknown) {
  const parsed = personalAgendaRecordSchema.safeParse(value);
  if (!parsed.success) return { success: false as const, error: parsed.error.flatten() };
  const record = parsed.data;
  const customDates = record.customDates
    ? [...new Set(record.customDates)].sort().slice(0, 120)
    : undefined;
  return {
    success: true as const,
    data: {
      ...record,
      ...(customDates ? { customDates } : {}),
    },
  };
}

export function samePersonalAgendaRecord(
  existing: Record<string, unknown>,
  incoming: PersonalAgendaInput,
): boolean {
  const keys = Object.keys(incoming) as Array<keyof PersonalAgendaInput>;
  return keys.every((key) => JSON.stringify(existing[key]) === JSON.stringify(incoming[key]));
}

export function isValidAgendaRange(from: string | null, to: string | null): boolean {
  if (from && !dateSchema.safeParse(from).success) return false;
  if (to && !dateSchema.safeParse(to).success) return false;
  return !(from && to && from > to);
}
