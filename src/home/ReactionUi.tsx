import { useEffect, useRef, useState } from 'react'
import { reactions, useReactions } from './reactions'
import './ReactionUi.css'

// Brindisi: the row under the open photo and the badge on cards (the clink itself is ToastBurst).

// Line icon for the reaction row and badges: two flutes leaning together.
export function GlassesIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <g transform="rotate(-12 7.5 12)">
          <path d="M5 3h5l-.6 6a2 2 0 0 1-3.8 0z" />
          <path d="M7.5 11v7M5.5 18h4" />
        </g>
        <g transform="rotate(12 16.5 12)">
          <path d="M14 3h5l-.6 6a2 2 0 0 1-3.8 0z" />
          <path d="M16.5 11v7M14.5 18h4" />
        </g>
      </g>
    </svg>
  )
}

// Under the photo: [glasses] 12 brindisi. The glasses toggle yours; the count shows who.
export function ReactionBar({ id, top }: { id: string; top: number }) {
  const view = useReactions(id)
  const [open, setOpen] = useState(false)
  const [bump, setBump] = useState(0)
  const prev = useRef(view.toasts)
  useEffect(() => {
    // the counter hops when it grows (yours or a friend's from the poll)
    // oxlint-disable-next-line react/set-state-in-effect
    if (view.toasts > prev.current) setBump(b => b + 1)
    prev.current = view.toasts
  }, [view.toasts])

  return (
    <div className="reaction-bar" style={{ top }}>
      <div className="reaction-bar__row">
        <button
          type="button"
          className={`reaction-bar__glasses${view.mine ? ' is-on' : ''}`}
          aria-pressed={view.mine}
          aria-label={view.mine ? 'Togli il brindisi' : 'Brinda'}
          onClick={() => reactions.setToast(id, !view.mine)}
        >
          <GlassesIcon size={22} />
        </button>
        <button type="button" className="reaction-bar__count" onClick={() => setOpen(o => !o)} disabled={!view.toasts}>
          <span className={`reaction-bar__num${bump ? ' is-bump' : ''}`} key={bump}>{view.toasts}</span> brindisi
        </button>
      </div>
      {open && view.who.length > 0 && <p className="reaction-bar__list" role="status">{view.who.join(', ')}</p>}
    </div>
  )
}

// Small pill on home cards / album tiles, only from 3 brindisi.
export function ToastBadge({ id }: { id: string }) {
  const { toasts } = useReactions(id)
  if (toasts < 3) return null
  return (
    <span className="toast-badge" aria-label={`${toasts} brindisi`}>
      <GlassesIcon size={13} />
      {toasts}
    </span>
  )
}
