import {
  createTodoSchema,
  updateTodoSchema,
  type CreateTodoInput,
  type DueState,
  type Priority,
  type Todo,
  type TodoStatus,
  type UpdateTodoInput,
} from '@wctodo/shared';
import type { DB } from './db';
import { conflict, notFound } from './errors';

interface TodoRow {
  id: number;
  title: string;
  detail: string | null;
  due_at: string | null;
  priority: Priority;
  position: number;
  notify_before_hours: number | null;
  notify_every_hours: number | null;
  completed_at: string | null;
  last_notified_at: string | null;
  last_notified_state: DueState | null;
  created_at: string;
  updated_at: string;
}

/** Server-internal view of a todo, including notification bookkeeping. */
export interface TodoRecord extends Todo {
  lastNotifiedState: DueState | null;
}

const toRecord = (r: TodoRow): TodoRecord => ({
  id: r.id,
  title: r.title,
  detail: r.detail,
  dueAt: r.due_at,
  priority: r.priority,
  position: r.position,
  notifyBeforeHours: r.notify_before_hours,
  notifyEveryHours: r.notify_every_hours,
  completedAt: r.completed_at,
  lastNotifiedAt: r.last_notified_at,
  lastNotifiedState: r.last_notified_state,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const toTodo = ({ lastNotifiedState: _, ...todo }: TodoRecord): Todo => todo;

const ORDER_OPEN = 'position ASC, id ASC';
const ORDER_COMPLETED = 'completed_at DESC, id DESC';

export class TodoRepo {
  constructor(
    private readonly db: DB,
    private readonly now: () => Date = () => new Date(),
  ) {}

  list(status: TodoStatus = 'open'): TodoRecord[] {
    const open = () =>
      this.db
        .prepare<[], TodoRow>(
          `SELECT * FROM todos WHERE completed_at IS NULL ORDER BY ${ORDER_OPEN}`,
        )
        .all();
    const completed = () =>
      this.db
        .prepare<[], TodoRow>(
          `SELECT * FROM todos WHERE completed_at IS NOT NULL ORDER BY ${ORDER_COMPLETED}`,
        )
        .all();
    const rows =
      status === 'open'
        ? open()
        : status === 'completed'
          ? completed()
          : [...open(), ...completed()];
    return rows.map(toRecord);
  }

  find(id: number): TodoRecord | undefined {
    const row = this.db.prepare<[number], TodoRow>('SELECT * FROM todos WHERE id = ?').get(id);
    return row && toRecord(row);
  }

  get(id: number): TodoRecord {
    const todo = this.find(id);
    if (!todo) throw notFound();
    return todo;
  }

  create(input: CreateTodoInput): TodoRecord {
    const data = createTodoSchema.parse(input);
    const ts = this.now().toISOString();
    return this.db.transaction(() => {
      const { lastInsertRowid } = this.db
        .prepare(
          `INSERT INTO todos (title, detail, due_at, priority, position,
             notify_before_hours, notify_every_hours, created_at, updated_at)
           VALUES (@title, @detail, @dueAt, @priority, @position,
             @notifyBeforeHours, @notifyEveryHours, @ts, @ts)`,
        )
        .run({
          title: data.title,
          detail: data.detail ?? null,
          dueAt: data.dueAt ?? null,
          priority: data.priority ?? 'medium',
          position: this.nextPosition(),
          notifyBeforeHours: data.notifyBeforeHours ?? null,
          notifyEveryHours: data.notifyEveryHours ?? null,
          ts,
        });
      const id = Number(lastInsertRowid);
      if (data.position !== undefined) this.placeAt(id, data.position);
      return this.get(id);
    })();
  }

  update(id: number, input: UpdateTodoInput): TodoRecord {
    const data = updateTodoSchema.parse(input);
    return this.db.transaction(() => {
      const existing = this.get(id);
      const columns: Record<string, unknown> = {};
      if (data.title !== undefined) columns.title = data.title;
      if (data.detail !== undefined) columns.detail = data.detail;
      if (data.priority !== undefined) columns.priority = data.priority;
      if (data.notifyBeforeHours !== undefined)
        columns.notify_before_hours = data.notifyBeforeHours;
      if (data.notifyEveryHours !== undefined) columns.notify_every_hours = data.notifyEveryHours;
      if (data.dueAt !== undefined) {
        columns.due_at = data.dueAt;
        // A new due date starts a fresh notification cycle.
        if (data.dueAt !== existing.dueAt) {
          columns.last_notified_at = null;
          columns.last_notified_state = null;
        }
      }
      if (Object.keys(columns).length === 0) return existing;
      columns.updated_at = this.now().toISOString();
      const assignments = Object.keys(columns)
        .map((c) => `${c} = @${c}`)
        .join(', ');
      this.db.prepare(`UPDATE todos SET ${assignments} WHERE id = @id`).run({ ...columns, id });
      return this.get(id);
    })();
  }

  delete(id: number): void {
    this.db.transaction(() => {
      const { changes } = this.db.prepare('DELETE FROM todos WHERE id = ?').run(id);
      if (changes === 0) throw notFound();
      this.compact();
    })();
  }

  complete(id: number): TodoRecord {
    return this.db.transaction(() => {
      const todo = this.get(id);
      if (todo.completedAt) return todo;
      const ts = this.now().toISOString();
      this.db
        .prepare('UPDATE todos SET completed_at = ?, updated_at = ? WHERE id = ?')
        .run(ts, ts, id);
      this.compact();
      return this.get(id);
    })();
  }

  /** Reopen a completed todo. It goes to the end of the open list. */
  reopen(id: number): TodoRecord {
    return this.db.transaction(() => {
      const todo = this.get(id);
      if (!todo.completedAt) return todo;
      this.db
        .prepare(
          `UPDATE todos SET completed_at = NULL, position = ?, last_notified_at = NULL,
             last_notified_state = NULL, updated_at = ? WHERE id = ?`,
        )
        .run(this.nextPosition(), this.now().toISOString(), id);
      return this.get(id);
    })();
  }

  /** Move an open todo to a 1-based position in the open list (clamped to the list bounds). */
  move(id: number, position: number): TodoRecord {
    return this.db.transaction(() => {
      const todo = this.get(id);
      if (todo.completedAt) throw conflict('Completed todos cannot be reordered');
      this.placeAt(id, position);
      return this.get(id);
    })();
  }

  markNotified(id: number, state: DueState, at: Date): void {
    this.db
      .prepare('UPDATE todos SET last_notified_at = ?, last_notified_state = ? WHERE id = ?')
      .run(at.toISOString(), state, id);
  }

  /** Open todos with a due date: the candidates for notifications. */
  listWithDueDate(): TodoRecord[] {
    return this.db
      .prepare<[], TodoRow>(
        `SELECT * FROM todos WHERE completed_at IS NULL AND due_at IS NOT NULL ORDER BY ${ORDER_OPEN}`,
      )
      .all()
      .map(toRecord);
  }

  private nextPosition(): number {
    const row = this.db
      .prepare<[], { max: number | null }>(
        'SELECT MAX(position) AS max FROM todos WHERE completed_at IS NULL',
      )
      .get();
    return (row?.max ?? 0) + 1;
  }

  private openIds(): number[] {
    return this.db
      .prepare<[], { id: number }>(
        `SELECT id FROM todos WHERE completed_at IS NULL ORDER BY ${ORDER_OPEN}`,
      )
      .all()
      .map((r) => r.id);
  }

  private placeAt(id: number, position: number): void {
    const ids = this.openIds().filter((x) => x !== id);
    const index = Math.min(Math.max(position, 1), ids.length + 1) - 1;
    ids.splice(index, 0, id);
    this.writePositions(ids);
  }

  /** Renumber open todos 1..n, preserving their current order. */
  private compact(): void {
    this.writePositions(this.openIds());
  }

  private writePositions(ids: number[]): void {
    const stmt = this.db.prepare('UPDATE todos SET position = ? WHERE id = ? AND position != ?');
    ids.forEach((id, i) => stmt.run(i + 1, id, i + 1));
  }
}
