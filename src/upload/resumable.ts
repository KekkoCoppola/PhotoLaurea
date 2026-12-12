// Chunked upload to a Google Drive resumable session URL, with resume on failure.
// Protocol: https://developers.google.com/drive/api/guides/manage-uploads#resumable

export const DEFAULT_CHUNK_SIZE = 8 * 1024 * 1024 // multiple of 256 KiB
const MIN_THROUGHPUT_BYTES_PER_MS = 50 // 50 KB/s: below this a chunk request counts as stalled
const MAX_BACKOFF_MS = 30_000

export type UploadOptions = {
  chunkSize?: number
  maxRetries?: number
  timeoutMs?: number
  onProgress?: (sent: number, total: number) => void
  onRetry?: (failures: number) => void // a request failed and will be tried again
  // The session may already hold bytes (sent before the page was closed): ask Drive first.
  resume?: boolean
  signal?: AbortSignal // stops the upload: rejects with UploadError('ABORTED')
  fetchImpl?: typeof fetch // tests; the browser default is XHR, which reports upload progress
  sleep?: (ms: number) => Promise<void>
}

export class UploadError extends Error {
  code: 'SESSION_EXPIRED' | 'FAILED' | 'ABORTED'
  constructor(code: 'SESSION_EXPIRED' | 'FAILED' | 'ABORTED', message?: string) {
    super(message ?? code)
    this.name = 'UploadError'
    this.code = code
  }
}

const defaultSleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

// "bytes=0-N" -> N + 1. Browsers often cannot read Range: Drive does not always list it in
// Access-Control-Expose-Headers. Then we fall back to what we know (see the 308 branch).
function parseRange(range: string | null): number | null {
  const m = range?.match(/bytes=0-(\d+)/)
  return m ? Number(m[1]) + 1 : null
}

type Reply = { status: number; range: string | null; json: () => Promise<{ id: string }> }
type Put = (headers: Record<string, string>, body: Blob | undefined, signal: AbortSignal, onSent: (n: number) => void) => Promise<Reply>

const fetchPut = (url: string, fetchImpl: typeof fetch): Put => async (headers, body, signal) => {
  const res = await fetchImpl(url, { method: 'PUT', headers, body, signal })
  return { status: res.status, range: res.headers.get('Range'), json: () => res.json() as Promise<{ id: string }> }
}

// XHR, not fetch: fetch cannot report upload progress, and a photo is usually a single chunk.
const xhrPut = (url: string): Put => (headers, body, signal, onSent) =>
  new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', url)
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v)
    xhr.upload.onprogress = e => onSent(e.loaded)
    xhr.onload = () => resolve({
      status: xhr.status,
      range: xhr.getResponseHeader('Range'),
      json: async () => JSON.parse(xhr.responseText) as { id: string },
    })
    xhr.onerror = () => reject(new TypeError('Network error'))
    xhr.onabort = () => reject(new DOMException('aborted', 'AbortError'))
    if (signal.aborted) return reject(new DOMException('aborted', 'AbortError'))
    signal.addEventListener('abort', () => xhr.abort(), { once: true })
    xhr.send(body ?? null)
  })

export async function uploadResumable(
  uploadUrl: string,
  file: Blob,
  opts: UploadOptions = {},
): Promise<{ id: string }> {
  const {
    chunkSize = DEFAULT_CHUNK_SIZE,
    maxRetries = 8,
    timeoutMs = Math.max(60_000, chunkSize / MIN_THROUGHPUT_BYTES_PER_MS),
    onProgress,
    onRetry,
    resume = false,
    signal,
    fetchImpl,
    sleep = defaultSleep,
  } = opts
  const send = fetchImpl ? fetchPut(uploadUrl, fetchImpl) : xhrPut(uploadUrl)
  const total = file.size
  let offset = 0 // next byte to send = last offset Drive confirmed
  let sentEnd = 0 // end (exclusive) of the chunk in flight
  let failures = 0 // consecutive attempts without progress
  let askStatus = resume

  const stopIfAborted = () => {
    if (signal?.aborted) throw new UploadError('ABORTED')
  }

  async function put(headers: Record<string, string>, body?: Blob): Promise<Reply | null> {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), timeoutMs)
    const stop = () => ctrl.abort()
    signal?.addEventListener('abort', stop, { once: true })
    const base = offset
    try {
      return await send(headers, body, ctrl.signal, n => onProgress?.(Math.min(base + n, total), total))
    } catch {
      return null // network error or timeout
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
    }
  }

  for (;;) {
    stopIfAborted()
    const statusQuery = askStatus || total === 0 || offset >= total
    const confirmedBefore = offset
    let res: Reply | null
    if (statusQuery) {
      res = await put({ 'Content-Range': `bytes */${total}` })
    } else {
      sentEnd = Math.min(offset + chunkSize, total)
      res = await put({ 'Content-Range': `bytes ${offset}-${sentEnd - 1}/${total}` }, file.slice(offset, sentEnd))
    }
    stopIfAborted()

    if (res && (res.status === 200 || res.status === 201)) {
      onProgress?.(total, total)
      const body = await res.json()
      return { id: body.id }
    }
    if (res && res.status === 404) throw new UploadError('SESSION_EXPIRED')
    if (res && res.status === 410) throw new UploadError('SESSION_EXPIRED')

    let retryWithStatus = true
    if (res && res.status === 308 && total > 0) {
      // Range unreadable: after a chunk PUT the chunk was accepted -> sentEnd;
      // after a status query keep the last confirmed offset. Drive tolerates
      // re-sent bytes it already has (verified 2026-11-16), so this is safe.
      offset = parseRange(res.range) ?? (statusQuery ? offset : sentEnd)
      askStatus = false
      onProgress?.(offset, total)
      if (offset > confirmedBefore) {
        failures = 0
        continue
      }
      // the opening status query of a resume is not a failure: send from offset
      if (statusQuery && failures === 0) continue
      retryWithStatus = false // no progress: count it, then resend from offset
    } else if (res && res.status !== 308 && res.status < 500 && res.status !== 429) {
      throw new UploadError('FAILED', `HTTP ${res.status}`)
    }

    // network error, timeout, 5xx, 429, or a 308 without progress
    failures++
    if (failures > maxRetries) throw new UploadError('FAILED')
    onRetry?.(failures)
    // the wait ends early on abort: "Riprova ora" or the network coming back must not wait 30s
    await Promise.race([
      sleep(Math.min(1000 * 2 ** (failures - 1), MAX_BACKOFF_MS)),
      new Promise<void>(resolve => signal?.addEventListener('abort', () => resolve(), { once: true })),
    ])
    askStatus = retryWithStatus
  }
}
