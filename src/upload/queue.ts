// The upload engine: sends what is in the store, one upload at a time, and never gives up on
// a photo because of the network. While one file is being sent, the next one is already
// compressed and has its Drive session, so the gaps between photos disappear.
// iOS stops a page in the background: nothing can upload then. So every step is saved first,
// and the queue picks up where it was when the page comes back (load, visible, online).

import { ApiError } from '../api/client'
import type { Photo } from './compress'
import { takenDayOf } from './takenDay'
import { detach, type StoredKind, type StoredUpload, type UploadStore } from './store'
import { UploadError, type UploadOptions } from './resumable'

export type PendingView = { id: string; kind: StoredKind; blob: Blob; extra: Record<string, unknown>; sent: number; size: number; sending: boolean }

export type QueueSnapshot = {
  pending: PendingView[] // published, still to send (in order)
  failed: number // refused for good: wait for "Riprova"
  drafts: StoredUpload[] // picked but never published (page closed on the question)
  progress: number // 0..1 over the current batch
  stalled: boolean // network trouble: retrying by itself
  persistent: boolean // false: the queue lives in memory only
}

export type QueueDeps = {
  store: UploadStore
  prepare: (rec: StoredUpload) => Promise<Photo>
  startSession: (rec: StoredUpload) => Promise<string>
  upload: (url: string, blob: Blob, opts: Pick<UploadOptions, 'resume' | 'signal' | 'onProgress' | 'onRetry'>) => Promise<{ id: string }>
  onSent?: (rec: StoredUpload, driveId: string) => void
  onIdle?: () => void // a batch has been fully sent
  lock?: (steal: boolean, work: () => Promise<void>, onLost: () => void) => Promise<boolean>
  sleep?: (ms: number) => Promise<void>
  retryMs?: number
}

const WAKE_DELAY_MS = 1000 // iOS 18: requests started right on visibilitychange can fail
const SLOW_AFTER_FAILURES = 2 // then the page says "Rete lenta" while it keeps trying
const RETRY_MS = 15_000

class Gone extends Error {} // the record was removed meanwhile (draft discarded)

// Refusals that will not change by trying again. Everything else is the network or a busy server.
function isPermanent(err: unknown): boolean {
  if (err instanceof ApiError) return ['BAD_REQUEST', 'BAD_CODE', 'BAD_NAME', 'FORBIDDEN'].includes(err.code)
  return err instanceof UploadError && err.code === 'FAILED' && /^HTTP 4/.test(err.message)
}

// One tab sends at a time (two tabs must not open two sessions for one photo). A tab the guest
// is looking at takes over from one left in the background.
export const browserLock: NonNullable<QueueDeps['lock']> = (steal, work, onLost) => {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
  if (!locks) return work().then(() => true)
  return new Promise(resolve => {
    locks
      .request('photolaurea-upload', steal ? { steal: true } : { ifAvailable: true }, async lock => {
        if (!lock) return resolve(false)
        try {
          await work()
        } finally {
          resolve(true)
        }
      })
      .catch(() => onLost())
  })
}

export class UploadQueue {
  private recs = new Map<string, StoredUpload>()
  private sent = new Map<string, number>()
  private compressing = new Map<string, Promise<StoredUpload>>()
  private minting = new Map<string, Promise<StoredUpload>>()
  private freshSession = new Set<string>() // session opened in this page and never tried yet
  private sendingId: string | null = null
  private ctrl: AbortController | null = null
  private running = false
  private lost = false
  private stalled = false // the loop stopped on network trouble: a timer or a wake restarts it
  private slow = false // requests failing, still retrying inside the upload
  private batchDone = 0 // bytes sent in this batch, for the progress bar
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private listeners = new Set<(s: QueueSnapshot) => void>()
  private deps: QueueDeps

  constructor(deps: QueueDeps) {
    this.deps = deps
  }

