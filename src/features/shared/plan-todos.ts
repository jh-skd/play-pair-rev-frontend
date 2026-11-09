import type { PlanTodo } from '../../domain'

/** User approval remains separate from model-authored task status. */
export function todoStatus(todo: PlanTodo, confirmed: ReadonlySet<string>): PlanTodo['status'] {
  if (todo.kind === 'confirmation' && todo.status !== 'cancelled') return confirmed.has(todo.id) ? 'resolved' : 'pending'
  return todo.status
}

export function pendingTodos(todos: PlanTodo[], confirmed: ReadonlySet<string>) {
  return todos.filter((todo) => todoStatus(todo, confirmed) === 'pending')
}

export function todoKindLabel(kind: PlanTodo['kind']) {
  return { information: '补充信息', confirmation: '确认建议', conflict: '处理冲突' }[kind]
}
