import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import type { StoredKind } from '../upload/store'
import { MicIcon, PencilIcon } from './icons'
import { useObjectUrl } from './objectUrl'
import './UploadOverlay.css'

type Props = {
  current: { kind: StoredKind; blob: Blob } | null // what is being sent now
  title: string
  hint: string
  progress: number // 0..1 over the whole batch
  stalled: boolean
  done: boolean
  onRetry: () => void
  onHide: () => void
}

const R = 62
const C = 2 * Math.PI * R

// Covers the page while sending: one clear thing to look at, and "resta qui" said plainly,
// since leaving the page is what pauses an upload on a phone. The guest can still let it
// carry on in the background: the queue is saved, the small bar on the home takes over.
export default function UploadOverlay({ current, title, hint, progress, stalled, done, onRetry, onHide }: Props) {
  const url = useObjectUrl(current?.kind === 'media' ? current.blob : null)

  // The home must not scroll underneath.
  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = previous }
  }, [])

  const shown = done ? 1 : Math.max(0.04, Math.min(1, progress))

  return createPortal(
    <div className={`upload-overlay${done ? ' is-done' : ''}`} role="alertdialog" aria-modal="true" aria-labelledby="upload-overlay-title" aria-live="polite">
      <div className="upload-overlay__backdrop" />
      <div className="upload-overlay__card">
        <div className="upload-overlay__visual">
          <svg className="upload-overlay__ring" viewBox="0 0 140 140" aria-hidden="true">
            <circle className="upload-overlay__track" cx="70" cy="70" r={R} />
            <circle
              className={`upload-overlay__fill${stalled ? ' is-stalled' : ''}`}
              cx="70" cy="70" r={R} transform="rotate(-90 70 70)"
              strokeDasharray={C} strokeDashoffset={C * (1 - shown)}
            />
          </svg>
          <span className="upload-overlay__thumb">
            {url ? <img src={url} alt="" /> : current?.kind === 'voice' ? <MicIcon size={34} /> : <PencilIcon />}
          </span>
          {done && (
            <span className="upload-overlay__check" aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 22 22"><path d="M5.5 11.5l3.8 3.8 7.2-8" /></svg>
            </span>
          )}
        </div>

        <p id="upload-overlay-title" className="upload-overlay__title">{title}</p>
        {hint && <p className="upload-overlay__hint">{hint}</p>}

        {!done && (
          <div className="upload-overlay__actions">
            {stalled && (
              <button type="button" className="upload-overlay__retry" onClick={onRetry}>Riprova ora</button>
            )}
            <button type="button" className="upload-overlay__hide" onClick={onHide}>Continua in sottofondo</button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
