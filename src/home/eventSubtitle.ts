// Date-based subtitle under "LaureaKekko" on the home screen (Europe/Rome calendar day).
import { romeDay } from './events'

const EVENT_SUBTITLES: Record<string, string> = {
  '2026-12-17': 'Proclamazione',
  '2026-12-21': 'Festa',
}

export function eventSubtitle(now: Date = new Date()): string | null {
  return EVENT_SUBTITLES[romeDay(now)] ?? null
}
