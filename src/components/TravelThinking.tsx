import type { ReactNode } from 'react'
import './TravelThinking.css'

/**
 * A lightweight travel scene that sits where the request was made. The copy
 * changes with the real request phase; animations stop with reduced motion.
 */
export function TravelThinking({ message, compact = false }: { message: ReactNode; compact?: boolean }) {
  return <div className={`travel-thinking${compact ? ' is-compact' : ''}`} role="status" aria-live="polite">
    <span className="travel-thinking-scene" aria-hidden="true">
      <svg viewBox="0 0 52 40" focusable="false">
        <path className="travel-map-sheet" d="M5 13 18 8l14 5 14-5v19l-14 5-14-5-13 5z" />
        <path className="travel-route" d="M10 27c7-9 11-2 17-6s8-8 13-5" />
        <circle className="travel-pin" cx="40" cy="16" r="2.4" />
        <g className="travel-compass">
          <circle cx="40" cy="29" r="6.5" />
          <path className="travel-needle" d="M40 23.5v11M37 29l3-5.5 3 5.5" />
        </g>
      </svg>
    </span>
    <span className="travel-thinking-text">{message}</span>
  </div>
}
