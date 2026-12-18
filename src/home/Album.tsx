import { Fragment, useEffect, useRef, useState } from 'react'
import { callApi } from '../api/client'
import { thumbnailUrl } from '../drive/urls'
import { EyeOffIcon, MicIcon } from './icons'
import { EVENT_LABEL, sectionsOn, splitByEvent, type EventId } from './events'
import { kindOf } from './items'
import { splitColumns } from './masonry'
import PhotoFocus from './PhotoFocus'
import { ToastBadge } from './ReactionUi'
import SectionDivider from './SectionDivider'
import { IS_IOS } from './platform'
import { useAlbum, type AlbumItem } from './useAlbum'
import { formatDuration } from './voice'
import './Album.css'

type Props = {
  code: string
  name: string // whose album
  viewer: string // who is looking (the owner also sees hidden items)
  own: boolean // the viewer's own album: items can be hidden or deleted
  count: number // from the home feed, shown until the album answers
  seed?: AlbumItem[] // every shared item, from the home feed: the album opens at once with these
  onChanged: () => void // an owner change happened: refresh the home
  onClose: () => void
}

export type Visibility = 'all' | 'private'

// Very tall panoramas / very wide shots are cropped so one photo never fills the screen.
const clampRatio = (r: number) => Math.min(1.8, Math.max(0.6, r))

const fotoLabel = (n: number) => (n === 1 ? '1 foto' : `${n} foto`)

const LABEL = { photo: 'Apri foto', video: 'Apri video', text: 'Apri messaggio', voice: 'Apri nota vocale' }

function Tile({ item, hidden, onOpen }: { item: AlbumItem; hidden: boolean; onOpen: (rect: DOMRect) => void }) {
  const kind = kindOf(item)
  return (
    <button
      type="button"
      className={`album-tile album-tile--${kind}${hidden ? ' is-lifted' : ''}`}
      style={{ aspectRatio: `1 / ${clampRatio(item.ratio)}` }}
      onClick={e => onOpen(e.currentTarget.getBoundingClientRect())}
      aria-label={LABEL[kind]}
    >
      {(kind === 'photo' || kind === 'video') && <img src={thumbnailUrl(item.id, 600)} alt="" loading="lazy" />}
      {kind === 'video' && (
        <span className="album-tile__play" aria-label="Video">
          <svg width="14" height="14" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.8v8.4L10 6z" fill="currentColor" /></svg>
        </span>
      )}
      {kind === 'text' && <span className="album-tile__text">{item.text}</span>}
      {kind === 'voice' && (
        <span className="album-tile__voice">
          <MicIcon />
          <span>{formatDuration(item.durationMs ?? 0)}</span>
        </span>
      )}
      <ToastBadge id={item.id} />
      {item.visibility === 'private' && (
        <span className="album-tile__private" title="Solo io e Kekko">
          <EyeOffIcon size={15} />
        </span>
      )}
    </button>
  )
}

// instant: closed by the iPhone back swipe, which has already animated the page away.
type Focus = { item: AlbumItem; from: DOMRect; closing: boolean; instant?: boolean }

