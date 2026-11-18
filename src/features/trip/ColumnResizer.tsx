import { useRef, type KeyboardEvent, type PointerEvent } from 'react'

const STEP = 24

export function ColumnResizer({
  value,
  min,
  max,
  defaultValue,
  onChange,
  label,
  axis,
  className = '',
}: {
  value: number
  min: number
  max: number
  defaultValue: number
  onChange: (width: number) => void
  label: string
  /** Which side of the handle the resized column sits on. */
  axis: 'left' | 'right'
  className?: string
}) {
  const drag = useRef<{ x: number; value: number } | null>(null)

  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    event.preventDefault()
    drag.current = { x: event.clientX, value }
    event.currentTarget.setPointerCapture(event.pointerId)
    document.body.classList.add('is-resizing-columns')
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return
    const delta = event.clientX - drag.current.x
    onChange(axis === 'left' ? drag.current.value + delta : drag.current.value - delta)
  }

  function stop(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return
    drag.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    document.body.classList.remove('is-resizing-columns')
  }

  function key(event: KeyboardEvent<HTMLDivElement>) {
    const grow = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    const next = grow ? value + grow * (axis === 'left' ? STEP : -STEP)
      : event.key === 'Home' ? min
        : event.key === 'End' ? max
          : null
    if (next === null) return
    event.preventDefault()
    onChange(next)
  }

  return (
    <div
      className={`column-resizer ${axis} ${className}`.trim()}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      tabIndex={0}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      onKeyDown={key}
      onDoubleClick={() => onChange(defaultValue)}
    />
  )
}
