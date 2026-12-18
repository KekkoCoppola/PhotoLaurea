import { useCallback, useEffect, useState } from 'react'
import { callApi } from '../api/client'
import type { GalleryItem } from './items'
import { reactions, type ReactionMap } from './reactions'

export type AlbumItem = GalleryItem

type AlbumState = { items: AlbumItem[]; status: 'loading' | 'ready' | 'error' }

// seed: every shared item of that guest, already in the home feed.
// - Someone else's album: shown straight from the seed, no request (it follows the feed).
// - Your own album: shown from the seed at once, then the album request adds what you hid
//   ("Solo io e Kekko"), which the feed never carries.
// - No seed (older backend, or only hidden items): loads as before.
export function useAlbum(code: string, name: string, viewer: string, own = false, seed?: AlbumItem[]) {
  const fromSeedOnly = !own && seed !== undefined
  const [state, setState] = useState<AlbumState>(() =>
    seed ? { items: seed, status: 'ready' } : { items: [], status: 'loading' })

  const load = useCallback(async () => {
    try {
      const askedAt = Date.now()
      const data = await callApi<{ items: AlbumItem[]; reactions?: ReactionMap }>('album', { code, name, viewer })
      reactions.applyServer(data.reactions, askedAt)
      setState({ items: data.items, status: 'ready' })
    } catch {
      // with the seed on screen a failed refresh changes nothing
      setState(prev => (prev.status === 'ready' ? prev : { ...prev, status: 'error' }))
    }
  }, [code, name, viewer])

  useEffect(() => {
    if (fromSeedOnly) return
    // load() sets state only after the network answers.
    // oxlint-disable-next-line react/set-state-in-effect
    void load()
  }, [load, fromSeedOnly])

  const retry = () => {
    setState(prev => ({ ...prev, status: 'loading' }))
    void load()
  }

  // Reflect an owner's change (visibility, delete) without reloading the album.
  const patchItem = (id: string, change: Partial<AlbumItem> | null) =>
    setState(prev => ({
      ...prev,
      items: change === null
        ? prev.items.filter(i => i.id !== id)
        : prev.items.map(i => (i.id === id ? { ...i, ...change } : i)),
    }))

  if (fromSeedOnly) return { items: seed, status: 'ready' as const, retry, patchItem }
  return { ...state, retry, patchItem }
}
