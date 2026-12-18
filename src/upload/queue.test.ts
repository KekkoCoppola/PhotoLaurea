import { describe, expect, test, vi } from 'vitest'
import { ApiError } from '../api/client'
import { UploadQueue, type QueueDeps } from './queue'
import { UploadError } from './resumable'
import { memoryStore, type StoredUpload, type UploadStore } from './store'

const photo = (name = 'IMG_1.HEIC', size = 5000) => new File([new Uint8Array(size)], name, { type: 'image/heic' })
const flush = () => new Promise(r => setTimeout(r, 0))

function setup(over: Partial<QueueDeps> = {}, store: UploadStore = memoryStore()) {
  let n = 0
  const deps = {
    store,
    prepare: vi.fn(async (rec: StoredUpload) => ({ blob: new Blob([new Uint8Array(100)], { type: 'image/jpeg' }), fileName: rec.fileName.replace(/\.\w+$/, '.jpg') })),
    startSession: vi.fn(async () => `https://drive/session/${++n}`),
    upload: vi.fn(async (url: string) => ({ id: `drive-${url.split('/').pop()}` })),
    onSent: vi.fn(),
    onIdle: vi.fn(),
    sleep: async () => {},
    retryMs: 60_000,
    ...over,
  }
  return { q: new UploadQueue(deps), deps, store }
}

