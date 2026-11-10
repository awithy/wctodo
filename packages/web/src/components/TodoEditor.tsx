import {
  PRIORITIES,
  type CreateTodoInput,
  type Priority,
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
  onClose: () => void;
}

const hoursToInput = (h: number | null | undefined) => (h == null ? '' : String(h));
const inputToHours = (s: string) => (s.trim() === '' ? null : Number(s));

export function TodoEditor({
  target,
  settings,
  error,
  onSave,
  onDelete,
  onToggle,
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

        <fieldset disabled={!due}>
          <legend>Notifications{!due && ' (set a due date first)'}</legend>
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
                {todo.completedAt ? 'Reopen' : 'Complete'}
              </button>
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
