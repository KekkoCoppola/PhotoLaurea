import { useSyncExternalStore } from 'react'
import { ApiError, callApi } from '../api/client'

// Brindisi, as the backend keeps them: { b: [names] } per item id.
export type RawReactions = { b?: string[] }
export type ReactionMap = Record<string, RawReactions>

export type ReactionView = { toasts: number; mine: boolean; who: string[] }

const key = (name: string) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('it')

const RETRY_MS = [2000, 4000, 8000, 15000, 30000]

// over: what this phone changed and the server has not confirmed yet (undefined = untouched).
export function viewOf(raw: RawReactions | undefined, me: string, over?: boolean): ReactionView {
  const meKey = key(me)
  let who = [...(raw?.b ?? [])]
  if (over !== undefined && over !== who.some(n => key(n) === meKey)) {
    who = over ? [...who, me] : who.filter(n => key(n) !== meKey)
  }
  return { toasts: who.length, mine: who.some(n => key(n) === meKey), who }
}

type Job = { id: string; tipo: 'brindisi' | '-brindisi' }

export function createReactionStore() {
  let server: ReactionMap = {}
  const overrides = new Map<string, boolean>()
  const confirmedAt = new Map<string, number>() // a feed asked before this must not undo the answer
  const views = new Map<string, ReactionView>()
  const listeners = new Set<() => void>()
  let code = ''
  let me = ''
  const queue: Job[] = []
  let running: Promise<void> | null = null

  const changed = () => {
    views.clear()
    listeners.forEach(l => l())
  }

  const settle = (id: string) => {
    if (!queue.some(j => j.id === id)) overrides.delete(id) // another tap still waits: keep showing it
  }

  async function run() {
    let tries = 0
    while (queue.length) {
      const job = queue[0]
      try {
        const res = await callApi<{ id: string; reactions: RawReactions }>('react', { code, name: me, id: job.id, tipo: job.tipo })
        queue.shift()
        tries = 0
        server = { ...server, [job.id]: res.reactions }
        confirmedAt.set(job.id, Date.now())
        settle(job.id)
        changed()
      } catch (err) {
        if (err instanceof ApiError) {
          queue.shift()
          tries = 0
          settle(job.id)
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
    setSession(c: string, name: string) {
      code = c
      me = name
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
        v = viewOf(server[id], me, overrides.get(id))
        views.set(id, v)
      }
      return v
    },
    setToast(id: string, on: boolean) {
      overrides.set(id, on)
      changed()
      send({ id, tipo: on ? 'brindisi' : '-brindisi' })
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
