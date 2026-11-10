import type {
  CreateTodoInput,
  ServerSettings,
  Todo,
  TodoStatus,
  UpdateTodoInput,
} from '@wctodo/shared';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new ApiError(res.status, err?.message ?? `${res.status} ${res.statusText}`);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const api = {
  settings: () => request<ServerSettings>('GET', '/settings'),
  list: (status: TodoStatus) => request<Todo[]>('GET', `/todos?status=${status}`),
  create: (input: CreateTodoInput) => request<Todo>('POST', '/todos', input),
  update: (id: number, input: UpdateTodoInput) => request<Todo>('PATCH', `/todos/${id}`, input),
  remove: (id: number) => request<void>('DELETE', `/todos/${id}`),
  complete: (id: number) => request<Todo>('POST', `/todos/${id}/complete`),
  reopen: (id: number) => request<Todo>('POST', `/todos/${id}/reopen`),
  skip: (id: number) => request<Todo>('POST', `/todos/${id}/skip`),
  move: (id: number, position: number) => request<Todo>('POST', `/todos/${id}/move`, { position }),
};
