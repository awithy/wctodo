import {
  PRIORITIES,
  REPEAT_UNITS,
  type CreateTodoInput,
  type Priority,
  type Repeat,
  type RepeatFrom,
  type RepeatUnit,
  type ServerSettings,
  type Todo,
} from '@wctodo/shared';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { formatDue, fromLocalInput, toLocalInput } from '../format';

export type EditorTarget = { mode: 'create'; title: string } | { mode: 'edit'; todo: Todo };

interface Props {
  target: EditorTarget;
  settings: ServerSettings;
  error: string | null;
  onSave: (input: CreateTodoInput) => Promise<void>;
  onDelete: (todo: Todo) => void;
  onToggle: (todo: Todo) => void;
  onSkip: (todo: Todo) => void;
  onClose: () => void;
}

const hoursToInput = (h: number | null | undefined) => (h == null ? '' : String(h));
const inputToHours = (s: string) => (s.trim() === '' ? null : Number(s));

// Monday first, as day numbers (0 = Sunday).
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0].map((day) => ({
  day,
  label: new Date(2026, 10, 15 + day).toLocaleDateString(undefined, { weekday: 'short' }),
}));

export function TodoEditor({
  target,
  settings,
  error,
  onSave,
  onDelete,
  onToggle,
  onSkip,
  onClose,
}: Props) {
  const todo = target.mode === 'edit' ? target.todo : null;
  const dialog = useRef<HTMLDialogElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState(todo?.title ?? (target.mode === 'create' ? target.title : ''));
  const [detail, setDetail] = useState(todo?.detail ?? '');
  const [due, setDue] = useState(toLocalInput(todo?.dueAt ?? null));
  const [priority, setPriority] = useState<Priority>(todo?.priority ?? 'medium');
  const [before, setBefore] = useState(hoursToInput(todo?.notifyBeforeHours));
  const [every, setEvery] = useState(hoursToInput(todo?.notifyEveryHours));
  const [repeatUnit, setRepeatUnit] = useState<RepeatUnit | ''>(todo?.repeat?.unit ?? '');
  const [repeatInterval, setRepeatInterval] = useState(String(todo?.repeat?.interval ?? 1));
  const [repeatFrom, setRepeatFrom] = useState<RepeatFrom>(todo?.repeat?.from ?? 'schedule');
  const [weekdays, setWeekdays] = useState<number[]>(todo?.repeat?.weekdays ?? []);
  const plural = Number(repeatInterval) === 1 ? '' : 's';
  const pickDays = repeatUnit === 'week' && repeatFrom === 'schedule';

  const toggleWeekday = (day: number) =>
    setWeekdays((days) => (days.includes(day) ? days.filter((d) => d !== day) : [...days, day]));

  const buildRepeat = (): Repeat | null =>
    repeatUnit
      ? {
          unit: repeatUnit,
          interval: Number(repeatInterval) || 1,
          weekdays: pickDays && weekdays.length ? weekdays : undefined,
          from: repeatFrom,
          // Keep the zone a rule was set up in; new rules use this browser's.
          tz: todo?.repeat?.tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
        }
      : null;

  useEffect(() => {
    dialog.current?.showModal();
    // showModal() focuses the first focusable element (the close button), so focus the title instead.
    titleInput.current?.focus();
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({
        title,
        detail,
        dueAt: fromLocalInput(due),
        priority,
        notifyBeforeHours: inputToHours(before),
        notifyEveryHours: inputToHours(every),
        repeat: buildRepeat(),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog ref={dialog} className="editor" onClose={onClose}>
      <form onSubmit={submit}>
        <header>
          <h2>{todo ? 'Edit todo' : 'New todo'}</h2>
          <button type="button" className="icon" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>

        <label>
          Title
          <input
            ref={titleInput}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            maxLength={200}
          />
        </label>

        <label>
          Detail
          <textarea value={detail} onChange={(e) => setDetail(e.target.value)} rows={5} />
        </label>

        <div className="row">
          <label>
            Due
            <span className="with-clear">
              <input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
              {due && (
                <button type="button" className="link" onClick={() => setDue('')}>
                  clear
                </button>
              )}
            </span>
          </label>
          <label>
            Priority
            <select value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
        </div>

        <fieldset>
          <legend>Repeat</legend>
          <div className="row">
            <label>
              Repeats
              <span className="with-clear">
                {repeatUnit && (
                  <input
                    type="number"
                    className="interval"
                    min={1}
                    max={999}
                    value={repeatInterval}
                    onChange={(e) => setRepeatInterval(e.target.value)}
                    aria-label="Repeat interval"
                    required
                  />
                )}
                <select
                  aria-label="Repeat unit"
                  value={repeatUnit}
                  onChange={(e) => setRepeatUnit(e.target.value as RepeatUnit | '')}
                >
                  <option value="">never</option>
                  {REPEAT_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {repeatUnit ? `${u}${plural}` : `every ${u}`}
                    </option>
                  ))}
                </select>
              </span>
            </label>
            {repeatUnit && (
              <label>
                Counting from
                <select
                  value={repeatFrom}
                  onChange={(e) => setRepeatFrom(e.target.value as RepeatFrom)}
                >
                  <option value="schedule">the due date</option>
                  <option value="completion">when completed</option>
                </select>
              </label>
            )}
          </div>
          {pickDays && (
            <div className="weekdays" role="group" aria-label="Repeat on">
              {WEEKDAYS.map(({ day, label }) => (
                <button
                  key={day}
                  type="button"
                  aria-pressed={weekdays.includes(day)}
                  onClick={() => toggleWeekday(day)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          {repeatUnit && (
            <p className="hint">
              {pickDays &&
                !weekdays.length &&
                'Pick days, or it repeats on the due date’s weekday. '}
              {!due && 'Without a due date, it starts at the next 09:00. '}
              Completing it moves it to its next due date.
            </p>
          )}
        </fieldset>

        <fieldset disabled={!due && !repeatUnit}>
          <legend>Notifications{!due && !repeatUnit && ' (set a due date first)'}</legend>
          <div className="row">
            <label>
              Start notifying (hours before due)
              <input
                type="number"
                min={0}
                step="any"
                value={before}
                onChange={(e) => setBefore(e.target.value)}
                placeholder={`default: ${settings.notifyBeforeHours}`}
              />
            </label>
            <label>
              Repeat every (hours, 0 = off)
              <input
                type="number"
                min={0}
                step="any"
                value={every}
                onChange={(e) => setEvery(e.target.value)}
                placeholder={`default: ${settings.notifyEveryHours}`}
              />
            </label>
          </div>
        </fieldset>

        {todo && (
          <p className="meta">
            Created {formatDue(todo.createdAt)}
            {todo.completedAt && <> · Completed {formatDue(todo.completedAt)}</>}
            {todo.lastNotifiedAt && <> · Last notified {formatDue(todo.lastNotifiedAt)}</>}
          </p>
        )}

        {error && (
          <p className="banner error" role="alert">
            {error}
          </p>
        )}

        <footer>
          {todo && (
            <>
              <button type="button" className="danger" onClick={() => onDelete(todo)}>
                Delete
              </button>
              <button type="button" onClick={() => onToggle(todo)}>
                {todo.completedAt ? 'Reopen' : todo.repeat ? 'Complete & reschedule' : 'Complete'}
              </button>
              {todo.repeat && !todo.completedAt && (
                <button
                  type="button"
                  onClick={() => onSkip(todo)}
                  title="Move on to the next due date"
                >
                  Skip
                </button>
              )}
            </>
          )}
          <span className="spacer" />
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={saving || !title.trim()}>
            {todo ? 'Save' : 'Add'}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
