import {
  splitRepeatingLater,
  type CreateTodoInput,
  type ServerSettings,
  type Todo,
} from '@wctodo/shared';
import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { QuickAdd } from './components/QuickAdd';
import { TodoEditor, type EditorTarget } from './components/TodoEditor';
import { TodoList } from './components/TodoList';
import { formatDue } from './format';
import { useNow } from './useNow';

type View = 'open' | 'repeating' | 'completed';

const DEFAULT_SETTINGS: ServerSettings = {
  notifyBeforeHours: 24,
  notifyEveryHours: 4,
  notificationsEnabled: false,
};

const EMPTY_TEXT: Record<View, string> = {
  open: 'Nothing to do. Nice.',
  repeating: 'No repeating todos coming up later. Ones that are due soon are under Open.',
  completed: 'No completed todos yet.',
};

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

// Open todos are always loaded, for the tab counts.
async function loadTodos(view: View) {
  const [open, completed] = await Promise.all([
    api.list('open'),
    view === 'completed' ? api.list('completed') : [],
  ]);
  return { open, completed };
}

export function App() {
  const [view, setView] = useState<View>('open');
  const [open, setOpen] = useState<Todo[] | null>(null);
  const [completed, setCompleted] = useState<Todo[]>([]);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [editing, setEditing] = useState<EditorTarget | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rescheduled, setRescheduled] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const now = useNow(30_000);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);
  const showError = useCallback((err: unknown) => setError(message(err)), []);

  useEffect(() => {
    let stale = false;
    loadTodos(view).then((result) => {
      if (stale) return;
      setOpen(result.open);
      setCompleted(result.completed);
    }, showError);
    return () => {
      stale = true;
    };
  }, [view, reloadKey, showError]);

  // Pick up changes made elsewhere (e.g. the CLI).
  useEffect(() => {
    window.addEventListener('focus', reload);
    const timer = setInterval(reload, 60_000);
    return () => {
      window.removeEventListener('focus', reload);
      clearInterval(timer);
    };
  }, [reload]);

  useEffect(() => {
    api.settings().then(setSettings, showError);
    // Notification click-through links use ?todo=<id>.
    const id = Number(new URLSearchParams(location.search).get('todo'));
    if (id) {
      history.replaceState(null, '', location.pathname);
      api.list('all').then((list) => {
        const todo = list.find((t) => t.id === id);
        if (todo) setEditing({ mode: 'edit', todo });
      }, showError);
    }
  }, [showError]);

  /** Run a change, then reload. Resolves to whether it succeeded. */
  const mutate = (action: () => Promise<unknown>) => {
    setRescheduled(null);
    return action()
      .then(
        () => {
          setError(null);
          return true;
        },
        (err: unknown) => {
          showError(err);
          return false;
        },
      )
      .finally(reload);
  };

  const openEditor = (target: EditorTarget) => {
    setError(null);
    setRescheduled(null);
    setEditing(target);
  };

  // The Open tab is the "do next" list; repeating todos that aren't due soon have their own tab.
  const { current, later } = splitRepeatingLater(open ?? [], now, settings.notifyBeforeHours);
  const shown = { open: current, repeating: later, completed }[view];

  // The Open tab is shown overdue-first and without the repeating todos, so work out the move in
  // `open`, which is in position order.
  const handleReorder = (id: number, overId: number) => {
    if (!open) return;
    const from = open.findIndex((t) => t.id === id);
    const to = open.findIndex((t) => t.id === overId);
    if (from < 0 || to < 0 || from === to) return;
    const next = [...open];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved!);
    setOpen(next);
    void mutate(() => api.move(id, to + 1));
  };

  const handleSave = async (input: CreateTodoInput) => {
    if (!editing) return;
    try {
      if (editing.mode === 'edit') await api.update(editing.todo.id, input);
      else await api.create(input);
      setEditing(null);
      setError(null);
      reload();
    } catch (err) {
      // Keep the editor open so nothing typed is lost.
      showError(err);
    }
  };

  const handleDelete = (todo: Todo) => {
    if (!confirm(`Delete "${todo.title}"? This cannot be undone.`)) return;
    setEditing(null);
    void mutate(() => api.remove(todo.id));
  };

  const handleToggle = (todo: Todo) =>
    void mutate(async () => {
      if (todo.completedAt) {
        await api.reopen(todo.id);
        return;
      }
      const next = await api.complete(todo.id);
      if (next.repeat && !next.completedAt && next.dueAt) {
        setRescheduled(`“${next.title}” is still active. Next due ${formatDue(next.dueAt)}.`);
      }
    });

  const handleSkip = (todo: Todo) => {
    setEditing(null);
    void mutate(() => api.skip(todo.id));
  };

  return (
    <div className="app">
      <header className="header">
        <h1>wctodo</h1>
        <nav className="tabs">
          <button className={view === 'open' ? 'active' : ''} onClick={() => setView('open')}>
            Open{open && <span className="count">{current.length}</span>}
          </button>
          <button
            className={view === 'repeating' ? 'active' : ''}
            onClick={() => setView('repeating')}
            title="Repeating todos that aren't due soon"
          >
            Repeating{open && <span className="count">{later.length}</span>}
          </button>
          <button
            className={view === 'completed' ? 'active' : ''}
            onClick={() => setView('completed')}
          >
            Completed
          </button>
        </nav>
      </header>

      {!settings.notificationsEnabled && (
        <p className="banner">Notifications are disabled on the server (NTFY_TOPIC is not set).</p>
      )}
      {error && !editing && (
        <p className="banner error" role="alert">
          {error}
          <button className="link" onClick={() => setError(null)}>
            dismiss
          </button>
        </p>
      )}

      {rescheduled && (
        <p className="banner success">
          <span role="status">{rescheduled}</span>
          <button className="link" onClick={() => setRescheduled(null)}>
            dismiss
          </button>
        </p>
      )}

      {view === 'open' && (
        <QuickAdd
          onAdd={(title) => mutate(() => api.create({ title }))}
          onMore={(title) => openEditor({ mode: 'create', title })}
        />
      )}

      <TodoList
        todos={shown}
        sortable={view === 'open'}
        now={now}
        settings={settings}
        onToggle={handleToggle}
        onOpen={(todo) => openEditor({ mode: 'edit', todo })}
        onReorder={handleReorder}
        emptyText={EMPTY_TEXT[view]}
      />

      {editing && (
        <TodoEditor
          target={editing}
          settings={settings}
          error={error}
          onSave={handleSave}
          onDelete={handleDelete}
          onToggle={(todo) => {
            setEditing(null);
            handleToggle(todo);
          }}
          onSkip={handleSkip}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
