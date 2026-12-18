import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { thumbnailUrl, videoPreviewUrl } from '../drive/urls'
import type { Visibility } from './Album'
import ConfirmDialog from './ConfirmDialog'
import { CheckIcon, CloseIcon, EyeIcon, PauseIcon, PlayIcon, TrashIcon } from './icons'
import { kindOf } from './items'
import { buzz, reactions, useReactions } from './reactions'
import { MarksLayer, PressRing, ReactionBar, ToastBurst, type Burst } from './ReactionUi'
import { MESSAGE_MAX_LENGTH, NoteAutosaver, type SaveStatus } from './noteAutosave'
import { springEasing } from './spring'
import type { AlbumItem } from './useAlbum'
import { formatDuration, waveform } from './voice'
import { loadVoice } from './voiceAudio'
import './PhotoFocus.css'

type Props = {
  code: string // event code, to fetch voice notes through the backend
  item: AlbumItem
  from: DOMRect // where the tile sits in the grid: the photo flies out of it and back into it
  closing: boolean
  instant?: boolean // close without flying back (the iPhone back swipe already animated)
  onClose: () => void // ask to close (X, tap outside, Esc)
  onClosed: () => void // fly-back finished
  own?: boolean // the viewer's own item: show Visibilità / Elimina under the card
  onVisibility?: (visibility: Visibility) => Promise<void>
  onDelete?: () => Promise<void>
  onDeleted?: () => void // the card has faded out after a delete
  onEditText?: (text: string) => Promise<void>
}

const ACTIONS_SPACE = 64 // room under the card for the owner's actions
const REACTIONS_SPACE = 52 // room under the card for the brindisi / impronte row

const DOUBLE_TAP_MS = 320
const PRESS_RING_DELAY_MS = 120 // a plain tap shows no ring
const PRESS_MS = 620 // ring delay + its 500ms fill

const VOICE_RATIO = 0.42 // the square tile opens into a wide player card
const BARS = 36

const OPEN_MS = 650
const CLOSE_MS = 520

type Rect = { left: number; top: number; width: number; height: number }
type Viewport = { top: number; height: number }

// Centered, large but not fullscreen; keeps the photo's own proportions.
// With owner actions the card is a little smaller and sits higher, actions below it.
function targetRect(ratio: number, withActions: boolean): Rect {
  const vw = window.innerWidth
  const vh = window.innerHeight
  const r = Math.min(2.2, Math.max(0.5, ratio))
  const width = Math.min(vw - 40, 440, (vh * (withActions ? 0.58 : 0.66)) / r)
  const height = width * r
  const extra = REACTIONS_SPACE + (withActions ? ACTIONS_SPACE : 0)
  return { left: (vw - width) / 2, top: (vh - height - extra) / 2, width, height }
}

// When the mobile keyboard opens while editing a note, lift and fit the card + actions above it.
function fitViewport(to: Rect, viewport: Viewport | null): Rect {
  if (!viewport) return to
  const topPad = 66 // room for the top-right close button
  const bottomPad = 92 // room for Visibilità / Elimina + save status under the card
  const maxHeight = Math.max(96, viewport.height - topPad - bottomPad)
  const height = Math.min(to.height, maxHeight)
  const centered = viewport.top + (viewport.height - height - bottomPad + 16) / 2
  const minTop = viewport.top + topPad
  const maxTop = Math.max(minTop, viewport.top + viewport.height - height - bottomPad)
  const top = Math.max(minTop, Math.min(centered, maxTop))
  return { left: to.left, top, width: to.width, height }
}

