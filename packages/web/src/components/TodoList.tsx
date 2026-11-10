import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import type { ServerSettings, Todo } from '@wctodo/shared';
import { TodoItem } from './TodoItem';

interface Props {
  todos: Todo[];
  sortable: boolean;
  now: Date;
  settings: ServerSettings;
  onToggle: (todo: Todo) => void;
  onOpen: (todo: Todo) => void;
  onReorder: (id: number, newIndex: number) => void;
  emptyText: string;
}

export function TodoList({ todos, onReorder, emptyText, ...itemProps }: Props) {
  const sensors = useSensors(
    // A small distance lets clicks through to the item without starting a drag.
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  if (todos.length === 0) return <p className="empty">{emptyText}</p>;

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    onReorder(
      Number(active.id),
      todos.findIndex((t) => t.id === over.id),
    );
  };

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={todos.map((t) => t.id)} strategy={verticalListSortingStrategy}>
        <ul className="todo-list">
          {todos.map((todo) => (
            <TodoItem key={todo.id} todo={todo} {...itemProps} />
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  );
}
