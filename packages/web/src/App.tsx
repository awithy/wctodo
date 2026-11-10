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
import { useNow } from './useNow';

type View = 'open' | 'completed';

const DEFAULT_SETTINGS: ServerSettings = {
  notifyBeforeHours: 24,
  notifyEveryHours: 4,
  notificationsEnabled: false,
};

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

async function loadTodos(view: View) {
  const [todos, open] = await Promise.all([
    api.list(view),
    view === 'open' ? null : api.list('open'),
  ]);
  return { todos, openCount: (open ?? todos).length };
}

export function App() {
  const [view, setView] = useState<View>('open');
  const [todos, setTodos] = useState<Todo[]>([]);
  const [openCount, setOpenCount] = useState<number | null>(null);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [editing, setEditing] = useState<EditorTarget | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const now = useNow(30_000);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);
  const showError = useCallback((err: unknown) => setError(message(err)), []);

  useEffect(() => {
    let stale = false;
    loadTodos(view).then((result) => {
      if (stale) return;
      setTodos(result.todos);
      setOpenCount(result.openCount);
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
  const mutate = (action: () => Promise<unknown>) =>
    action()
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

  const openEditor = (target: EditorTarget) => {
    setError(null);
    setEditing(target);
  };

  // Open todos are split into the "do next" list and repeating todos that aren't due soon.
  const { current, later } =
    view === 'open'
      ? splitRepeatingLater(todos, now, settings.notifyBeforeHours)
      : { current: todos, later: [] };

  // The list is shown overdue-first, so work out the move in `todos`, which is in position order.
  const handleReorder = (id: number, overId: number) => {
    const from = todos.findIndex((t) => t.id === id);
    const to = todos.findIndex((t) => t.id === overId);
    if (from < 0 || to < 0 || from === to) return;
    const next = [...todos];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved!);
    setTodos(next);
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
    void mutate(() => (todo.completedAt ? api.reopen(todo.id) : api.complete(todo.id)));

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
            Open{openCount !== null && <span className="count">{openCount}</span>}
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

      {view === 'open' && (
        <QuickAdd
          onAdd={(title) => mutate(() => api.create({ title }))}
          onMore={(title) => openEditor({ mode: 'create', title })}
        />
      )}

      <TodoList
        todos={current}
        sortable={view === 'open'}
        now={now}
        settings={settings}
        onToggle={handleToggle}
        onOpen={(todo) => openEditor({ mode: 'edit', todo })}
        onReorder={handleReorder}
        emptyText={view === 'open' ? 'Nothing to do. Nice.' : 'No completed todos yet.'}
      />

      {later.length > 0 && (
        <section className="later">
          <h2>Repeating, not due soon</h2>
          <TodoList
            todos={later}
            sortable={false}
            now={now}
            settings={settings}
            onToggle={handleToggle}
            onOpen={(todo) => openEditor({ mode: 'edit', todo })}
            onReorder={handleReorder}
            emptyText=""
          />
        </section>
      )}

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