// Owner actions under the card: plain text buttons, Visibilità (grey, menu) and Elimina (red).
function OwnerActions({
  top, visibility, onVisibility, onDelete, saveStatus = 'idle', onRetrySave,
}: {
  top: number
  visibility: Visibility
  onVisibility: (v: Visibility) => Promise<void>
  onDelete: () => Promise<void>
  saveStatus?: SaveStatus
  onRetrySave?: () => void
}) {
  const [menu, setMenu] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function choose(v: Visibility) {
    setMenu(false)
    if (v === visibility) return
    setBusy(true)
    setError('')
    try {
      await onVisibility(v)
    } catch {
      setError('Non è stato possibile cambiare la visibilità.')
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    setBusy(true)
    setError('')
    try {
      await onDelete()
      setConfirm(false)
    } catch {
      setConfirm(false)
      setBusy(false)
      setError('Eliminazione non riuscita. Riprova.')
    }
  }

  const options: { value: Visibility; label: string }[] = [
    { value: 'all', label: 'Tutti' },
    { value: 'private', label: 'Solo io e Kekko' },
  ]

  return (
    <div className={`focus-actions${saveStatus !== 'idle' || onRetrySave ? ' focus-actions--editable' : ''}`} style={{ top }}>
      <div className="focus-actions__row">
        <div className="focus-actions__menu-wrap">
          <button
            type="button"
            className="focus-actions__btn is-muted"
            onClick={() => setMenu(m => !m)}
            aria-haspopup="menu"
            aria-expanded={menu}
            disabled={busy}
          >
            <EyeIcon />
            Visibilità
          </button>
          {menu && (
            <div className="focus-actions__menu" role="menu">
              {options.map(o => (
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={visibility === o.value}
                  className="focus-actions__option"
                  onClick={() => void choose(o.value)}
                  key={o.value}
                >
                  <span>{o.label}</span>
                  {visibility === o.value && <CheckIcon />}
                </button>
              ))}
            </div>
          )}
        </div>
        <button type="button" className="focus-actions__btn is-danger" onClick={() => setConfirm(true)} disabled={busy}>
          <TrashIcon />
          Elimina
        </button>
      </div>
      {error ? (
        <p className="focus-actions__error" role="alert">{error}</p>
      ) : saveStatus === 'saving' ? (
        <p className="focus-actions__status" role="status" aria-live="polite">
          <span className="focus-actions__spinner" aria-hidden="true" />
          <span>Salvataggio…</span>
        </p>
      ) : saveStatus === 'saved' ? (
        <p className="focus-actions__status is-saved" role="status" aria-live="polite">
          <CheckIcon size={15} />
          <span>Salvato</span>
        </p>
      ) : saveStatus === 'empty' ? (
        <p className="focus-actions__error" role="status">Il messaggio non può essere vuoto</p>
      ) : saveStatus === 'error' ? (
        <p className="focus-actions__error" role="alert">
          Salvataggio non riuscito.{' '}
          {onRetrySave && (
            <button type="button" className="focus-actions__retry" onClick={onRetrySave}>
              Riprova
            </button>
          )}
        </p>
      ) : null}
      {confirm && (
        <ConfirmDialog
          title="Eliminare questo elemento?"
          text="Sparirà dal tuo album e dalla home."
          busy={busy}
          onCancel={() => setConfirm(false)}
          onConfirm={() => void remove()}
        />
      )}
    </div>
  )
}

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

// Voice note card: play on the left, the track on the right, elapsed / total below.
function VoicePlayer({ code, item }: { code: string; item: AlbumItem }) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const [src, setSrc] = useState('')
  const [playing, setPlaying] = useState(false)
  const [progress, setProgress] = useState(0)
  const [failed, setFailed] = useState(false)
  const [bars] = useState(() => waveform(item.id, BARS))
  const totalMs = item.durationMs ?? 0

  // Download as soon as the card opens, so the tap on play starts the sound directly
  // (iPhone only plays audio started inside the tap itself).
  useEffect(() => {
    let alive = true
    loadVoice(code, item.id).then(
      url => { if (alive) setSrc(url) },
      () => { if (alive) setFailed(true) },
    )
    return () => { alive = false }
  }, [code, item.id])

  // Leaving the focused view stops the sound.
  useEffect(() => {
    const audio = audioRef.current
    return () => audio?.pause()
  }, [])

  function toggle() {
    const audio = audioRef.current
    if (!audio || !src) return
    if (playing) {
      audio.pause()
      return
    }
    audio.play().catch(() => setFailed(true))
  }

  function onTime() {
    const audio = audioRef.current
    if (!audio) return
    const total = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : totalMs / 1000
    setProgress(total ? Math.min(1, audio.currentTime / total) : 0)
  }

  const played = Math.round(progress * BARS)

  return (
    <div className="voice">
      <audio
        ref={audioRef}
        src={src || undefined}
        preload="auto"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setProgress(0) }}
        onTimeUpdate={onTime}
        onError={() => setFailed(true)}
      />
      <button className={`voice__play${!src && !failed ? ' is-loading' : ''}`} type="button" onClick={toggle} aria-label={playing ? 'Pausa' : 'Ascolta'} disabled={failed || !src}>
        {!src && !failed ? <span className="voice__spinner" aria-label="Carico l’audio" /> : playing ? <PauseIcon size={22} /> : <PlayIcon size={22} />}
      </button>
      <div className="voice__track">
        <div className="voice__bars" aria-hidden="true">
          {bars.map((h, i) => (
            <span className={i < played ? 'is-played' : ''} style={{ height: `${h * 100}%` }} key={i} />
          ))}
        </div>
        <span className="voice__time">
          {failed ? 'Audio non disponibile' : `${formatDuration(progress * totalMs)} / ${formatDuration(totalMs)}`}
        </span>
      </div>
    </div>
  )
}

