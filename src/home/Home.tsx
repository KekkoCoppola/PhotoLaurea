import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import cap from '../assets/cap.png'
import { avatarSrc } from '../avatars/avatars'
import { callApi } from '../api/client'
import { thumbnailUrl } from '../drive/urls'
import type { Session } from '../session/session'
import Album from './Album'
import { cardPlacement } from './stackLayout'
import Tour from '../tour/Tour'
import { CameraIcon, MicIcon, PencilIcon, PhotosIcon } from './icons'
import PublishDialog from './PublishDialog'
import { hasThumbnail, kindOf, type GalleryItem } from './items'
import { eventSubtitle } from './eventSubtitle'
import { EVENT_LABEL, eventOfDay, romeDay, sectionsOn } from './events'
import { sectionUsers } from './sections'
import SectionDivider from './SectionDivider'
import { timeAgo } from './relativeTime'
import { formatDuration } from './voice'
import TextSheet from './TextSheet'
import VoiceSheet from './VoiceSheet'
import { reactions } from './reactions'
import { ToastBadge } from './ReactionUi'
import { useFeed, type FeedUser } from './useFeed'
import { useUploads, visibilityExtra } from './useUploads'
import type { StoredKind } from '../upload/store'
import { useObjectUrl } from './objectUrl'
import UploadOverlay from './UploadOverlay'
import ProfileView, { MyPicture, type Me } from './ProfileView'
import ProfileStep from '../welcome/ProfileStep'
import './Home.css'

const VISIBLE_CARDS = 3


// localUrl: the guest's own selfie just taken on this phone, before Drive has its thumbnail.
function Avatar({ user, localUrl }: { user: FeedUser; localUrl?: string | null }) {
  const [broken, setBroken] = useState('')
  const preset = avatarSrc(user.avatarPreset)
  if (preset) return <img className="home-avatar home-avatar--preset" src={preset} alt="" />
  const src = localUrl ?? (user.avatarId ? thumbnailUrl(user.avatarId, 160) : null)
  if (!src || broken === src) {
    return <span className="home-avatar home-avatar--empty" aria-hidden="true">{user.name.charAt(0).toUpperCase()}</span>
  }
  return <img className="home-avatar" src={src} alt="" onError={() => setBroken(src)} />
}

function CardContent({ item }: { item: GalleryItem }) {
  const kind = kindOf(item)
  if (kind === 'text') return <span className="home-card__text">{item.text}</span>
  if (kind === 'voice') {
    return (
      <span className="home-card__voice">
        <MicIcon size={28} />
        <span>{formatDuration(item.durationMs ?? 0)}</span>
      </span>
    )
  }
  return (
    <>
      <img src={thumbnailUrl(item.id, 400)} alt="" loading="lazy" />
      {kind === 'video' && (
        <span className="home-card__play" aria-label="Video">
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.8v8.4L10 6z" fill="currentColor" /></svg>
        </span>
      )}
    </>
  )
}

// The finger is down on a stack: start fetching the first tiles of that album, so they are
// (nearly) there when it opens a moment later. Same URLs as the album grid, so the browser reuses them.
const ALBUM_PRELOAD = 6
const preloaded = new Set<string>()
function preloadAlbum(user: FeedUser) {
  for (const item of (user.items ?? user.recent).slice(0, ALBUM_PRELOAD)) {
    if (!hasThumbnail(item) || preloaded.has(item.id)) continue
    preloaded.add(item.id)
    new Image().src = thumbnailUrl(item.id, 600)
  }
}

// Something sent from this phone, shown in the guest's own stack before the feed has it.
type LocalCard = { key: string; kind: StoredKind; blob: Blob; extra: Record<string, unknown>; progress: number; done: boolean }

