import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { formatRelative, type ServerSettings, type Todo } from '@wctodo/shared';
import { DueBadge, PriorityBadge, RepeatBadge } from './Badges';

interface Props {
  todo: Todo;
  sortable: boolean;
  now: Date;
  settings: ServerSettings;
  onToggle: (todo: Todo) => void;
  onOpen: (todo: Todo) => void;
}

export function TodoItem({ todo, sortable, now, settings, onToggle, onOpen }: Props) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: todo.id, disabled: !sortable });
  const done = todo.completedAt !== null;
  const toggleLabel = done
    ? 'Mark as not done'
    : todo.repeat
      ? 'Mark occurrence done and reschedule'
      : 'Mark as done';

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`todo ${done ? 'done' : ''} ${isDragging ? 'dragging' : ''}`}
    >
      {sortable && (
        <>
          <button
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            className="handle"
            aria-label={`Reorder "${todo.title}"`}
            title="Drag to reorder"
          >
            ⋮⋮
          </button>
          <span className="position">{todo.position}</span>
        </>
      )}
      <input
        type="checkbox"
        checked={done}
        onChange={() => onToggle(todo)}
        aria-label={toggleLabel}
        title={toggleLabel}
      />
      <button className="todo-body" onClick={() => onOpen(todo)}>
        <span className="todo-title">{todo.title}</span>
        {todo.detail && <span className="todo-detail">{todo.detail}</span>}
      </button>
      <span className="todo-meta">
        <PriorityBadge priority={todo.priority} />
        {todo.repeat && <RepeatBadge repeat={todo.repeat} />}
        {done ? (
          <span className="badge due due-none">done {formatRelative(todo.completedAt!, now)}</span>
        ) : (
          <DueBadge todo={todo} now={now} defaultBeforeHours={settings.notifyBeforeHours} />
        )}
      </span>
    </li>
  );
}
