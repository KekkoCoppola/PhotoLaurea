import { useEffect, useRef, useState } from 'react'
import { avatarSrc } from '../avatars/avatars'
import { thumbnailUrl } from '../drive/urls'
import { reactions, useReactions, type Mark } from './reactions'
import './ReactionUi.css'

// Brindisi (double tap: two glasses clink) and Impronta (long press: your avatar on that spot).

const MAX_MARKS = 12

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

function MarksIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeWidth="1.7">
        <circle cx="9" cy="10" r="4" />
        <circle cx="16" cy="14" r="4" />
      </g>
    </svg>
  )
}

// One flute: light amber glass, champagne, a white glint.
function Flute() {
  return (
    <svg viewBox="0 0 34 74" width="34" height="74" aria-hidden="true">
      <path d="M7 4h20l-2.2 22a7.8 7.8 0 0 1-15.6 0z" fill="#faeeda" stroke="#854f0b" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M9.4 14h15.2l-1.3 12a6.3 6.3 0 0 1-12.6 0z" fill="#fac775" />
      <path d="M17 34v30M10 66h14" stroke="#854f0b" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M12 8l-.8 8" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" opacity=".8" />
    </svg>
  )
}

export type Burst = { key: number; x: number; y: number } // px inside the photo

const SPARKS = Array.from({ length: 8 }, (_, i) => (i - 3.5) * 22)
const BUBBLES = [-14, 9, -4, 15, -18, 3]

// The clink at the tapped point; removes itself after the glasses fade out.
export function ToastBurst({ burst, onDone }: { burst: Burst; onDone: (key: number) => void }) {
  useEffect(() => {
    const t = window.setTimeout(() => onDone(burst.key), 1500)
    return () => window.clearTimeout(t)
  }, [onDone, burst.key])
  return (
    <div className="toast-burst" style={{ left: burst.x, top: burst.y }} aria-hidden="true">
      <div className="toast-burst__glass toast-burst__glass--l"><Flute /></div>
      <div className="toast-burst__glass toast-burst__glass--r"><Flute /></div>
      <div className="toast-burst__ring" />
      {SPARKS.map(a => (
        <span className="toast-burst__spark" style={{ ['--a' as string]: `${a}deg` }} key={a} />
      ))}
      {BUBBLES.map((dx, i) => (
        <span className="toast-burst__bubble" style={{ left: dx, animationDelay: `${320 + i * 60}ms`, ['--rise' as string]: `${-44 - (i % 3) * 16}px` }} key={i} />
      ))}
    </div>
  )
}

// Ring that fills around the finger during a long press.
export function PressRing({ x, y }: { x: number; y: number }) {
  return (
    <svg className="press-ring" style={{ left: x, top: y }} width="64" height="64" viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="26" />
    </svg>
  )
}

function MarkAvatar({ mark }: { mark: Mark }) {
  const [broken, setBroken] = useState(false)
  const preset = avatarSrc(mark.avatarPreset)
  const src = preset ?? (mark.avatarId ? thumbnailUrl(mark.avatarId, 120) : null)
  if (!src || broken) return <span className="mark__initial">{mark.name.charAt(0).toUpperCase()}</span>
  return <img src={src} alt="" onError={() => setBroken(true)} draggable={false} />
}

type Rect = { left: number; top: number; width: number; height: number }

// Everyone's marks over the photo (sized like the photo frame). Tap one: name, and Togli on yours.
export function MarksLayer({ id, rect, visible }: { id: string; rect: Rect; visible: boolean }) {
  const view = useReactions(id)
  const [open, setOpen] = useState<string | null>(null)
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    const t = window.setTimeout(() => setSettled(true), 1300) // after the last staggered drop
    return () => window.clearTimeout(t)
  }, [])

  const mine = view.marks.filter(m => m.mine)
  const others = view.marks.filter(m => !m.mine)
  const shown = [...others.slice(0, MAX_MARKS - mine.length), ...mine]
  const extra = view.marks.length - shown.length
  // Marks already there when the photo opens drop in one after another; later ones at once.
  const stagger = (i: number) => (settled ? '0ms' : `${300 + i * 40}ms`)

  return (
    <div className={`marks${visible ? '' : ' is-hidden'}`} style={rect}>
      {shown.map((m, i) => (
        <div
          className={`mark${m.mine ? ' is-mine' : ''}`}
          style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%`, animationDelay: stagger(i) }}
          key={m.name}
        >
          <button
            type="button"
            className="mark__dot"
            aria-label={m.mine ? 'La tua impronta' : `Impronta di ${m.name}`}
            onPointerDown={e => e.stopPropagation()}
            onClick={() => setOpen(o => (o === m.name ? null : m.name))}
          >
            <MarkAvatar mark={m} />
          </button>
          {open === m.name && (
            <div className={`mark__label${m.y < 0.2 ? ' is-below' : ''}`} onPointerDown={e => e.stopPropagation()}>
              <span>{m.mine ? 'Tu' : m.name}</span>
              {m.mine && (
                <button type="button" onClick={() => { setOpen(null); reactions.unmark(id) }}>Togli</button>
              )}
            </div>
          )}
        </div>
      ))}
      {extra > 0 && <span className="marks__more">+{extra}</span>}
    </div>
  )
}

// Under the photo: [glasses] 12 brindisi · 5 impronte [show/hide].
// The glasses toggle yours; the counts show who.
export function ReactionBar({ id, top, canMark, onToggleMarks, marksVisible }: {
  id: string
  top: number
  canMark: boolean
  onToggleMarks?: () => void
  marksVisible?: boolean
}) {
  const view = useReactions(id)
  const [list, setList] = useState<'b' | 'i' | null>(null)
  const [bump, setBump] = useState(0)
  const prev = useRef(view.toasts)
  useEffect(() => {
    // the counter hops when it grows (yours or a friend's from the poll)
    // oxlint-disable-next-line react/set-state-in-effect
    if (view.toasts > prev.current) setBump(b => b + 1)
    prev.current = view.toasts
  }, [view.toasts])

  const who = list === 'b' ? view.who : list === 'i' ? view.marks.map(m => (m.mine ? 'Tu' : m.name)) : []
  const showMarks = canMark && view.marks.length > 0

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
        <button type="button" className="reaction-bar__count" onClick={() => setList(l => (l === 'b' ? null : 'b'))} disabled={!view.toasts}>
          <span className={`reaction-bar__num${bump ? ' is-bump' : ''}`} key={bump}>{view.toasts}</span> brindisi
        </button>
        {showMarks && (
          <>
            <span className="reaction-bar__sep" aria-hidden="true">·</span>
            <button type="button" className="reaction-bar__count" onClick={() => setList(l => (l === 'i' ? null : 'i'))}>
              {view.marks.length} {view.marks.length === 1 ? 'impronta' : 'impronte'}
            </button>
            {onToggleMarks && (
              <button
                type="button"
                className={`reaction-bar__toggle${marksVisible ? ' is-on' : ''}`}
                aria-pressed={marksVisible}
                aria-label={marksVisible ? 'Nascondi impronte' : 'Mostra impronte'}
                onClick={onToggleMarks}
              >
                <MarksIcon />
              </button>
            )}
          </>
        )}
      </div>
      {list && who.length > 0 && <p className="reaction-bar__list" role="status">{who.join(', ')}</p>}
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