// Fills while sending, then turns into a tick. No numbers: the bar on top has the details.
function Ring({ progress, done }: { progress: number; done: boolean }) {
  const r = 10
  const c = 2 * Math.PI * r
  return (
    <span className={`home-card__ring${done ? ' is-done' : ''}`} aria-label={done ? 'Inviata' : 'In invio'}>
      <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
        <circle className="home-card__ring-track" cx="14" cy="14" r={r} />
        {done ? (
          <path className="home-card__ring-check" d="M9.5 14.5l3 3 6-6.5" />
        ) : (
          <circle
            className="home-card__ring-fill" cx="14" cy="14" r={r} transform="rotate(-90 14 14)"
            strokeDasharray={c} strokeDashoffset={c * (1 - Math.max(0.06, Math.min(1, progress)))}
          />
        )}
      </svg>
    </span>
  )
}

function LocalCardContent({ card }: { card: LocalCard }) {
  const url = useObjectUrl(card.kind === 'media' ? card.blob : null)
  return (
    <>
      {card.kind === 'media' && url && <img src={url} alt="" />}
      {card.kind === 'text' && <span className="home-card__text">{String(card.extra.text ?? '')}</span>}
      {card.kind === 'voice' && (
        <span className="home-card__voice">
          <MicIcon size={28} />
          <span>{formatDuration(Number(card.extra.durationMs) || 0)}</span>
        </span>
      )}
      <Ring progress={card.progress} done={card.done} />
    </>
  )
}

const LOCAL_CLASS: Record<StoredKind, string> = { media: 'photo', text: 'text', voice: 'voice' }

// Same rule as the backend: names match ignoring case and repeated spaces.
const PHOTO_MENU_OUT_MS = 160 // .home-photo__menu.is-closing in Home.css

const sameName = (a: string, b: string) =>
  a.trim().replace(/\s+/g, ' ').toLocaleLowerCase('it') === b.trim().replace(/\s+/g, ' ').toLocaleLowerCase('it')

type Entry = { local: LocalCard; item?: undefined } | { item: GalleryItem; local?: undefined }

function UserStack({ user, now, own, local = [], avatarUrl, onOpen }: {
  user: FeedUser; now: Date; own: boolean; local?: LocalCard[]; avatarUrl?: string | null; onOpen: () => void
}) {
  // What this phone is sending comes first, then what the feed already has.
  const entries: Entry[] = [...local.map(l => ({ local: l })), ...user.recent.map(item => ({ item }))]
  const shown = entries.slice(0, VISIBLE_CARDS)
  const extra = user.count + local.length - shown.length
  const blurred = extra > 0 ? entries[VISIBLE_CARDS]?.item ?? user.recent[0] ?? null : null
  const cards = shown.length + (extra > 0 ? 1 : 0)

  const place = cardPlacement(cards)

  return (
    <button
      type="button"
      className="home-user"
      onPointerDown={() => preloadAlbum(user)}
      onClick={onOpen}
      aria-label={`Apri l’album di ${user.name}`}
    >
      <span className="home-stack">
        {shown.map((entry, i) => entry.local ? (
          <span
            className={`home-card home-card--${LOCAL_CLASS[entry.local.kind]} home-card--local${entry.local.done ? ' is-done' : ''}`}
            style={place(i)}
            key={entry.local.key}
          >
            <LocalCardContent card={entry.local} />
          </span>
        ) : (
          <span className={`home-card home-card--${kindOf(entry.item)}`} style={place(i)} key={entry.item.id}>
            <CardContent item={entry.item} />
            <ToastBadge id={entry.item.id} />
          </span>
        ))}
        {extra > 0 && (
          <span className="home-card home-card--more" style={place(shown.length)}>
            {blurred && hasThumbnail(blurred) && <img src={thumbnailUrl(blurred.id, 120)} alt="" loading="lazy" />}
            <span className="home-card__count">+{extra}</span>
          </span>
        )}
      </span>

      <span className="home-user__meta">
        <span className="home-user__name">
          <Avatar user={user} localUrl={avatarUrl} />
          <span className="home-user__title">{user.name}</span>
        </span>
        {own && <span className="home-user__you">(Tu)</span>}
        <time dateTime={user.lastUpload}>{timeAgo(user.lastUpload, now)}</time>
      </span>
    </button>
  )
}

