import { z } from 'zod';
import { repeatSchema, type Repeat } from './repeat';

export const PRIORITIES = ['critical', 'high', 'medium', 'low'] as const;
export const prioritySchema = z.enum(PRIORITIES);
export type Priority = z.infer<typeof prioritySchema>;

export const TODO_STATUSES = ['open', 'completed', 'all'] as const;
export const todoStatusSchema = z.enum(TODO_STATUSES);
export type TodoStatus = z.infer<typeof todoStatusSchema>;

export interface Todo {
  id: number;
  title: string;
  detail: string | null;
  /** ISO 8601 UTC timestamp. */
  dueAt: string | null;
  priority: Priority;
  /** 1-based position in the "do next" order. Only meaningful among open todos. */
  position: number;
  /** Hours before the due date to start notifying. Null means use the server default. */
  notifyBeforeHours: number | null;
  /** Hours between repeat notifications. Null means use the server default, 0 disables. */
  notifyEveryHours: number | null;
  /** Repeating todos roll forward to their next due date when completed. Requires a due date. */
  repeat: Repeat | null;
  completedAt: string | null;
  lastNotifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ServerSettings {
  notifyBeforeHours: number;
  notifyEveryHours: number;
  notificationsEnabled: boolean;
}

const MAX_HOURS = 24 * 365;

const title = z.string().trim().min(1, 'Title is required').max(200);
const detail = z
  .string()
  .max(10_000)
  .transform((s) => (s.trim() === '' ? null : s))
  .nullable();
const dueAt = z.iso
  .datetime({ offset: true })
  .transform((s) => new Date(s).toISOString())
  .nullable();
const hours = z.number().min(0).max(MAX_HOURS).nullable();
const position = z.number().int().min(1);
const repeat = repeatSchema.nullable();

export const createTodoSchema = z.object({
  title,
  detail: detail.optional(),
  dueAt: dueAt.optional(),
  priority: prioritySchema.optional(),
  notifyBeforeHours: hours.optional(),
  notifyEveryHours: hours.optional(),
  /** Without a due date, the first one is picked from the schedule. */
  repeat: repeat.optional(),
  /** Insert at this position; defaults to the end of the list. */
  position: position.optional(),
});
export type CreateTodoInput = z.input<typeof createTodoSchema>;

export const updateTodoSchema = z
  .object({
    title,
    detail,
    dueAt,
    priority: prioritySchema,
    notifyBeforeHours: hours,
    notifyEveryHours: hours,
    repeat,
  })
  .partial()
  .strict();
export type UpdateTodoInput = z.input<typeof updateTodoSchema>;

export const moveTodoSchema = z.object({ position });
export type MoveTodoInput = z.input<typeof moveTodoSchema>;
