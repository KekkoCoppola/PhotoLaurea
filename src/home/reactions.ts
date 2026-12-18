import { useSyncExternalStore } from 'react'
import { ApiError, callApi } from '../api/client'

// Brindisi and Impronta, as the backend keeps them: { b: [names], i: [{ n, x, y }] } per item id.
export type RawReactions = { b?: string[]; i?: { n: string; x: number; y: number }[] }
export type ReactionMap = Record<string, RawReactions>

export type Mark = { name: string; x: number; y: number; mine: boolean; avatarId: string | null; avatarPreset: string | null }
export type ReactionView = { toasts: number; mine: boolean; who: string[]; marks: Mark[] }

type Person = { name: string; avatarId: string | null; avatarPreset?: string | null }
// What this phone changed and the server has not confirmed yet (undefined = untouched).
type Override = { b?: boolean; i?: { x: number; y: number } | null }

const key = (name: string) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('it')

const RETRY_MS = [2000, 4000, 8000, 15000, 30000]

export function viewOf(raw: RawReactions | undefined, me: string, over: Override | undefined, people: Map<string, Person>): ReactionView {
  const meKey = key(me)
  let who = [...(raw?.b ?? [])]
  let marks = [...(raw?.i ?? [])]
  if (over?.b !== undefined) {
    who = who.filter(n => key(n) !== meKey)
    if (over.b) who.push(people.get(meKey)?.name ?? me)
  }
  if (over?.i !== undefined) {
    marks = marks.filter(m => key(m.n) !== meKey)
    if (over.i) marks.push({ n: people.get(meKey)?.name ?? me, x: over.i.x, y: over.i.y })
  }
  return {
    toasts: who.length,
    mine: who.some(n => key(n) === meKey),
    who,
    marks: marks.map(m => {
      const p = people.get(key(m.n))
      return { name: m.n, x: m.x, y: m.y, mine: key(m.n) === meKey, avatarId: p?.avatarId ?? null, avatarPreset: p?.avatarPreset ?? null }
    }),
  }
}

type Job = { id: string; tipo: 'brindisi' | '-brindisi' | 'impronta' | '-impronta'; x?: number; y?: number }

export function createReactionStore() {
  let server: ReactionMap = {}
  const overrides = new Map<string, Override>()
  const confirmedAt = new Map<string, number>() // a feed asked before this must not undo the answer
  const people = new Map<string, Person>()
  const views = new Map<string, ReactionView>()
  const listeners = new Set<() => void>()
  let code = ''
  let me = ''
  let self: Person | null = null // this phone's guest: has an avatar even before uploading anything
  const queue: Job[] = []
  let running: Promise<void> | null = null

  const changed = () => {
    views.clear()
    listeners.forEach(l => l())
  }

  const override = (id: string, part: Override) => {
    overrides.set(id, { ...overrides.get(id), ...part })
    changed()
  }

  const fieldOf = (j: Job) => (j.tipo.endsWith('brindisi') ? 'b' : 'i')

  const settle = (id: string, field: 'b' | 'i') => {
    // Another job for the same field still waits: its override stays.
    if (queue.some(j => j.id === id && fieldOf(j) === field)) return
    const o = overrides.get(id)
    if (!o) return
    const rest = { ...o }
    delete rest[field]
    if (Object.keys(rest).length) overrides.set(id, rest)
    else overrides.delete(id)
  }

  async function run() {
    let tries = 0
    while (queue.length) {
      const job = queue[0]
      try {
        const payload: Record<string, unknown> = { code, name: me, id: job.id, tipo: job.tipo }
        if (job.x !== undefined) { payload.x = job.x; payload.y = job.y }
        const res = await callApi<{ id: string; reactions: RawReactions }>('react', payload)
        queue.shift()
        tries = 0
        server = { ...server, [job.id]: res.reactions }
        confirmedAt.set(job.id, Date.now())
        settle(job.id, fieldOf(job))
        changed()
      } catch (err) {
        if (err instanceof ApiError) {
          queue.shift()
          tries = 0
          settle(job.id, fieldOf(job))
          changed()
        } else {
          await new Promise(r => setTimeout(r, RETRY_MS[Math.min(tries++, RETRY_MS.length - 1)]))
        }
      }
    }
  }

  const send = (job: Job) => {
    queue.push(job)
    if (!running) running = run().finally(() => { running = null })
  }

  return {
    subscribe(l: () => void) {
      listeners.add(l)
      return () => { listeners.delete(l) }
    },
    setSession(c: string, name: string, avatar?: { avatarId?: string | null; avatarPreset?: string | null }) {
      code = c
      me = name
      self = { name, avatarId: avatar?.avatarId ?? null, avatarPreset: avatar?.avatarPreset ?? null }
    },
    setPeople(list: Person[]) {
      people.clear()
      if (self) people.set(key(self.name), self)
      list.forEach(p => people.set(key(p.name), p))
      changed()
    },
    // requestedAt: when the request that brought this map left (older than a confirmation = stale there).
    applyServer(map: ReactionMap | undefined, requestedAt: number) {
      if (!map) return
      const next: ReactionMap = { ...map }
      confirmedAt.forEach((at, id) => {
        if (at > requestedAt) {
          if (server[id]) next[id] = server[id]
          else delete next[id]
        }
      })
      server = next
      changed()
    },
    view(id: string): ReactionView {
      let v = views.get(id)
      if (!v) {
        v = viewOf(server[id], me, overrides.get(id), people)
        views.set(id, v)
      }
      return v
    },
    setToast(id: string, on: boolean) {
      override(id, { b: on })
      send({ id, tipo: on ? 'brindisi' : '-brindisi' })
    },
    mark(id: string, x: number, y: number) {
      const at = { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 }
      override(id, { i: at })
      send({ id, tipo: 'impronta', ...at })
    },
    unmark(id: string) {
      override(id, { i: null })
      send({ id, tipo: '-impronta' })
    },
    idle: () => running ?? Promise.resolve(),
  }
}

export const reactions = createReactionStore()

export function useReactions(id: string): ReactionView {
  return useSyncExternalStore(reactions.subscribe, () => reactions.view(id))
}

// Haptics where the browser has them (Android); iPhone Safari has none, the animation stays.
export function buzz(pattern: number | number[]) {
  try {
    navigator.vibrate?.(pattern)
  } catch {
    // not allowed: nothing to do
  }
}