// Thumbnail of the photo just taken, shown in the publish question.
function PhotoPreview({ blobs }: { blobs: Blob[] }) {
  const url = useObjectUrl(blobs[0] ?? null)
  return (
    <span className="publish-photo">
      {url && <img src={url} alt="" />}
      {blobs.length > 1 && <span className="publish-photo__count">{blobs.length} foto</span>}
    </span>
  )
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many)

// "Invio 3 foto…": what is going out, never bytes or "2 di 5".
function sendingLabel(kinds: StoredKind[]): string {
  const n = kinds.length
  if (kinds.every(k => k === 'media')) return `Invio ${n} foto…`
  if (kinds.every(k => k === 'text')) return plural(n, 'Invio del messaggio…', `Invio di ${n} messaggi…`)
  if (kinds.every(k => k === 'voice')) return plural(n, 'Invio della nota vocale…', `Invio di ${n} note vocali…`)
  return `Invio di ${n} contenuti…`
}

function doneLabel(kinds: StoredKind[]): string {
  const n = kinds.length
  if (kinds.every(k => k === 'media')) return plural(n, 'Foto arrivata!', 'Foto arrivate!')
  if (kinds.every(k => k === 'text')) return plural(n, 'Messaggio inviato!', 'Messaggi inviati!')
  if (kinds.every(k => k === 'voice')) return plural(n, 'Nota vocale inviata!', 'Note vocali inviate!')
  return 'Tutto inviato!'
}

// iOS already offers the camera in its picker; Android needs capture to show it at all.

const GUIDE_KEY = 'photolaurea.guide'

type Props = {
  session: Session
  onLogout: () => void
  onUploadAvatar: (photo: Blob) => Promise<void>
  onPickPreset: (preset: string) => Promise<void>
}

// Pages that replace the home (it stays mounted, just hidden): the whole document scrolls on
// every page, so Safari's address bar behaves the same everywhere.
type ProfilePage = 'view' | 'edit'

