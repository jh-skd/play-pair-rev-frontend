import { useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { translate as t } from '../../i18n'
import { WORKBENCH_DEFAULT, WORKBENCH_MAX, WORKBENCH_MIN } from './workbench-width'

const STEP = 24

/** Drag or use arrow keys to resize; the workbench grows when the handle moves left. */
export function WorkbenchResizer({ width, onResize }: { width: number; onResize: (width: number) => void }) {
  const drag = useRef<{ x: number; width: number } | null>(null)

  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    event.preventDefault()
    drag.current = { x: event.clientX, width }
    event.currentTarget.setPointerCapture(event.pointerId)
    document.body.classList.add('is-resizing-workbench')
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return
    onResize(drag.current.width + drag.current.x - event.clientX)
  }

  function stop(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return
    drag.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    document.body.classList.remove('is-resizing-workbench')
  }

  function key(event: KeyboardEvent<HTMLDivElement>) {
    const next = event.key === 'ArrowLeft' ? width + STEP
      : event.key === 'ArrowRight' ? width - STEP
        : event.key === 'Home' ? WORKBENCH_MIN
          : event.key === 'End' ? WORKBENCH_MAX
            : null
    if (next === null) return
    event.preventDefault()
    onResize(next)
  }

  return (
    <div
      className="workbench-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label={t('调整工作台宽度')}
      aria-valuemin={WORKBENCH_MIN}
      aria-valuemax={WORKBENCH_MAX}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      onKeyDown={key}
      onDoubleClick={() => onResize(WORKBENCH_DEFAULT)}
    />
  )
}