describe('UploadQueue', () => {
  test('una foto scelta resta bozza finché non si sceglie la visibilità', async () => {
    const { q, deps, store } = setup()
    const rec = await q.addDraft('ABC', 'Mario', photo())
    await flush()
    expect(deps.upload).not.toHaveBeenCalled()
    expect((await store.all())[0]).toMatchObject({ id: rec.id, published: false })
    expect(q.snapshot().drafts).toHaveLength(1)
  })

  test('la bozza tiene il giorno di scatto letto dal file originale', async () => {
    const { q } = setup()
    const file = new File([new Uint8Array(10)], 'w.jpg', { type: 'image/jpeg', lastModified: new Date('2026-12-17T10:00:00Z').getTime() })
    const rec = await q.addDraft('ABC', 'Mario', file)
    expect(rec.extra).toEqual({ takenDay: '2026-12-17' })
  })

  test('pubblicata: compressa, sessione aperta, inviata, tolta dallo store', async () => {
    const { q, deps, store } = setup()
    const rec = await q.addDraft('ABC', 'Mario', photo())
    await q.publish([rec.id], { visibility: 'private' })
    await vi.waitFor(() => expect(deps.onIdle).toHaveBeenCalled())
    expect(vi.mocked(deps.startSession).mock.calls[0][0]).toMatchObject({ fileName: 'IMG_1.jpg', compressed: true, extra: { visibility: 'private' } })
    expect(deps.upload).toHaveBeenCalledWith('https://drive/session/1', expect.any(Blob), expect.objectContaining({ resume: false }))
    expect(deps.onSent).toHaveBeenCalledWith(expect.objectContaining({ id: rec.id }), 'drive-1')
    expect(await store.all()).toEqual([])
  })

  test('scartare una bozza la cancella', async () => {
    const { q, store } = setup()
    const rec = await q.addDraft('ABC', 'Mario', photo())
    await q.discard([rec.id])
    expect(await store.all()).toEqual([])
  })

  test('rete giù: la foto resta salvata con la sessione, poi riparte con resume sulla stessa sessione', async () => {
    const upload = vi.fn()
      .mockRejectedValueOnce(new UploadError('FAILED'))
      .mockResolvedValueOnce({ id: 'ok' })
    const { q, deps, store } = setup({ upload })
    await q.add('ABC', 'Mario', 'text', new Blob(['ciao']), 'messaggio.txt', { text: 'ciao' })
    await vi.waitFor(() => expect(q.snapshot().stalled).toBe(true))
    expect((await store.all())[0].uploadUrl).toBe('https://drive/session/1')

    await q.drain(true)
    expect(upload).toHaveBeenCalledTimes(2)
    expect(upload.mock.calls[1][0]).toBe('https://drive/session/1')
    expect(upload.mock.calls[1][2]).toMatchObject({ resume: true })
    expect(deps.startSession).toHaveBeenCalledTimes(1)
    expect(await store.all()).toEqual([])
  })

  test('pagina riaperta: un nuovo motore sullo stesso store riprende la sessione salvata', async () => {
    const store = memoryStore()
    const first = setup({ upload: vi.fn().mockRejectedValue(new TypeError('Load failed')) }, store)
    await first.q.add('ABC', 'Mario', 'voice', new Blob(['x']), 'nota.m4a', { durationMs: 1000 })
    await vi.waitFor(() => expect(first.q.snapshot().stalled).toBe(true))

    const second = setup({}, store)
    expect(await second.q.load()).toBe(1)
    await second.q.drain()
    expect(second.deps.startSession).not.toHaveBeenCalled()
    expect(second.deps.upload).toHaveBeenCalledWith('https://drive/session/1', expect.any(Blob), expect.objectContaining({ resume: true }))
    expect(await store.all()).toEqual([])
  })

  test('sessione scaduta: ne apre una nuova e rimanda', async () => {
    const upload = vi.fn()
      .mockRejectedValueOnce(new UploadError('SESSION_EXPIRED'))
      .mockResolvedValueOnce({ id: 'ok' })
    const { q, deps } = setup({ upload })
    await q.add('ABC', 'Mario', 'text', new Blob(['ciao']), 'messaggio.txt', {})
    await vi.waitFor(() => expect(deps.onIdle).toHaveBeenCalled())
    expect(deps.startSession).toHaveBeenCalledTimes(2)
    expect(upload.mock.calls[1][0]).toBe('https://drive/session/2')
  })

  test('rifiuto definitivo: resta come non inviata finché non si preme Riprova', async () => {
    const startSession = vi.fn()
      .mockRejectedValueOnce(new ApiError('BAD_REQUEST'))
      .mockResolvedValueOnce('https://drive/session/9')
    const { q, deps } = setup({ startSession })
    await q.add('ABC', 'Mario', 'text', new Blob(['ciao']), 'messaggio.txt', {})
    await vi.waitFor(() => expect(q.snapshot().failed).toBe(1))
    expect(q.snapshot().stalled).toBe(false)

    await q.retryFailed()
    await vi.waitFor(() => expect(deps.onSent).toHaveBeenCalled())
    expect(q.snapshot().failed).toBe(0)
  })

  test('mentre una foto parte, la successiva ha già la sua sessione', async () => {
    let release!: () => void
    const upload = vi.fn()
      .mockImplementationOnce(() => new Promise(r => { release = () => r({ id: 'a' }) }))
      .mockResolvedValue({ id: 'b' })
    const { q, deps } = setup({ upload })
    const a = await q.addDraft('ABC', 'Mario', photo('a.jpg'))
    const b = await q.addDraft('ABC', 'Mario', photo('b.jpg'))
    await q.publish([a.id, b.id], {})
    await vi.waitFor(() => expect(deps.startSession).toHaveBeenCalledTimes(2))
    expect(upload).toHaveBeenCalledTimes(1) // still one upload at a time
    release()
    await vi.waitFor(() => expect(deps.onIdle).toHaveBeenCalled())
    expect(upload).toHaveBeenCalledTimes(2)
  })

  test('wake interrompe un invio appeso e riprova con resume', async () => {
    const upload = vi.fn()
      .mockImplementationOnce((_u: string, _b: Blob, o: { signal: AbortSignal }) => new Promise((_, reject) => {
        o.signal.addEventListener('abort', () => reject(new UploadError('ABORTED')))
      }))
      .mockResolvedValueOnce({ id: 'ok' })
    const { q, deps } = setup({ upload })
    await q.add('ABC', 'Mario', 'text', new Blob(['ciao']), 'messaggio.txt', {})
    await vi.waitFor(() => expect(upload).toHaveBeenCalledTimes(1))
    q.wake()
    await vi.waitFor(() => expect(deps.onSent).toHaveBeenCalled())
    expect(upload.mock.calls[1][2]).toMatchObject({ resume: true })
  })

  test('avanzamento sul lotto intero', async () => {
    let progress!: (n: number) => void
    let release!: () => void
    const upload = vi.fn((_u: string, _b: Blob, o: { onProgress: (n: number) => void }) => {
      progress = o.onProgress
      return new Promise<{ id: string }>(r => { release = () => r({ id: 'x' }) })
    })
    const { q } = setup({ upload: upload as unknown as QueueDeps['upload'] })
    await q.add('ABC', 'Mario', 'text', new Blob([new Uint8Array(100)]), 'a.txt', {})
    await vi.waitFor(() => expect(upload).toHaveBeenCalled())
    progress(50)
    expect(q.snapshot().progress).toBeCloseTo(0.5)
    release()
    await vi.waitFor(() => expect(q.snapshot().pending).toHaveLength(0))
  })

  test('richieste che falliscono: "rete lenta" già mentre l\'invio riprova da solo', async () => {
    let retry!: (n: number) => void
    let progress!: (n: number) => void
    let release!: () => void
    const upload = vi.fn((_u: string, _b: Blob, o: { onRetry: (n: number) => void; onProgress: (n: number) => void }) => {
      retry = o.onRetry
      progress = o.onProgress
      return new Promise<{ id: string }>(r => { release = () => r({ id: 'x' }) })
    })
    const { q } = setup({ upload: upload as unknown as QueueDeps['upload'] })
    await q.add('ABC', 'Mario', 'text', new Blob([new Uint8Array(100)]), 'a.txt', {})
    await vi.waitFor(() => expect(upload).toHaveBeenCalled())
    retry(1)
    expect(q.snapshot().stalled).toBe(false)
    retry(2)
    expect(q.snapshot().stalled).toBe(true)
    progress(40)
    expect(q.snapshot().stalled).toBe(false)
    release()
    await vi.waitFor(() => expect(q.snapshot().pending).toHaveLength(0))
  })
})