export default function PhotoFocus({
  code, item, from, closing, instant = false, onClose, onClosed, own = false, onVisibility, onDelete, onDeleted, onEditText,
}: Props) {
  const frameRef = useRef<HTMLDivElement>(null)
  const backdropRef = useRef<HTMLDivElement>(null)
  const textRef = useRef<HTMLTextAreaElement>(null)
  const autosaverRef = useRef<NoteAutosaver | null>(null)
  const onEditTextRef = useRef(onEditText)
  useEffect(() => { onEditTextRef.current = onEditText }, [onEditText])
  const closingRef = useRef(closing)
  useEffect(() => { closingRef.current = closing }, [closing])

  const kind = kindOf(item)
  const showActions = own && Boolean(onVisibility && onDelete)
  const editableText = kind === 'text' && own && Boolean(onEditText)
  const [to] = useState(() => targetRect(kind === 'voice' ? VOICE_RATIO : item.ratio, showActions))
  const [viewport, setViewport] = useState<Viewport | null>(null)
  const [vanishing, setVanishing] = useState(false)
  const [sharp, setSharp] = useState(false)
  const [draft, setDraft] = useState(() => item.text ?? '')
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle')
  const [bursts, setBursts] = useState<Burst[]>([])
  const [press, setPress] = useState<{ x: number; y: number } | null>(null)
  const [marksVisible, setMarksVisible] = useState(true)
  const view = useReactions(item.id)
  const gesture = useRef<{ x: number; y: number; ringTimer: number; pressTimer: number; lastTap: number; lastX: number; lastY: number }>(
    { x: 0, y: 0, ringTimer: 0, pressTimer: 0, lastTap: 0, lastX: 0, lastY: 0 })
  useEffect(() => () => {
    window.clearTimeout(gesture.current.ringTimer)
    window.clearTimeout(gesture.current.pressTimer)
  }, [])

  useEffect(() => {
    if (!editableText) return
    const saver = new NoteAutosaver({
      initialText: item.text ?? '',
      save: text => onEditTextRef.current!(text),
      onStatus: setSaveStatus,
    })
    autosaverRef.current = saver
    return () => {
      saver.flush()
      saver.dispose()
      autosaverRef.current = null
    }
    // Only recreate if the focused note or editability changes.
    // oxlint-disable-next-line react/exhaustive-deps
  }, [item.id, editableText])

  useEffect(() => {
    if (!editableText) return
    const vv = window.visualViewport
    if (!vv) return
    const update = () => {
      if (closingRef.current) return
      const keyboardOpen = window.innerHeight - vv.height > 100
      setViewport(keyboardOpen ? { top: vv.offsetTop, height: vv.height } : null)
    }
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  }, [editableText])

  const rect = editableText ? fitViewport(to, viewport) : to

  // Transform that puts the centered frame exactly over the grid tile.
  const fromTransform =
    `translate(${from.left - rect.left}px, ${from.top - rect.top}px) ` +
    `scale(${from.width / rect.width}, ${from.height / rect.height})`

  // Fly out of the grid with a spring.
  useLayoutEffect(() => {
    const quick = reducedMotion()
    frameRef.current?.animate(
      [{ transform: fromTransform, borderRadius: '26px' }, { transform: 'none', borderRadius: '30px' }],
      { duration: quick ? 1 : OPEN_MS, easing: springEasing() },
    )
    backdropRef.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: quick ? 1 : 260, easing: 'ease-out' })
    // Only on mount: the open animation runs once.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Fly back into the grid, then unmount.
  useLayoutEffect(() => {
    if (!closing) return
    textRef.current?.blur()
    autosaverRef.current?.flush()
    if (instant) {
      onClosed()
      return
    }
    const quick = reducedMotion()
    const fly = frameRef.current?.animate([{ transform: 'none' }, { transform: fromTransform }], {
      duration: quick ? 1 : CLOSE_MS,
      easing: springEasing(),
      fill: 'forwards',
    })
    backdropRef.current?.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: quick ? 1 : 240,
      easing: 'ease-in',
      fill: 'forwards',
    })
    if (!fly) {
      onClosed()
      return
    }
    fly.onfinish = onClosed
    return () => { fly.onfinish = null }
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [closing])

  // Deleted: the card shrinks and fades in place (there is no tile left to fly back to).
  async function deleteAndVanish() {
    await onDelete?.()
    autosaverRef.current?.dispose()
    setVanishing(true)
    const quick = reducedMotion()
    const fade = frameRef.current?.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.9)' }], {
      duration: quick ? 1 : 220,
      easing: 'ease-in',
      fill: 'forwards',
    })
    backdropRef.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: quick ? 1 : 220, fill: 'forwards' })
    if (fade) fade.onfinish = () => onDeleted?.()
    else onDeleted?.()
  }

  const isVideo = kind === 'video'
  const canGesture = (kind === 'photo' || isVideo) && !closing && !vanishing

  // Double tap = brindisi at that point; long press = your impronta there.
  const local = (e: React.PointerEvent) => {
    const box = frameRef.current!.getBoundingClientRect()
    return { x: e.clientX - box.left, y: e.clientY - box.top, w: box.width, h: box.height }
  }
  const cancelPress = () => {
    window.clearTimeout(gesture.current.ringTimer)
    window.clearTimeout(gesture.current.pressTimer)
    setPress(null)
  }
  function onPointerDown(e: React.PointerEvent) {
    if (!canGesture || e.button > 0) return
    const p = local(e)
    const g = gesture.current
    const now = Date.now()
    cancelPress()
    if (now - g.lastTap < DOUBLE_TAP_MS && Math.hypot(p.x - g.lastX, p.y - g.lastY) < 40) {
      g.lastTap = 0
      setBursts(b => [...b, { key: now, x: p.x, y: p.y }])
      window.setTimeout(() => buzz([12, 40, 8]), 270)
      if (!reactions.view(item.id).mine) reactions.setToast(item.id, true)
      return
    }
    g.lastTap = now
    g.lastX = g.x = p.x
    g.lastY = g.y = p.y
    g.ringTimer = window.setTimeout(() => setPress({ x: p.x, y: p.y }), PRESS_RING_DELAY_MS)
    g.pressTimer = window.setTimeout(() => {
      setPress(null)
      g.lastTap = 0
      reactions.mark(item.id, Math.min(1, Math.max(0, p.x / p.w)), Math.min(1, Math.max(0, p.y / p.h)))
      setMarksVisible(true)
      buzz(10)
    }, PRESS_MS)
  }
  function onPointerMove(e: React.PointerEvent) {
    if (!press && !gesture.current.pressTimer) return
    const p = local(e)
    if (Math.hypot(p.x - gesture.current.x, p.y - gesture.current.y) > 10) cancelPress()
  }
  const endBurst = (key: number) => setBursts(b => b.filter(x => x.key !== key))
  const labels = { photo: 'Foto', video: 'Video', text: 'Messaggio', voice: 'Nota vocale' }

  // Portal to <body>: an animated ancestor (the album slides in) would otherwise anchor
  // position:fixed to itself and the photo would move with the album's scroll.
  return createPortal(
    <div className="focus" role="dialog" aria-modal="true" aria-label={labels[kind]}>
      <div className="focus__backdrop" ref={backdropRef} onClick={onClose} />
      <div
        className={`focus__frame focus__frame--${kind}${editableText ? ' focus__frame--editable' : ''}${canGesture ? ' focus__frame--react' : ''}`}
        ref={frameRef}
        style={rect}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={cancelPress}
        onPointerCancel={cancelPress}
        onPointerLeave={cancelPress}
        onContextMenu={canGesture ? e => e.preventDefault() : undefined}
      >
        {(kind === 'photo' || kind === 'video') && (
          <>
            <img src={thumbnailUrl(item.id, 600)} alt="" />
            <img
              className={`focus__sharp${sharp ? ' is-on' : ''}`}
              src={thumbnailUrl(item.id, 1200)}
              alt=""
              onLoad={() => setSharp(true)}
            />
          </>
        )}
        {kind === 'text' && (
          editableText ? (
            <textarea
              ref={textRef}
              className="focus__text focus__text--edit"
              value={draft}
              onChange={e => {
                const next = e.target.value
                setDraft(next)
                autosaverRef.current?.onChange(next)
              }}
              onBlur={() => autosaverRef.current?.flush()}
              placeholder="Lascia un messaggio..."
              aria-label="Messaggio"
              maxLength={MESSAGE_MAX_LENGTH}
              readOnly={closing || vanishing}
            />
          ) : (
            <div className="focus__text">{item.text}</div>
          )
        )}
        {kind === 'voice' && <VoicePlayer code={code} item={item} />}
        {isVideo && (
          <a className="focus__play" href={videoPreviewUrl(item.id)} target="_blank" rel="noreferrer" aria-label="Guarda il video">
            <svg width="26" height="26" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.8v8.4L10 6z" fill="currentColor" /></svg>
          </a>
        )}
      </div>
      {canGesture && view.marks.length > 0 && <MarksLayer id={item.id} rect={rect} visible={marksVisible} />}
      {canGesture && (bursts.length > 0 || press) && (
        <div className="toast-layer" style={rect}>
          {press && <PressRing x={press.x} y={press.y} />}
          {bursts.map(b => <ToastBurst burst={b} onDone={endBurst} key={b.key} />)}
        </div>
      )}
      {!closing && !vanishing && !viewport && (
        <ReactionBar
          id={item.id}
          top={rect.top + rect.height + 10}
          canMark={kind === 'photo' || isVideo}
          marksVisible={marksVisible}
          onToggleMarks={() => setMarksVisible(v => !v)}
        />
      )}
      {!closing && !vanishing && (
        <button className="close-btn focus__close" type="button" onClick={onClose} aria-label="Chiudi">
          <CloseIcon />
        </button>
      )}
      {showActions && !closing && !vanishing && (
        <OwnerActions
          top={rect.top + rect.height + 16 + (viewport ? 0 : REACTIONS_SPACE)}
          visibility={item.visibility === 'private' ? 'private' : 'all'}
          onVisibility={v => onVisibility!(v)}
          onDelete={deleteAndVanish}
          saveStatus={editableText ? saveStatus : 'idle'}
          onRetrySave={editableText ? () => autosaverRef.current?.retry() : undefined}
        />
      )}
    </div>,
    document.body,
  )
}
