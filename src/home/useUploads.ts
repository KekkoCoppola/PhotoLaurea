import { useEffect, useRef, useState } from 'react'
import type { Session } from '../session/session'
import { compressPhoto } from '../upload/compress'
import { sendFile } from '../upload/sendFile'
import type { Visibility } from './Album'

// One thing to publish: a photo, a message or a voice note.
export type Upload = {
  blob: Blob
  fileName: string
  kind: 'media' | 'text' | 'voice'
  extra?: Record<string, unknown> // kind-specific fields: text, durationMs, visibility
}

type Item = { key: string; upload: Upload; sent: number; status: 'waiting' | 'sending' | 'done' | 'failed' }

// Only "Solo io e Kekko" needs a field: the backend marks the file before it exists.
export const visibilityExtra = (visibility: Visibility) => (visibility === 'private' ? { visibility } : {})

// Big photos are scaled down right before they are sent (not when picked: less memory held).
async function prepare(upload: Upload): Promise<Upload> {
  if (upload.kind !== 'media' || !(upload.blob instanceof File)) return upload
  const file = await compressPhoto(upload.blob)
  return file === upload.blob ? upload : { ...upload, blob: file, fileName: file.name }
}

// Sequential background upload queue: photos, messages and voice notes all go through here,
// so the screen is free while they are sent. Warns before closing the page while busy.
export function useUploads(session: Session, onUploaded: () => void) {
  const [items, setItems] = useState<Item[]>([])
  const running = useRef(false)
  const queue = useRef<Item[]>([])

  const pending = items.filter(i => i.status === 'waiting' || i.status === 'sending')
  const busy = pending.length > 0
  const failed = items.filter(i => i.status === 'failed')

  useEffect(() => {
    if (!busy) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [busy])

  const patch = (key: string, change: Partial<Item>) =>
    setItems(prev => prev.map(i => (i.key === key ? { ...i, ...change } : i)))

  async function drain() {
    if (running.current) return
    running.current = true
    while (queue.current.length) {
      const item = queue.current.shift()!
      patch(item.key, { status: 'sending' })
      try {
        const upload = await prepare(item.upload)
        // keep the smaller file: progress is measured on it, and a retry does not compress again
        if (upload !== item.upload) patch(item.key, { upload })
        const { blob, fileName, kind, extra } = upload
        await sendFile(session, blob, fileName, kind, sent => patch(item.key, { sent }), extra)
        patch(item.key, { status: 'done', sent: blob.size })
        onUploaded()
      } catch {
        patch(item.key, { status: 'failed' })
      }
    }
    running.current = false
    // finished batch: forget the successes, keep failures for "Riprova"
    setItems(prev => prev.filter(i => i.status === 'failed'))
  }

  function add(uploads: Upload[]) {
    if (!uploads.length) return
    const added = uploads.map(upload => ({ key: `${Date.now()}-${Math.random()}`, upload, sent: 0, status: 'waiting' as const }))
    queue.current.push(...added)
    setItems(prev => [...prev, ...added])
    void drain()
  }

  function retryFailed() {
    const again = failed.map(i => ({ ...i, sent: 0, status: 'waiting' as const }))
    queue.current.push(...again)
    setItems(prev => prev.map(i => (i.status === 'failed' ? { ...i, sent: 0, status: 'waiting' } : i)))
    void drain()
  }

  const total = items.reduce((s, i) => s + (i.upload.blob.size || 1), 0)
  const sent = items.reduce((s, i) => s + (i.status === 'done' ? i.upload.blob.size || 1 : i.sent), 0)
  const doneCount = items.filter(i => i.status === 'done').length

  return {
    add,
    retryFailed,
    busy,
    failedCount: failed.length,
    progress: total ? sent / total : 0,
    position: Math.min(doneCount + 1, items.length - failed.length),
    count: items.length - failed.length,
  }
}
