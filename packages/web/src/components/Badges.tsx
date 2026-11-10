import { formatRelative, getDueState, type Priority, type Todo } from '@wctodo/shared';
import { formatDue } from '../format';

export function PriorityBadge({ priority }: { priority: Priority }) {
  return <span className={`badge priority-${priority}`}>{priority}</span>;
}

export function DueBadge({
  todo,
  now,
  defaultBeforeHours,
}: {
  todo: Todo;
  now: Date;
  defaultBeforeHours: number;
}) {
  if (!todo.dueAt) return null;
  const state = getDueState(todo, now, defaultBeforeHours);
  return (
    <span className={`badge due due-${state}`} title={formatDue(todo.dueAt)}>
      {state === 'overdue' ? 'overdue ' : 'due '}
      {formatRelative(todo.dueAt, now)}
    </span>
  );
}
