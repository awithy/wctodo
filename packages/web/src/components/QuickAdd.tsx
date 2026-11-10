import { useState, type FormEvent } from 'react';

interface Props {
  /** Resolves to whether the todo was added. */
  onAdd: (title: string) => Promise<boolean>;
  onMore: (title: string) => void;
}

export function QuickAdd({ onAdd, onMore }: Props) {
  const [title, setTitle] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    if (await onAdd(title.trim())) setTitle('');
  };

  return (
    <form className="quick-add" onSubmit={submit}>
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Add a todo…"
        aria-label="New todo title"
        maxLength={200}
        autoFocus
      />
      <button type="submit" className="primary" disabled={!title.trim()}>
        Add
      </button>
      <button
        type="button"
        onClick={() => {
          onMore(title.trim());
          setTitle('');
        }}
        title="Add with details"
      >
        More…
      </button>
    </form>
  );
}
