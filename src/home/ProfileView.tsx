import { useState } from 'react'
import { avatarSrc } from '../avatars/avatars'
import { thumbnailUrl } from '../drive/urls'
import { BackIcon } from './icons'
import './ProfileView.css'

// What the guest looks like to the others: a site avatar, their photo, or their initial.
export type Me = { name: string; avatarId?: string; avatarPreset?: string; localUrl?: string | null }

// The guest's picture, wherever it is shown (button on the home, this page).
// localUrl: a photo just taken on this phone, shown until Drive has its thumbnail ready.
export function MyPicture({ me, px, className }: { me: Me; px: number; className: string }) {
  const [broken, setBroken] = useState('')
  const preset = avatarSrc(me.avatarPreset)
  const src = preset ?? me.localUrl ?? (me.avatarId ? thumbnailUrl(me.avatarId, px) : null)
  if (!src || broken === src) {
    return <span className={`${className} is-empty`} aria-hidden="true">{me.name.charAt(0).toUpperCase()}</span>
  }
  return <img className={`${className}${preset ? ' is-preset' : ''}`} src={src} alt="" onError={() => setBroken(src)} />
}

const CameraIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
    <path
      d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.3l1.2-1.7A1.5 1.5 0 0 1 10.2 3.6h3.6a1.5 1.5 0 0 1 1.2.7L16.2 6h1.3A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z"
      fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"
    />
    <circle cx="12" cy="12.5" r="3.4" fill="none" stroke="currentColor" strokeWidth="1.8" />
  </svg>
)

// The guest's own profile picture, big, with a small "Cambia immagine" under it.
export default function ProfileView({ me, onBack, onChange }: { me: Me; onBack: () => void; onChange: () => void }) {
  return (
    <section className="profile-view" aria-labelledby="profile-view-title">
      <header className="profile-view__head">
        <button className="page-back" type="button" onClick={onBack} aria-label="Torna indietro">
          <BackIcon />
        </button>
      </header>

      <div className="profile-view__stage">
        <MyPicture me={me} px={900} className="profile-view__pic" />
      </div>

      <div className="profile-view__text">
        <h1 id="profile-view-title">{me.name}</h1>
        <p>La tua foto profilo</p>
      </div>

      <button className="profile-view__change" type="button" onClick={onChange}>
        <CameraIcon />
        Cambia immagine
      </button>
    </section>
  )
}
