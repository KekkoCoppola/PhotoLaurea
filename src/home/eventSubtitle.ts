// Date-based subtitle under "LaureaKekko" on the home screen (Europe/Rome calendar day).

const ROME_DATE = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Rome',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const EVENT_SUBTITLES: Record<string, string> = {
  '2026-12-17': 'Proclamazione',
  '2026-12-21': 'Festa',
}

export function eventSubtitle(now: Date = new Date()): string | null {
  const parts: Record<string, string> = {}
  for (const p of ROME_DATE.formatToParts(now)) parts[p.type] = p.value
  return EVENT_SUBTITLES[`${parts.year}-${parts.month}-${parts.day}`] ?? null
}
