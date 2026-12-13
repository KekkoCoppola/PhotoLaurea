import { useCallback, useEffect, useRef, useState } from 'react'
import type { Session } from '../session/session'
import { compressPhoto } from '../upload/compress'
import { browserLock, UploadQueue, type QueueSnapshot } from '../upload/queue'
import { uploadResumable } from '../upload/resumable'
import { openSession } from '../upload/sendFile'
import { openUploadStore, type StoredKind, type StoredUpload } from '../upload/store'
import type { Visibility } from './Album'

// Only "Solo io e Kekko" needs a field: the backend marks the file before it exists.
export const visibilityExtra = (visibility: Visibility) => (visibility === 'private' ? { visibility } : {})

// Just sent: shown in the guest's own stack until the feed lists it (Drive needs a moment).
export type Landed = { driveId: string; kind: StoredKind; blob: Blob; extra: Record<string, unknown>; at: number }

const LANDED_MAX_MS = 3 * 60_000
const HIDDEN_LONG_MS = 3000 // hidden longer than this: an upload in flight is probably dead

// One queue per page, whatever the screen: it outlives the home being re-rendered.
const handlers: { onSent?: (rec: StoredUpload, driveId: string) => void; onIdle?: () => void } = {}
let ready: Promise<UploadQueue> | null = null
function getQueue(): Promise<UploadQueue> {
  ready ??= openUploadStore().then(store => new UploadQueue({
    store,
    prepare: rec => compressPhoto(rec.blob, rec.fileName),
    startSession: rec => openSession({
      code: rec.code, name: rec.name, fileName: rec.fileName, mimeType: rec.blob.type, size: rec.blob.size, kind: rec.kind, extra: rec.extra,
    }),
    upload: (url, blob, opts) => uploadResumable(url, blob, opts),
    onSent: (rec, id) => handlers.onSent?.(rec, id),
    onIdle: () => handlers.onIdle?.(),
    lock: browserLock,
  }))
  return ready
}

const EMPTY: QueueSnapshot = { pending: [], failed: 0, drafts: [], progress: 0, stalled: false, persistent: true }

// Background upload queue for photos, messages and voice notes, saved on the phone so nothing
// is lost when the page is closed: it resumes by itself when the page comes back.
// onIdle(sharedIds): the queue is empty; sharedIds = what it sent that everyone can see.
export function useUploads(session: Session, onIdle: (sharedIds: string[]) => void) {
  const [snap, setSnap] = useState<QueueSnapshot>(EMPTY)
  const [landed, setLanded] = useState<Landed[]>([])
  const [notice, setNotice] = useState<'resumed' | 'done' | null>(null)
  const [doneKinds, setDoneKinds] = useState<StoredKind[]>([]) // what the last batch sent, for "Foto arrivate!"
  const sentKinds = useRef<StoredKind[]>([])
  const sentShared = useRef<string[]>([])
  const onIdleRef = useRef(onIdle)
  useEffect(() => { onIdleRef.current = onIdle }, [onIdle])

  useEffect(() => {
    let alive = true
    let unsubscribe = () => {}
    handlers.onSent = (rec, driveId) => {
      sentKinds.current.push(rec.kind)
      if (rec.extra.visibility !== 'private') sentShared.current.push(driveId)
      setLanded(prev => [{ driveId, kind: rec.kind, blob: rec.blob, extra: rec.extra, at: Date.now() }, ...prev])
    }
    handlers.onIdle = () => {
      if (sentKinds.current.length) {
        setDoneKinds(sentKinds.current)
        sentKinds.current = []
        setNotice('done')
      }
      const shared = sentShared.current
      sentShared.current = []
      onIdleRef.current(shared)
    }
    void getQueue().then(async q => {
      if (!alive) return
      unsubscribe = q.subscribe(setSnap)
      if (await q.load()) {
        setNotice('resumed')
        void q.drain(true)
      }
    })
    return () => {
      alive = false
      unsubscribe()
      handlers.onSent = handlers.onIdle = undefined
    }
  }, [])

  // Notices fade by themselves.
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), notice === 'done' ? 2200 : 3500)
    return () => window.clearTimeout(timer)
  }, [notice])

  // Coming back to the page, getting the network back: carry on.
  useEffect(() => {
    let hiddenAt = 0
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now()
        return
      }
      const long = hiddenAt > 0 && Date.now() - hiddenAt > HIDDEN_LONG_MS
      hiddenAt = 0
      void getQueue().then(q => (long ? q.wake() : void q.drain(true)))
    }
    // network back: cut short any wait between retries and go now
    const onOnline = () => void getQueue().then(q => q.wake())
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) void getQueue().then(q => q.wake()) }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('online', onOnline)
    window.addEventListener('pageshow', onShow)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('pageshow', onShow)
    }
  }, [])

  const busy = snap.pending.length > 0

  // Keep the screen on while sending: auto-lock would freeze the page and stop the upload.
  useEffect(() => {
    if (!busy || !('wakeLock' in navigator)) return
    let alive = true
    let sentinel: WakeLockSentinel | null = null
    const acquire = async () => {
      if (document.visibilityState !== 'visible' || (sentinel && !sentinel.released)) return
      try {
        const next = await navigator.wakeLock.request('screen')
        if (alive) sentinel = next
        else void next.release()
      } catch {
        // low power mode, not allowed: the upload still resumes when the page comes back
      }
    }
    void acquire()
    document.addEventListener('visibilitychange', acquire)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', acquire)
      void sentinel?.release().catch(() => {})
    }
  }, [busy])

  // Only a queue kept in memory is lost with the page: then the browser asks before closing.
  useEffect(() => {
    if (!busy || snap.persistent) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [busy, snap.persistent])

  const same = (rec: StoredUpload) => rec.code === session.code && rec.name === session.name

  // Drop the local cards the feed now shows itself (or that waited too long).
  const settle = useCallback((feedIds: Set<string>) => {
    setLanded(prev => {
      const next = prev.filter(l => !feedIds.has(l.driveId) && Date.now() - l.at < LANDED_MAX_MS)
      return next.length === prev.length ? prev : next
    })
  }, [])

  return {
    pending: snap.pending,
    busy,
    progress: snap.progress,
    stalled: snap.stalled,
    failedCount: snap.failed,
    persistent: snap.persistent,
    notice,
    doneKinds,
    landed,
    // photos picked on this phone by this guest, still waiting for "who can see it?"
    drafts: snap.drafts.filter(same),

    // Saved one at a time (each photo is read into memory once), compressed while the guest decides.
    async pick(files: File[]) {
      const q = await getQueue()
      for (const file of files) {
        try {
          const rec = await q.addDraft(session.code, session.name, file)
          q.prepareEarly(rec.id)
        } catch {
          // unreadable file: skip it, the others still go
        }
      }
    },
    async publish(ids: string[], visibility: Visibility) {
      await (await getQueue()).publish(ids, visibilityExtra(visibility))
    },
    async discard(ids: string[]) {
      await (await getQueue()).discard(ids)
    },
    async add(kind: StoredKind, blob: Blob, fileName: string, extra: Record<string, unknown>) {
      await (await getQueue()).add(session.code, session.name, kind, blob, fileName, extra)
    },
    retryFailed: () => void getQueue().then(q => q.retryFailed()),
    retryNow: () => void getQueue().then(q => q.wake()), // stops a retry wait, resumes now
    settle,
  }
}
