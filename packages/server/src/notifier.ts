import {
  describeRepeat,
  effectiveNotifyEveryHours,
  formatRelative,
  getDueState,
  type DueState,
  type Priority,
} from '@wctodo/shared';
import type { NotificationSender, NtfyMessage } from './ntfy';
import { isNotificationQuietHours } from './quiet-hours';
import type { TodoRecord, TodoRepo } from './repo';

const HOUR_MS = 60 * 60 * 1000;

export interface NotifyDefaults {
  notifyBeforeHours: number;
  notifyEveryHours: number;
}

/**
 * Decide whether a todo needs a notification right now. Returns the state to notify about, or null.
 *
 * A todo is notified when it first enters the "due soon" window, again whenever it becomes overdue,
 * and then every `notifyEveryHours` while it stays due soon or overdue.
 */
export function notificationDue(
  todo: TodoRecord,
  now: Date,
  defaults: NotifyDefaults,
): 'due-soon' | 'overdue' | null {
  const every = effectiveNotifyEveryHours(todo, defaults.notifyEveryHours);
  if (every <= 0) return null;
  const state = getDueState(todo, now, defaults.notifyBeforeHours);
  if (state !== 'due-soon' && state !== 'overdue') return null;
  if (!todo.lastNotifiedAt || todo.lastNotifiedState !== state) return state;
  return now.getTime() - Date.parse(todo.lastNotifiedAt) >= every * HOUR_MS ? state : null;
}

const NTFY_PRIORITY: Record<Priority, number> = { critical: 5, high: 4, medium: 3, low: 2 };

export function buildMessage(
  todo: TodoRecord,
  state: Exclude<DueState, 'none' | 'upcoming'>,
  now: Date,
  publicUrl?: string,
): NtfyMessage {
  const overdue = state === 'overdue';
  const due = new Date(todo.dueAt!);
  const when = due.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const lines = [`Due ${when} (${formatRelative(todo.dueAt!, now)})`, `Priority: ${todo.priority}`];
  if (todo.repeat) lines.push(`Repeats ${describeRepeat(todo.repeat)}`);
  if (todo.detail) {
    const detail = todo.detail.length > 500 ? `${todo.detail.slice(0, 500)}…` : todo.detail;
    lines.push('', detail);
  }
  return {
    title: `${overdue ? 'Overdue' : 'Due soon'}: ${todo.title}`,
    message: lines.join('\n'),
    priority: Math.min(5, NTFY_PRIORITY[todo.priority] + (overdue ? 1 : 0)),
    tags: [overdue ? 'rotating_light' : 'alarm_clock'],
    click: publicUrl ? `${publicUrl}/?todo=${todo.id}` : undefined,
  };
}

interface Logger {
  info(obj: object, msg?: string): void;
  error(obj: object, msg?: string): void;
}

export class Notifier {
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly repo: TodoRepo,
    private readonly send: NotificationSender,
    private readonly opts: NotifyDefaults & { publicUrl?: string; log: Logger },
  ) {}

  start(intervalSeconds: number): void {
    const tick = () => void this.runOnce();
    tick();
    this.timer = setInterval(tick, intervalSeconds * 1000);
    this.timer.unref();
  }

  stop(): void {
    clearInterval(this.timer);
  }

  /** Check every open todo once outside quiet hours. Returns the ids that were notified. */
  async runOnce(now?: Date): Promise<number[]> {
    const checkedAt = now ?? new Date();
    if (this.running || isNotificationQuietHours(checkedAt)) return [];
    this.running = true;
    const sent: number[] = [];
    try {
      for (const todo of this.repo.listWithDueDate()) {
        const state = notificationDue(todo, checkedAt, this.opts);
        if (!state) continue;
        // Earlier sends in this batch may have taken us into quiet hours.
        const sendAt = now ?? new Date();
        if (isNotificationQuietHours(sendAt)) break;
        try {
          await this.send(buildMessage(todo, state, checkedAt, this.opts.publicUrl));
          // Only record success, so a failed send is retried on the next tick.
          this.repo.markNotified(todo.id, state, sendAt);
          sent.push(todo.id);
          this.opts.log.info({ todoId: todo.id, state }, 'notification sent');
        } catch (err) {
          this.opts.log.error({ err, todoId: todo.id }, 'notification failed');
        }
      }
    } finally {
      this.running = false;
    }
    return sent;
  }
}
