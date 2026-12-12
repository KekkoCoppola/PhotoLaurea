// The upload queue kept on the phone (IndexedDB), so a photo survives the page being closed,
// frozen or killed by iOS. Each record is saved before the next step needs it:
//   picked -> saved (draft) -> published -> compressed -> session URL saved -> sent (removed).
// A record leaves the store only when Drive confirms it, or when the guest discards a draft.

export type StoredKind = 'media' | 'text' | 'voice'

export type StoredUpload = {
  id: string
  code: string // event code and guest name it is sent as (the guest may log out meanwhile)
  name: string
  kind: StoredKind
  fileName: string
  blob: Blob
  extra: Record<string, unknown> // kind-specific fields: text, durationMs, visibility
  published: boolean // false = draft: picked, still waiting for "who can see it?"
  compressed: boolean // blob is final: its size is what the Drive session expects
  uploadUrl?: string // Drive resumable session, saved before the first byte is sent
  failed?: boolean // refused for good (not a network problem): waits for "Riprova"
  createdAt: number
}

export interface UploadStore {
  persistent: boolean // false: kept in memory only (private browsing, storage broken)
  all(): Promise<StoredUpload[]>
  put(rec: StoredUpload): Promise<void>
  patch(id: string, change: Partial<StoredUpload>): Promise<StoredUpload | null>
  remove(id: string): Promise<void>
}

export function memoryStore(): UploadStore {
  const map = new Map<string, StoredUpload>()
  return {
    persistent: false,
    all: async () => [...map.values()].sort((a, b) => a.createdAt - b.createdAt),
    put: async rec => { map.set(rec.id, rec) },
    patch: async (id, change) => {
      const rec = map.get(id)
      if (!rec) return null
      const next = { ...rec, ...change }
      map.set(id, next)
      return next
    },
    remove: async id => { map.delete(id) },
  }
}

const DB_NAME = 'photolaurea-uploads'
const STORE = 'items'

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(new Error('blocked'))
  })
}

// Resolves when the transaction is committed, not just the request: only then is it on disk.
function run<T>(db: IDBDatabase, mode: IDBTransactionMode, body: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode)
    let result: T | undefined
    const req = body(tx.objectStore(STORE))
    if (req) req.onsuccess = () => { result = req.result }
    tx.oncomplete = () => resolve(result)
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error ?? new Error('aborted'))
  })
}

function idbStore(db: IDBDatabase): UploadStore {
  return {
    persistent: true,
    all: async () => {
      const rows = (await run<StoredUpload[]>(db, 'readonly', s => s.getAll())) ?? []
      return rows.sort((a, b) => a.createdAt - b.createdAt)
    },
    put: async rec => { await run(db, 'readwrite', s => s.put(rec)) },
    patch: async (id, change) => {
      let next: StoredUpload | null = null
      await run(db, 'readwrite', s => {
        const get = s.get(id)
        get.onsuccess = () => {
          if (!get.result) return
          next = { ...(get.result as StoredUpload), ...change }
          s.put(next)
        }
      })
      return next
    },
    remove: async id => { await run(db, 'readwrite', s => s.delete(id)) },
  }
}

// IndexedDB when it works (a test write included: some Safari modes refuse Blobs),
// otherwise memory, and the page says so.
export async function openUploadStore(): Promise<UploadStore> {
  try {
    if (typeof indexedDB === 'undefined') return memoryStore()
    const db = await openDb()
    const store = idbStore(db)
    await run(db, 'readwrite', s => s.put({ id: 'probe', blob: new Blob(['x']) }))
    await store.remove('probe')
    // Best effort: lets Safari keep the queue under storage pressure. Often refused in a tab.
    void navigator.storage?.persist?.().catch(() => {})
    return store
  } catch {
    return memoryStore()
  }
}

// Copies a picked File into a plain Blob: iOS can make an input's File unreadable after a
// minute or two, and storing such a File in IndexedDB has crashed Safari (WebKit 292142).
export async function detach(file: Blob): Promise<Blob> {
  return new Blob([await file.arrayBuffer()], { type: file.type })
}