  subscribe(fn: (s: QueueSnapshot) => void): () => void {
    this.listeners.add(fn)
    fn(this.snapshot())
    return () => { this.listeners.delete(fn) }
  }

  snapshot(): QueueSnapshot {
    const all = [...this.recs.values()].sort((a, b) => a.createdAt - b.createdAt)
    const pending = all.filter(r => r.published && !r.failed).map(r => ({
      id: r.id, kind: r.kind, blob: r.blob, extra: r.extra,
      sent: this.sent.get(r.id) ?? 0, size: r.blob.size || 1, sending: r.id === this.sendingId,
    }))
    const total = this.batchDone + pending.reduce((s, p) => s + p.size, 0)
    const done = this.batchDone + pending.reduce((s, p) => s + Math.min(p.sent, p.size), 0)
    return {
      pending,
      failed: all.filter(r => r.published && r.failed).length,
      drafts: all.filter(r => !r.published),
      progress: total ? done / total : 0,
      stalled: this.stalled || this.slow,
      persistent: this.deps.store.persistent,
    }
  }

  private emit() {
    const s = this.snapshot()
    for (const fn of this.listeners) fn(s)
  }

  // What the store holds from earlier visits. Returns how many were waiting to be sent.
  async load(): Promise<number> {
    for (const rec of await this.deps.store.all()) this.recs.set(rec.id, rec)
    this.emit()
    return this.pending().length
  }

  // Saved before anything else happens (before the "who can see it?" question even opens).
  async addDraft(code: string, name: string, file: File): Promise<StoredUpload> {
    // read from the original: compression drops the EXIF, and the stored copy loses lastModified
    const takenDay = await takenDayOf(file).catch(() => null)
    const rec: StoredUpload = {
      id: newId(), code, name, kind: 'media', fileName: file.name || 'foto.jpg',
      blob: await detach(file), extra: takenDay ? { takenDay } : {}, published: false, compressed: false, createdAt: Date.now(),
    }
    await this.deps.store.put(rec)
    this.recs.set(rec.id, rec)
    this.emit()
    return rec
  }

  // Compress while the guest is still choosing who can see it.
  prepareEarly(id: string) {
    void this.compress(id).catch(() => {})
  }

  async publish(ids: string[], extra: Record<string, unknown>) {
    for (const id of ids) {
      const rec = this.recs.get(id)
      if (rec) await this.save(id, { published: true, extra: { ...rec.extra, ...extra } }).catch(() => {})
    }
    this.emit()
    void this.drain(true)
  }

  async discard(ids: string[]) {
    for (const id of ids) {
      await this.deps.store.remove(id)
      this.recs.delete(id)
    }
    this.emit()
  }

  // Messages and voice notes: published right away.
  async add(code: string, name: string, kind: StoredKind, blob: Blob, fileName: string, extra: Record<string, unknown>) {
    const rec: StoredUpload = {
      id: newId(), code, name, kind, fileName, blob, extra, published: true, compressed: true, createdAt: Date.now(),
    }
    await this.deps.store.put(rec)
    this.recs.set(rec.id, rec)
    this.emit()
    void this.drain(true)
  }

  async retryFailed() {
    for (const rec of [...this.recs.values()]) {
      if (rec.failed) await this.save(rec.id, { failed: false }).catch(() => {})
    }
    this.emit()
    void this.drain(true)
  }

  // The page is back after being hidden a while: an upload in flight is probably dead.
  wake() {
    if (this.ctrl) this.ctrl.abort()
    else setTimeout(() => void this.drain(true), WAKE_DELAY_MS)
  }

  async drain(foreground = false): Promise<void> {
    if (this.running || !this.pending().length) return
    this.running = true
    this.lost = false
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.retryTimer = null
    const lock = this.deps.lock ?? (async (_s, work) => { await work(); return true })
    try {
      const got = await lock(foreground, () => this.work(), () => {
        this.lost = true
        this.ctrl?.abort()
      })
      if (!got) this.scheduleRetry() // another tab is sending: look again later
    } finally {
      this.running = false
    }
  }

