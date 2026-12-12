import { useCallback, useEffect, useRef, useState } from 'react'
import { callApi } from '../api/client'
import type { GalleryItem } from './items'

export type FeedItem = GalleryItem
export type FeedUser = {
  name: string
  avatarId: string | null
  avatarPreset?: string | null // one of the site avatars; wins over avatarId
  count: number
  lastUpload: string
  recent: FeedItem[]
}

type FeedState = { users: FeedUser[]; status: 'loading' | 'ready' | 'error'; fetchedAt: number }

const POLL_MS = 30_000

// Everyone's latest photos. Refreshes every 30s while the app is on screen and when it comes back.
// refresh(true) after an upload skips the server cache, so the new photo shows up at once.
export function useFeed(code: string, name: string) {
  const [state, setState] = useState<FeedState>({ users: [], status: 'loading', fetchedAt: 0 })
  const inFlight = useRef(false)
  const freshAfter = useRef(false) // a fresh refresh asked while another one was running

  const refresh = useCallback(async (fresh = false): Promise<void> => {
    if (inFlight.current) {
      if (fresh) freshAfter.current = true
      return
    }
    inFlight.current = true
    try {
      let wantFresh = fresh
      do {
        freshAfter.current = false
        try {
          const data = await callApi<{ users: FeedUser[] }>('feed', wantFresh ? { code, name, fresh: true } : { code })
          setState({ users: data.users, status: 'ready', fetchedAt: Date.now() })
        } catch {
          // keep what is on screen; only an empty first load shows the error
          setState(prev => (prev.status === 'ready' ? prev : { ...prev, status: 'error' }))
        }
        wantFresh = freshAfter.current
      } while (wantFresh)
    } finally {
      inFlight.current = false
    }
  }, [code, name])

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
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refresh])

  return { ...state, refresh }
}