export default function Album({ code, name, viewer, own, count, seed, onChanged, onClose }: Props) {
  const album = useAlbum(code, name, viewer, own, seed)
  const shownCount = album.status === 'ready' ? album.items.length : count
  // From the festa day: Festa first, then Proclamazione, each with its own two columns.
  const [sectioned] = useState(() => sectionsOn(new Date())) // decided when the album opens
  const groups: { event: EventId | null; items: AlbumItem[] }[] = sectioned
    ? splitByEvent(album.items)
    : [{ event: null, items: album.items }]
  const [focus, setFocus] = useState<Focus | null>(null)
  // true while a close we asked for (X, tap outside, Esc) travels through history.back()
  const selfBack = useRef(false)

  function closeFocus() {
    selfBack.current = true
    window.history.back()
  }

  // Owner actions. The backend checks again that the file is in the viewer's folder.
  async function setVisibility(item: AlbumItem, visibility: Visibility) {
    await callApi('setVisibility', { code, name: viewer, id: item.id, visibility })
    const change = { visibility: visibility === 'private' ? ('private' as const) : undefined }
    album.patchItem(item.id, change)
    setFocus(f => (f && f.item.id === item.id ? { ...f, item: { ...f.item, ...change } } : f))
    onChanged()
  }

  async function deleteItem(item: AlbumItem) {
    await callApi('deleteItem', { code, name: viewer, id: item.id })
  }

  async function editText(item: AlbumItem, text: string) {
    const res = await callApi<{ id: string; text: string; ratio: number }>('editText', {
      code, name: viewer, id: item.id, text,
    })
    album.patchItem(item.id, { text: res.text })
    setFocus(f => (f && f.item.id === item.id ? { ...f, item: { ...f.item, text: res.text } } : f))
    onChanged()
  }

  // Deleted: the card has faded out; drop the tile and the photo's history entry.
  function afterDelete(item: AlbumItem) {
    album.patchItem(item.id, null)
    setFocus(null)
    if (window.history.state?.photo === item.id) window.history.back()
    onChanged()
  }

  // A focused photo is a history entry too: back gesture / Esc / X / tap outside fly it home.
  function openPhoto(item: AlbumItem, from: DOMRect) {
    window.history.pushState({ album: name, photo: item.id }, '')
    setFocus({ item, from, closing: false })
  }

  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const instant = IS_IOS && !selfBack.current
      selfBack.current = false
      if (!(e.state && e.state.photo)) setFocus(f => (f ? { ...f, closing: true, instant } : f))
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      selfBack.current = true
      window.history.back()
    }
    window.addEventListener('popstate', onPop)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('popstate', onPop)
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  // While a photo is open the page must not scroll: the photo flies back to where its tile was.
  const focused = focus !== null
  useEffect(() => {
    if (!focused) return
    const root = document.documentElement
    const previous = root.style.overflow
    root.style.overflow = 'hidden'
    return () => { root.style.overflow = previous }
  }, [focused])

  return (
    <section className="album" aria-labelledby="album-title">
      <header className="album-head">
        <button className="page-back" type="button" onClick={onClose} aria-label="Torna indietro">
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
            <path d="M12.5 4.5 7 10l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <div className="album-head__text">
          <h1 id="album-title">Album di {name}</h1>
          <p>{fotoLabel(shownCount)}</p>
        </div>
        <span className="album-head__spacer" aria-hidden="true" />
      </header>

      {album.status === 'loading' && (
        <div className="album-grid" aria-label="Carico le foto">
          {[0, 1].map(c => (
            <div className="album-col" key={c}>
              {[1.3, 0.8, 1.5].map((r, i) => (
                <div className="album-tile album-tile--ghost" style={{ aspectRatio: `1 / ${c ? 1.9 - r : r}` }} key={i} />
              ))}
            </div>
          ))}
        </div>
      )}

      {album.status === 'error' && (
        <div className="album-message">
          <p>Non riesco ad aprire l’album.</p>
          <button type="button" onClick={album.retry}>Riprova</button>
        </div>
      )}

      {album.status === 'ready' && album.items.length === 0 && (
        <div className="album-message"><p>Nessuna foto in questo album.</p></div>
      )}

      {album.status === 'ready' && album.items.length > 0 && groups.map(group => (
        <Fragment key={group.event ?? 'all'}>
          {group.event && (
            <div className="album-section">
              <SectionDivider label={EVENT_LABEL[group.event]} />
            </div>
          )}
          <div className="album-grid">
            {splitColumns(group.items, 2).map((col, c) => (
              <div className="album-col" key={c}>
                {col.map(item => (
                  <Tile item={item} hidden={focus?.item.id === item.id} onOpen={rect => openPhoto(item, rect)} key={item.id} />
                ))}
              </div>
            ))}
          </div>
        </Fragment>
      ))}

      {focus && (
        <PhotoFocus
          key={focus.item.id}
          code={code}
          own={own}
          onVisibility={v => setVisibility(focus.item, v)}
          onDelete={() => deleteItem(focus.item)}
          onDeleted={() => afterDelete(focus.item)}
          onEditText={own ? text => editText(focus.item, text) : undefined}
          item={focus.item}
          from={focus.from}
          closing={focus.closing}
          instant={focus.instant}
          onClose={closeFocus}
          onClosed={() => setFocus(null)}
        />
      )}
    </section>
  )
}
