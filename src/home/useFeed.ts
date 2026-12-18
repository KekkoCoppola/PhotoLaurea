import { useCallback, useEffect, useRef, useState } from 'react'
import { callApi } from '../api/client'
import type { GalleryItem } from './items'
import { reactions, type ReactionMap } from './reactions'

export type FeedItem = GalleryItem
export type FeedUser = {
  name: string
  avatarId: string | null
  avatarPreset?: string | null // one of the site avatars; wins over avatarId
  count: number
  lastUpload: string
  recent: FeedItem[]
  items?: FeedItem[] // every shared item, newest first: the album opens from these at once
}

type FeedState = { users: FeedUser[]; status: 'loading' | 'ready' | 'error'; fetchedAt: number }

type FeedAnswer = { users?: FeedUser[]; version?: string; unchanged?: boolean; pending?: boolean; reactions?: ReactionMap }

const POLL_MS = 10_000
const PENDING_RETRY_MS = 3000 // Drive does not list a just-uploaded file yet: ask again soon
const PENDING_TRIES = 5

// Everyone's items. Checks every 10s while the app is on screen and when it comes back; the
// phone sends the version it has, so when nothing changed the answer is tiny and nothing re-renders.
// refresh(true, ids) after an upload skips the server cache, so the new items show up at once.
export function useFeed(code: string, name: string) {
  const [state, setState] = useState<FeedState>({ users: [], status: 'loading', fetchedAt: 0 })
  const inFlight = useRef(false)
  const freshAfter = useRef(false) // a fresh refresh asked while another one was running
  const version = useRef('')
  const expect = useRef(new Set<string>()) // uploaded ids the feed must show
  const pendingTries = useRef(0)
  const retryTimer = useRef(0)
  const retryRef = useRef<() => void>(() => {})

  const refresh = useCallback(async (fresh = false, uploaded: string[] = []): Promise<void> => {
    uploaded.forEach(id => expect.current.add(id))
    if (uploaded.length) pendingTries.current = 0
    if (inFlight.current) {
      if (fresh) freshAfter.current = true
      return
    }
    inFlight.current = true
    window.clearTimeout(retryTimer.current)
    let retry = false
    try {
      let wantFresh = fresh
      do {
        freshAfter.current = false
        try {
          const ids = [...expect.current]
          const askedAt = Date.now()
          const data = await callApi<FeedAnswer>(
            'feed',
            wantFresh ? { code, name, fresh: true, expect: ids } : { code, since: version.current },
          )
          if (!data.unchanged && data.users) {
            const users = data.users
            version.current = data.version ?? ''
            reactions.setPeople(users)
            reactions.applyServer(data.reactions, askedAt)
            setState({ users, status: 'ready', fetchedAt: Date.now() })
          }
          retry = Boolean(data.pending) && ids.length > 0 && ++pendingTries.current < PENDING_TRIES
          if (!data.pending) ids.forEach(id => expect.current.delete(id))
        } catch {
          // keep what is on screen; only an empty first load shows the error
          setState(prev => (prev.status === 'ready' ? prev : { ...prev, status: 'error' }))
        }
        wantFresh = freshAfter.current
      } while (wantFresh)
    } finally {
      inFlight.current = false
    }
    if (retry) retryTimer.current = window.setTimeout(() => retryRef.current(), PENDING_RETRY_MS)
    else if (pendingTries.current >= PENDING_TRIES) expect.current.clear()
  }, [code, name])

  useEffect(() => { retryRef.current = () => void refresh(true) }, [refresh])

  useEffect(() => {
    // refresh() sets state only after the network answers.
    // oxlint-disable-next-line react/set-state-in-effect
    void refresh()
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh()
    }, POLL_MS)
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(timer)
      window.clearTimeout(retryTimer.current)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refresh])

  return { ...state, refresh }
}
