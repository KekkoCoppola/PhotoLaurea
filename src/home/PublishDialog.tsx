import { useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Visibility } from './Album'
import { EyeIcon, EyeOffIcon } from './icons'
import './PublishDialog.css'

type Props = {
  title?: string
  preview?: ReactNode // what is about to go out: a thumbnail, the message, the voice note
  onChoose: (visibility: Visibility) => void
  onCancel: () => void
}

// Asked before anything is published: everyone, or only the guest and Kekko.
// "Annulla pubblicazione" is there but quiet, so the natural move is to pick one of the two.
// Tapping outside does nothing: the guest has to answer.
export default function PublishDialog({ title = 'Chi può vederla?', preview, onChoose, onCancel }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])

  return createPortal(
    <div className="publish" role="dialog" aria-modal="true" aria-labelledby="publish-title">
      <div className="publish__backdrop" />
      <div className="publish__card">
        <div className="publish__head">
          <p id="publish-title" className="publish__title">{title}</p>
          <button type="button" className="publish__cancel" onClick={onCancel}>
            Annulla pubblicazione
          </button>
        </div>

        {preview && <div className="publish__preview">{preview}</div>}

        <div className="publish__options">
          <button type="button" className="publish__option is-primary" onClick={() => onChoose('all')} autoFocus>
            <EyeIcon size={22} />
            <span className="publish__option-text">
              <span className="publish__option-label">Pubblica a tutti</span>
              <span className="publish__option-hint">In home e nel tuo album</span>
            </span>
          </button>
          <button type="button" className="publish__option" onClick={() => onChoose('private')}>
            <EyeOffIcon size={22} />
            <span className="publish__option-text">
              <span className="publish__option-label">Solo per Kekko</span>
              <span className="publish__option-hint">La vedete solo tu e Kekko</span>
            </span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
