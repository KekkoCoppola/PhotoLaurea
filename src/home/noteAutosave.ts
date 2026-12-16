export const MESSAGE_MAX_LENGTH = 1000 // same cap as TextSheet and backend
export const AUTOSAVE_DEBOUNCE_MS = 700

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'empty' | 'error'

export function normalizeNoteText(raw: string): string {
  return raw.trim().slice(0, MESSAGE_MAX_LENGTH).trim()
}

type Options = {
  initialText: string
  save: (text: string) => Promise<void>
  onStatus: (status: SaveStatus) => void
  debounceMs?: number
}

// Debounced, single-flight autosaver for editing an existing text note.
// Coalesces edits made while a request is in flight so the latest draft always wins.
export class NoteAutosaver {
  private savedText: string
  private draft: string
  private status: SaveStatus = 'idle'
  private timer: ReturnType<typeof setTimeout> | null = null
  private inFlightText: string | null = null
  private queued = false
  private disposed = false
  private readonly save: (text: string) => Promise<void>
  private readonly onStatus: (status: SaveStatus) => void
  private readonly debounceMs: number

  constructor({ initialText, save, onStatus, debounceMs = AUTOSAVE_DEBOUNCE_MS }: Options) {
    this.savedText = normalizeNoteText(initialText)
    this.draft = initialText
    this.save = save
    this.onStatus = onStatus
    this.debounceMs = debounceMs
  }

  onChange(nextDraft: string) {
    if (this.disposed) return
    this.draft = nextDraft
    const candidate = normalizeNoteText(nextDraft)
    this.clearTimer()

    if (this.inFlightText !== null) {
      if (candidate === this.inFlightText || candidate === '') {
        this.queued = false
      } else {
        this.timer = setTimeout(() => {
          this.timer = null
          void this.commit()
        }, this.debounceMs)
      }
      return
    }

    if (candidate === this.savedText) {
      this.setStatus(this.status === 'saved' ? 'saved' : 'idle')
      return
    }

    if (candidate === '') {
      this.setStatus('idle')
      this.timer = setTimeout(() => {
        this.timer = null
        if (!this.disposed && normalizeNoteText(this.draft) === '') this.setStatus('empty')
      }, this.debounceMs)
      return
    }

    this.setStatus('idle')
    this.timer = setTimeout(() => {
      this.timer = null
      void this.commit()
    }, this.debounceMs)
  }

  flush() {
    if (this.disposed) return
    this.clearTimer()
    const candidate = normalizeNoteText(this.draft)
    if (candidate === '') {
      if (this.inFlightText === null && this.savedText !== '') this.setStatus('empty')
      if (this.inFlightText !== null) this.queued = false
      return
    }
    if (this.inFlightText !== null) {
      this.queued = candidate !== this.inFlightText
      return
    }
    if (candidate === this.savedText) return
    void this.commit()
  }

  retry() {
    if (this.disposed) return
    this.clearTimer()
    void this.commit()
  }

  dispose() {
    this.disposed = true
    this.clearTimer()
  }

  private clearTimer() {
    if (this.timer === null) return
    clearTimeout(this.timer)
    this.timer = null
  }

  private setStatus(next: SaveStatus) {
    if (this.disposed || this.status === next) return
    this.status = next
    this.onStatus(next)
  }

  private async commit() {
    if (this.disposed) return
    const candidate = normalizeNoteText(this.draft)
    if (candidate === '') {
      if (this.inFlightText === null) this.setStatus('empty')
      return
    }
    if (this.inFlightText !== null) {
      this.queued = candidate !== this.inFlightText
      return
    }
    if (candidate === this.savedText) return

    this.inFlightText = candidate
    this.queued = false
    this.setStatus('saving')

    try {
      await this.save(candidate)
      this.inFlightText = null
      if (this.disposed) return
      this.savedText = candidate
      const latest = normalizeNoteText(this.draft)
      if (this.queued || (this.timer === null && latest !== '' && latest !== this.savedText)) {
        this.queued = false
        void this.commit()
        return
      }
      if (this.timer !== null) {
        this.setStatus('idle')
        return
      }
      if (latest === '') {
        this.setStatus('empty')
        return
      }
      this.setStatus('saved')
    } catch {
      this.inFlightText = null
      if (this.disposed) return
      const latest = normalizeNoteText(this.draft)
      if (this.queued || (this.timer === null && latest !== '' && latest !== candidate)) {
        this.queued = false
        void this.commit()
        return
      }
      if (this.timer !== null) {
        this.setStatus('idle')
        return
      }
      this.setStatus('error')
    }
  }
}
