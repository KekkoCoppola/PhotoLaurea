import { useEffect, useRef, useState } from 'react'
import { SIDE_SPACE, type CardRect } from './focusRect'
import { reactions, useReactions } from './reactions'
import './ReactionUi.css'

// Brindisi: glasses and number beside the open card, and the badge on small cards (the clink is ToastBurst).

// The two flutes of the clink (same curves as toastMotion's outline), rims touching.
// full: champagne in them, level with the horizon while the glasses lean.
export function GlassesIcon({ size = 20, full = false }: { size?: number; full?: boolean }) {
  const flute = (
    <>
      {full && <path className="glasses__wine" d="M-2.9 4.9V5.4C-2.86 8.55-1.46 11.1 0 12.6 1.46 11.1 2.86 8.55 2.92 5.4L2.88 3.3Z" />}
      <path d="M-2.46 0C-2.79 1.8-2.98 3.6-2.92 5.4-2.86 8.55-1.46 11.1 0 12.6 1.46 11.1 2.86 8.55 2.92 5.4 2.98 3.6 2.79 1.8 2.46 0ZM0 12.6V20.7M-2.9 20.7H2.9" />
    </>
  )
  return (
    <svg className="glasses" width={(size * 28) / 24} height={size} viewBox="0 0 28 24" aria-hidden="true">
      <g transform="translate(10.9 1.5) rotate(15)">{flute}</g>
      <g transform="translate(17.1 1.5) scale(-1 1) rotate(15)">{flute}</g>
    </svg>
  )
}

// Beside the open card, at its bottom right. The glasses toggle yours; the number shows who.
export function ReactionSide({ id, card }: { id: string; card: CardRect }) {
  const view = useReactions(id)
  const [open, setOpen] = useState(false)
  const [bump, setBump] = useState(0)
  const ref = useRef<HTMLDivElement>(null)
  const prev = useRef(view.toasts)
  useEffect(() => {
    // the counter hops when it grows (yours or a friend's from the poll)
    // oxlint-disable-next-line react/set-state-in-effect
    if (view.toasts > prev.current) setBump(b => b + 1)
    prev.current = view.toasts
  }, [view.toasts])

  // A tap anywhere else puts the names away.
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', away, true)
    return () => document.removeEventListener('pointerdown', away, true)
  }, [open])

  return (
    <div
      className={`reaction-side${card.height < 200 ? ' is-middle' : ''}`}
      style={{ left: card.left + card.width, top: card.top, width: SIDE_SPACE, height: card.height }}
      ref={ref}
    >
      <button
        type="button"
        className={`reaction-side__glasses${view.mine ? ' is-on' : ''}`}
        aria-pressed={view.mine}
        aria-label={view.mine ? 'Togli il brindisi' : 'Brinda'}
        onClick={() => reactions.setToast(id, !view.mine)}
      >
        <GlassesIcon size={28} full={view.mine} />
      </button>
      <button
        type="button"
        className="reaction-side__count"
        aria-label={`${view.toasts} brindisi: vedi chi`}
        aria-expanded={open}
        onClick={() => setOpen(o => !o)}
        disabled={!view.toasts}
      >
        <span className={`reaction-side__num${bump ? ' is-bump' : ''}`} key={bump}>{view.toasts}</span>
      </button>
      {open && view.who.length > 0 && (
        <div className="reaction-side__who" role="status" style={{ maxWidth: card.width - 28, maxHeight: card.height - 28 }}>
          <span>Hanno brindato</span>
          {view.who.map(name => <p key={name}>{name}</p>)}
        </div>
      )}
    </div>
  )
}

// Small pill on home cards / album tiles, only from 3 brindisi.
export const BADGE_FROM = 3
export function ToastBadge({ id }: { id: string }) {
  const { toasts } = useReactions(id)
  return toasts < BADGE_FROM ? null : <ToastPill toasts={toasts} />
}

export function ToastPill({ toasts }: { toasts: number }) {
  return (
    <span className="toast-badge" aria-label={`${toasts} brindisi`}>
      <GlassesIcon size={15} full />
      {toasts}
    </span>
  )
}
