import { Check, CircleHelp, TriangleAlert } from 'lucide-react'
import type { PlanTodo } from '../../domain'
import { translate as t } from '../../i18n'
import { pendingTodos, todoKindLabel, todoStatus } from '../shared/plan-todos'
import './PlanTodos.css'

export function PlanTodos({ todos, confirmed, readOnly, busy, preview = false, onConfirm, onDiscuss }: {
  todos: PlanTodo[]
  confirmed: Set<string>
  readOnly: boolean
  busy: boolean
  preview?: boolean
  onConfirm: (ids: string[]) => void
  onDiscuss?: (todo: PlanTodo) => void
}) {
  const pending = pendingTodos(todos, confirmed)
  const blocking = pending.filter((todo) => todo.blocks_publish)
  const optional = pending.filter((todo) => !todo.blocks_publish)
  const completed = todos.filter((todo) => todoStatus(todo, confirmed) !== 'pending')

  function row(todo: PlanTodo) {
    const status = todoStatus(todo, confirmed)
    const content = <span className="todo-copy"><strong>{todo.title}</strong>{todo.description && <span>{todo.description}</span>}</span>
    if (todo.kind === 'confirmation' && status !== 'cancelled') {
      return <label className={'todo-row todo-confirmation' + (status === 'resolved' ? ' checked' : '')} key={todo.id}>
        <input type="checkbox" checked={status === 'resolved'} disabled={readOnly || busy} onChange={() => {
          const next = new Set(confirmed)
          if (next.has(todo.id)) next.delete(todo.id)
          else next.add(todo.id)
          onConfirm([...next])
        }} />
        <span className="custom-check" aria-hidden="true"><Check size={13} /></span>{content}
      </label>
    }
    return <div className="todo-row" key={todo.id}>
      {content}
      {status === 'pending' && <span className="todo-kind">{t(todoKindLabel(todo.kind))}</span>}
      {status === 'cancelled' && <span className="todo-kind">{t('已取消')}</span>}
      {!readOnly && status === 'pending' && onDiscuss && <button type="button" className="quiet-link" disabled={busy} aria-label={t(todoKindLabel(todo.kind)) + '：' + todo.title} onClick={() => onDiscuss(todo)}>{t('继续讨论')}</button>}
    </div>
  }

  return <div className="plan-todos">
    {preview && todos.length > 0 && <p className="muted-copy">{t('确认状态按此版本记录显示。')}</p>}
    {blocking.length > 0 && <section className="plan-section todo-blocking" aria-label={t('发布前需处理')}>
      <div className="plan-section-title"><span className="section-symbol amber"><TriangleAlert size={16} aria-hidden="true" /></span><div><h3>{t('发布前需处理')}</h3><p>{t(readOnly ? '此版本仍记录了以下待办。' : '补充信息、确认建议或解决冲突后，再发布。')}</p></div></div>
      <div className="todo-list">{blocking.map(row)}</div>
    </section>}
    {optional.length > 0 && <section className="plan-section todo-optional" aria-label={t('出发前提醒')}>
      <div className="plan-section-title"><span className="section-symbol green"><CircleHelp size={16} aria-hidden="true" /></span><div><h3>{t('出发前提醒')}</h3><p>{t('这些事项不影响发布，可以稍后完善。')}</p></div></div>
      <div className="todo-list">{optional.map(row)}</div>
    </section>}
    {completed.length > 0 && <details className="todo-completed" open={preview || readOnly}>
      <summary>{t('已处理事项')} · {completed.length}</summary>
      <div className="todo-list">{completed.map(row)}</div>
    </details>}
  </div>
}
