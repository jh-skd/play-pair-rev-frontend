import './Skeleton.css'

type Variant = 'card' | 'row' | 'chat'

/** List and card placeholders for ordinary (non-AI) loading states. */
export function SkeletonRows({ rows = 3, label, variant = 'card' }: { rows?: number; label: string; variant?: Variant }) {
  return <div className={`skeleton-rows is-${variant}`} role="status" aria-live="polite" aria-label={label} aria-busy="true">
    {Array.from({ length: rows }, (_, index) => variant === 'row'
      ? <div className="skeleton-row" key={index}><span className="skeleton-line is-short" /><span className="skeleton-line" /><span className="skeleton-line is-mid" /></div>
      : variant === 'chat'
        ? <div className="skeleton-chat-row" key={index}><span className="skeleton-avatar" /><span className="skeleton-stack"><span className="skeleton-line is-mid" /><span className="skeleton-line is-short" /></span></div>
        : <div className="skeleton-card" key={index}><span className="skeleton-line is-short" /><span className="skeleton-line" /><span className="skeleton-line is-mid" /></div>)}
  </div>
}