export default function Home({ session, onLogout, onUploadAvatar, onPickPreset }: Props) {
  reactions.setSession(session.code, session.name, session)
  const feed = useFeed(session.code, session.name)

  // If this guest's folder has been deleted on Drive, log out (on open and when coming back).
  const logoutRef = useRef(onLogout)
  useEffect(() => { logoutRef.current = onLogout }, [onLogout])
  useEffect(() => {
    let alive = true
    const check = () => {
      if (document.visibilityState !== 'visible') return
      callApi<{ exists: boolean }>('whoami', { code: session.code, name: session.name })
        .then(r => { if (alive && !r.exists) logoutRef.current() })
        .catch(() => {}) // offline or server hiccup: never log out on an error
    }
    check()
    document.addEventListener('visibilitychange', check)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', check)
    }
  }, [session.code, session.name])
  const uploads = useUploads(session, sharedIds => {
    void feed.refresh(true, sharedIds)
  })
  const cameraRef = useRef<HTMLInputElement>(null)
  const galleryRef = useRef<HTMLInputElement>(null)
  // closed → open → closing (fades out, PHOTO_MENU_OUT_MS) → closed
  const [photoMenu, setPhotoMenu] = useState<'closed' | 'open' | 'closing'>('closed')
  const menuOpen = photoMenu === 'open'
  const photoRef = useRef<HTMLDivElement>(null)
  const closePhotoMenu = () => setPhotoMenu(m => (m === 'open' ? 'closing' : m))

  // Esc, scrolling or swiping anywhere close the menu; a tap anywhere else lands on its scrim (below).
  // A finger that wobbles on the menu itself while tapping an option does not count.
  useEffect(() => {
    if (!menuOpen) return
    const close = () => setPhotoMenu(m => (m === 'open' ? 'closing' : m))
    const onMove = (e: Event) => { if (!photoRef.current?.contains(e.target as Node)) close() }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', onKey)
    window.addEventListener('scroll', close, { passive: true })
    window.addEventListener('touchmove', onMove, { passive: true })
    window.addEventListener('wheel', onMove, { passive: true })
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', close)
      window.removeEventListener('touchmove', onMove)
      window.removeEventListener('wheel', onMove)
    }
  }, [menuOpen])

  // the fade-out plays, then the menu leaves the page
  useEffect(() => {
    if (photoMenu !== 'closing') return
    const timer = window.setTimeout(() => setPhotoMenu('closed'), PHOTO_MENU_OUT_MS)
    return () => window.clearTimeout(timer)
  }, [photoMenu])

  function choosePhotos(input: HTMLInputElement | null) {
    closePhotoMenu()
    input?.click()
  }

  function picked(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    // saved on the phone at once; the question below opens from what was saved
    if (files.length) void uploads.pick(files)
  }
  const { settle } = uploads

  // Wake the backend up before the first upload needs it (a cold start costs seconds).
  useEffect(() => { void callApi('ping').catch(() => {}) }, [])

  // Local cards go once the feed lists the same file.
  useEffect(() => {
    const own = feed.users.find(u => sameName(u.name, session.name))
    settle(new Set(own ? own.recent.map(i => i.id) : []))
  }, [feed.users, session.name, settle])

  // Sending covers the page ("resta qui"); "Continua in sottofondo" shrinks it to the bar on
  // top until the next upload starts.
  const [sendHidden, setSendHidden] = useState(false)
  const [album, setAlbum] = useState<FeedUser | null>(null)
  const [voiceOpen, setVoiceOpen] = useState(false)
  const [textOpen, setTextOpen] = useState(false)
  const [guide, setGuide] = useState(false)

  // The guide opens by itself the first time this phone reaches the home.
  useEffect(() => {
    let seen = true
    try {
      seen = localStorage.getItem(GUIDE_KEY) === 'seen'
    } catch {
      // storage blocked: do not insist, the ? button is always there
    }
    if (seen) return
    const timer = window.setTimeout(() => setGuide(true), 700)
    return () => window.clearTimeout(timer)
  }, [])

  function closeGuide() {
    setGuide(false)
    try {
      localStorage.setItem(GUIDE_KEY, 'seen')
    } catch {
      // ignore
    }
  }
  const [tickAt, setTickAt] = useState(() => Date.now())
  // "2 minuti fa" is measured from the latest of: last feed answer, last 30s tick.
  const now = new Date(Math.max(tickAt, feed.fetchedAt))

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') setTickAt(Date.now())
    }
    const timer = window.setInterval(() => setTickAt(Date.now()), 30_000)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  const [profilePage, setProfilePage] = useState<ProfilePage | null>(null)
  // A selfie just taken here: shown at once, Drive needs a moment to make its thumbnail.
  const [localAvatar, setLocalAvatar] = useState<Blob | null>(null)
  const localAvatarUrl = useObjectUrl(localAvatar)

  // Album and profile pages are history entries, so the phone's back gesture closes them.
  useEffect(() => {
    // We put the scroll back ourselves when a page closes.
    if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual'
    // Back from a focused photo lands on the album entry ({album}); only leaving that closes the album.
    const onPop = (e: PopStateEvent) => {
      if (!(e.state && e.state.album)) setAlbum(null)
      const page = e.state?.profile
      setProfilePage(page === 'view' || page === 'edit' ? page : null)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  // Opening a page starts it from the top; closing it brings the home back where it was.
  const pageOpen = album !== null || profilePage !== null
  const homeScroll = useRef(0)
  const wasOpen = useRef(false)
  useLayoutEffect(() => {
    if (pageOpen === wasOpen.current) return
    wasOpen.current = pageOpen
    window.scrollTo(0, pageOpen ? 0 : homeScroll.current)
  }, [pageOpen])

  function openAlbum(user: FeedUser) {
    homeScroll.current = window.scrollY
    window.history.pushState({ album: user.name }, '')
    setAlbum(user)
  }

  function openProfile() {
    homeScroll.current = window.scrollY
    window.history.pushState({ profile: 'view' }, '')
    setProfilePage('view')
  }

  function editProfile() {
    window.history.pushState({ profile: 'edit' }, '')
    setProfilePage('edit')
  }

  // Saved: straight back to the home (past the big picture), which shows the new one.
  function afterAvatarChange() {
    void feed.refresh(true)
    if (window.history.state?.profile === 'edit') window.history.go(-2)
    else setProfilePage(null)
  }

  const me: Me = { name: session.name, avatarId: session.avatarId, avatarPreset: session.avatarPreset, localUrl: localAvatarUrl }

  // What this phone is sending, newest first, then what it just sent. "Solo io e Kekko" never
  // shows in the home, so it does not get a card here either.
  const shared = (extra: Record<string, unknown>) => extra.visibility !== 'private'
  const localCards: LocalCard[] = [
    ...[...uploads.pending].reverse().filter(p => shared(p.extra)).map(p => ({
      key: p.id, kind: p.kind, blob: p.blob, extra: p.extra, progress: p.sent / p.size, done: false,
    })),
    ...uploads.landed.filter(l => shared(l.extra)).map(l => ({
      key: l.driveId, kind: l.kind, blob: l.blob, extra: l.extra, progress: 1, done: true,
    })),
  ]

  // Your own album always comes first; the others keep the feed order (latest upload first).
  // Your first photo gets a row of its own right away, before the feed knows about you.
  const feedUsers = feed.users.some(u => sameName(u.name, session.name)) || !localCards.length
    ? feed.users
    : [{ name: session.name, avatarId: session.avatarId ?? null, avatarPreset: session.avatarPreset ?? null, count: 0, lastUpload: now.toISOString(), recent: [] }, ...feed.users]
  const users = [...feedUsers]
    .sort((a, b) => Number(sameName(b.name, session.name)) - Number(sameName(a.name, session.name)))
    // this phone knows the guest's own picture first (the feed is cached for a few seconds)
    .map(u => (sameName(u.name, session.name)
      ? { ...u, avatarId: session.avatarId ?? null, avatarPreset: session.avatarPreset ?? null }
      : u))
  // The open album follows the feed: new items from that guest show up without reopening it.
  const albumUser = album && (users.find(u => sameName(u.name, album.name)) ?? album)
  const pendingKinds = uploads.pending.map(p => p.kind)
  const allMedia = pendingKinds.every(k => k === 'media')
  const resumedHint = allMedia ? 'Riprendo l’invio delle tue foto…' : 'Riprendo l’invio…'
  const hint = uploads.notice === 'resumed' ? resumedHint : !uploads.persistent ? 'Tieni aperta la pagina finché non finisce' : ''
  const sendDone = !uploads.busy && uploads.notice === 'done'
  const overlayOpen = !sendHidden && (uploads.busy || sendDone)
  const sendingNow = uploads.pending.find(p => p.sending) ?? uploads.pending[0] ?? null
  const overlayItem = sendingNow ?? uploads.landed[0] ?? null
  const subtitle = eventSubtitle(now)
  // From the festa day: Festa on top, then Proclamazione (see sections.ts).
  const sectioned = sectionsOn(now)
  const today = romeDay(now)
  const ownEvent = localCards.some(c => eventOfDay(typeof c.extra.takenDay === 'string' ? c.extra.takenDay : today) === 'festa')
    ? 'festa' as const
    : null
  const isOwn = (user: FeedUser) => sameName(user.name, session.name)
  // shown: the stack as drawn (a section's items only); the album opens from the whole feed entry
  const stack = (shown: FeedUser) => (
    <UserStack
      user={shown}
      now={now}
      own={isOwn(shown)}
      local={isOwn(shown) ? localCards : undefined}
      avatarUrl={isOwn(shown) ? localAvatarUrl : undefined}
      onOpen={() => openAlbum(users.find(u => u.name === shown.name) ?? shown)}
      key={shown.name}
    />
  )

  return (
    <>
    <div className="home" hidden={pageOpen}>
      <button className="home-me" type="button" onClick={openProfile} aria-label="La tua foto profilo">
        <MyPicture me={me} px={160} className="home-me__pic" />
      </button>

      <button className="home-help" type="button" onClick={() => setGuide(true)} aria-label="Come funziona">
        ?
      </button>

      <header className="home-title">
        <span className="home-title__cap" aria-hidden="true">
          <img src={cap} alt="" />
        </span>
        <h1>
          Laurea<strong>Kekko</strong>
        </h1>
        {subtitle && <p className="home-title__subtitle">{subtitle}</p>}
      </header>

      {((sendHidden && (uploads.busy || sendDone)) || (!uploads.busy && uploads.failedCount > 0)) && (
        <div className={`home-upload${sendDone && !uploads.failedCount ? ' is-done' : ''}`} role="status">
          {uploads.busy ? (
            <>
              <div className="home-upload__row">
                <span>{uploads.stalled ? 'Rete lenta, continuo a provare' : sendingLabel(pendingKinds)}</span>
                {uploads.stalled && <button type="button" onClick={uploads.retryNow}>Riprova ora</button>}
              </div>
              <div className="home-upload__bar"><span style={{ width: `${Math.max(3, uploads.progress * 100)}%` }} /></div>
              {hint && <p className="home-upload__hint">{hint}</p>}
            </>
          ) : uploads.failedCount > 0 ? (
            <div className="home-upload__row">
              <span>{plural(uploads.failedCount, '1 contenuto non è partito', `${uploads.failedCount} contenuti non sono partiti`)}</span>
              <button type="button" onClick={uploads.retryFailed}>Riprova</button>
            </div>
          ) : (
            <div className="home-upload__row home-upload__row--done">
              <span className="home-upload__check" aria-hidden="true">
                <svg width="14" height="14" viewBox="0 0 14 14"><path d="M3 7.4l2.6 2.6L11 4.4" /></svg>
              </span>
              <span>{doneLabel(uploads.doneKinds)}</span>
            </div>
          )}
        </div>
      )}

      {feed.status === 'loading' && (
        <div className="home-skeleton" aria-label="Carico le foto">
          {[0, 1].map(i => <div className="home-skeleton__row" key={i}><span /><span /><span /></div>)}
        </div>
      )}

      {feed.status === 'error' && (
        <div className="home-empty">
          <p>Non riesco a caricare le foto.</p>
          <button className="home-empty__retry" type="button" onClick={() => void feed.refresh()}>Riprova</button>
        </div>
      )}

      {feed.status === 'ready' && users.length === 0 && !sectioned && (
        <div className="home-empty">
          <p className="home-empty__title">Ancora nessuna foto</p>
          <p>Tocca la fotocamera e carica la prima!</p>
        </div>
      )}

      {!sectioned ? (
        <div className="home-list">{users.map(user => stack(user))}</div>
      ) : (feed.status === 'ready' || users.length > 0) && sectionUsers(users, isOwn, ownEvent).map(section => (
        <section className="home-section" aria-label={EVENT_LABEL[section.event]} key={section.event}>
          <SectionDivider label={EVENT_LABEL[section.event]} />
          {section.users.length > 0 ? (
            <div className="home-list">{section.users.map(user => stack(user))}</div>
          ) : (
            <div className="home-section__empty">
              <p className="home-empty__title">Ancora nessun post per la festa</p>
              <p>Tocca la fotocamera e carica il primo!</p>
            </div>
          )}
        </section>
      ))}

      {/* A single type: Android Chrome opens the camera only when accept is not mixed. */}
      {/* Camera: straight to the camera on Android and iPhone alike, one shot. */}
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={picked} />
      {/* Gallery: Android opens its photo picker; iPhone its own menu (Photo Library first). Several at once. */}
      <input ref={galleryRef} type="file" accept="image/*" multiple hidden onChange={picked} />
      {/* catches the tap that closes the menu, so it does not also open an album underneath */}
      {menuOpen && <div className="home-photo__scrim" aria-hidden="true" onClick={closePhotoMenu} />}
      <div className="home-actions">
        <button className="home-mini" type="button" data-tour="text" aria-label="Scrivi un messaggio" onClick={() => setTextOpen(true)}>
          <PencilIcon />
        </button>
        <button className="home-mini" type="button" data-tour="voice" aria-label="Registra una nota vocale" onClick={() => setVoiceOpen(true)}>
          <MicIcon size={24} />
        </button>
        <div className="home-photo" ref={photoRef}>
          {photoMenu !== 'closed' && (
            <div className={`home-photo__menu${menuOpen ? '' : ' is-closing'}`} role="menu" aria-label="Aggiungi foto">
              <button type="button" role="menuitem" className="home-photo__option" onClick={() => choosePhotos(cameraRef.current)}>
                <CameraIcon />
                Fotocamera
              </button>
              <button type="button" role="menuitem" className="home-photo__option" onClick={() => choosePhotos(galleryRef.current)}>
                <PhotosIcon />
                Galleria
              </button>
            </div>
          )}
          <button
            className="home-fab"
            type="button"
            data-tour="camera"
            aria-label="Aggiungi foto"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => {
              if (menuOpen) return closePhotoMenu()
              void callApi('ping').catch(() => {}) // warm the backend while the guest picks
              setPhotoMenu('open')
            }}
          >
            <PhotosIcon size={26} />
          </button>
        </div>
      </div>
    </div>

      {overlayOpen && (
        <UploadOverlay
          current={overlayItem && { kind: overlayItem.kind, blob: overlayItem.blob }}
          title={sendDone ? doneLabel(uploads.doneKinds) : uploads.stalled ? 'Rete lenta' : sendingLabel(pendingKinds)}
          hint={sendDone ? '' : uploads.stalled
            ? 'Continuo a provare. È tutto salvato sul telefono: se esci, riparte quando torni.'
            : hint || 'Resta qui, ci vuole un attimo'}
          progress={uploads.progress}
          stalled={uploads.stalled}
          done={sendDone}
          onRetry={uploads.retryNow}
          onHide={() => setSendHidden(true)}
        />
      )}

      {albumUser && (
        <Album
          code={session.code}
          name={albumUser.name}
          viewer={session.name}
          own={sameName(albumUser.name, session.name)}
          count={albumUser.count}
          seed={albumUser.items}
          onChanged={() => void feed.refresh(true)}
          onClose={() => window.history.back()}
        />
      )}

      {profilePage === 'view' && <ProfileView me={me} onBack={() => window.history.back()} onChange={editProfile} />}

      {profilePage === 'edit' && (
        <ProfileStep
          onBack={() => window.history.back()}
          onUpload={async photo => {
            await onUploadAvatar(photo)
            setLocalAvatar(photo)
            afterAvatarChange()
          }}
          onPickPreset={async preset => {
            await onPickPreset(preset)
            setLocalAvatar(null)
            afterAvatarChange()
          }}
        />
      )}

      {guide && <Tour name={session.name} onClose={closeGuide} />}

      {textOpen && (
        <TextSheet
          onClose={() => setTextOpen(false)}
          // Queued in the background: the sheet closes at once, the bar on the home shows the upload.
          onUpload={async (text, visibility) => {
            const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
            setSendHidden(false)
            await uploads.add('text', blob, 'messaggio.txt', { text, ...visibilityExtra(visibility) })
          }}
        />
      )}

      {voiceOpen && (
        <VoiceSheet
          onClose={() => setVoiceOpen(false)}
          onUpload={async (blob, extension, durationMs, visibility) => {
            setSendHidden(false)
            await uploads.add('voice', blob, `nota-vocale.${extension}`, {
              durationMs: Math.round(durationMs), ...visibilityExtra(visibility),
            })
          }}
        />
      )}

      {uploads.drafts.length > 0 && (
        <PublishDialog
          title={uploads.drafts.length > 1 ? 'Chi può vederle?' : 'Chi può vederla?'}
          preview={<PhotoPreview blobs={uploads.drafts.map(d => d.blob)} />}
          onChoose={visibility => {
            setSendHidden(false)
            void uploads.publish(uploads.drafts.map(d => d.id), visibility)
          }}
          onCancel={() => void uploads.discard(uploads.drafts.map(d => d.id))}
        />
      )}
    </>
  )
}