  private async work() {
    this.stalled = false
    this.emit()
    while (!this.lost && !this.stalled && this.pending().length) await this.loop()
    if (!this.pending().length) {
      this.batchDone = 0
      this.emit()
      this.deps.onIdle?.()
    }
  }

  private pending() {
    return [...this.recs.values()].filter(r => r.published && !r.failed).sort((a, b) => a.createdAt - b.createdAt)
  }

  private scheduleRetry() {
    if (this.retryTimer) return
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      void this.drain()
    }, this.deps.retryMs ?? RETRY_MS)
  }

  private async save(id: string, change: Partial<StoredUpload>): Promise<StoredUpload> {
    const next = await this.deps.store.patch(id, change)
    if (!next) {
      this.recs.delete(id)
      throw new Gone()
    }
    this.recs.set(id, next)
    return next
  }

  private compress(id: string): Promise<StoredUpload> {
    const rec = this.recs.get(id)
    if (!rec) return Promise.reject(new Gone())
    if (rec.compressed) return Promise.resolve(rec)
    let p = this.compressing.get(id)
    if (!p) {
      p = (async () => {
        const photo = await this.deps.prepare(rec)
        return this.save(id, { blob: photo.blob, fileName: photo.fileName, compressed: true })
      })().finally(() => this.compressing.delete(id))
      this.compressing.set(id, p)
    }
    return p
  }

  // Compressed, then a Drive session for exactly those bytes, saved before the first PUT.
  private mint(id: string): Promise<StoredUpload> {
    let p = this.minting.get(id)
    if (!p) {
      p = (async () => {
        const rec = await this.compress(id)
        if (rec.uploadUrl) return rec
        const url = await this.deps.startSession(rec)
        this.freshSession.add(id)
        return this.save(id, { uploadUrl: url })
      })().finally(() => this.minting.delete(id))
      this.minting.set(id, p)
    }
    return p
  }

  private async loop() {
    const [cur, next] = this.pending()
    if (next) void this.mint(next.id).catch(() => {}) // overlap: ready before its turn
    try {
      const rec = await this.mint(cur.id)
      const resume = !this.freshSession.delete(rec.id)
      this.sendingId = rec.id
      this.ctrl = new AbortController()
      this.emit()
      const { id: driveId } = await this.deps.upload(rec.uploadUrl!, rec.blob, {
        resume,
        signal: this.ctrl.signal,
        onProgress: n => {
          this.sent.set(rec.id, n)
          this.slow = false
          this.emit()
        },
        onRetry: failures => {
          if (failures < SLOW_AFTER_FAILURES || this.slow) return
          this.slow = true
          this.emit()
        },
      })
      await this.deps.store.remove(rec.id)
      this.recs.delete(rec.id)
      this.sent.delete(rec.id)
      this.batchDone += rec.blob.size || 1
      this.deps.onSent?.(rec, driveId)
    } catch (err) {
      if (err instanceof Gone) return
      if (err instanceof UploadError && err.code === 'SESSION_EXPIRED') {
        await this.save(cur.id, { uploadUrl: undefined }).catch(() => {})
      } else if (err instanceof UploadError && err.code === 'ABORTED') {
        await (this.deps.sleep ?? defaultSleep)(WAKE_DELAY_MS)
      } else if (isPermanent(err)) {
        await this.save(cur.id, { failed: true, uploadUrl: undefined }).catch(() => {})
      } else {
        this.stalled = true // the store keeps everything: try again soon, or on the next wake
        this.scheduleRetry()
      }
    } finally {
      this.slow = false
      this.sendingId = null
      this.ctrl = null
      this.sent.delete(cur.id)
      this.emit()
    }
  }
}

const defaultSleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

function newId() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`
}
