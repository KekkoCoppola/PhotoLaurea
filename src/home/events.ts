// The two parties and which one an item belongs to. Calendar days are Europe/Rome.
// An item's day comes from the backend: when it was taken, never after its upload day.

export type EventId = 'festa' | 'proclamazione'

export const FESTA_DAY = '2026-12-21'

export const EVENT_LABEL: Record<EventId, string> = {
  festa: 'Festa',
  proclamazione: 'Proclamazione',
}

const ROME_DATE = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Rome',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

// YYYY-MM-DD
export function romeDay(date: Date): string {
  const parts: Record<string, string> = {}
  for (const p of ROME_DATE.formatToParts(date)) parts[p.type] = p.value
  return `${parts.year}-${parts.month}-${parts.day}`
}

// No day (an answer cached before days existed): everything back then was the proclamazione.
export const eventOfDay = (day?: string): EventId => (day && day >= FESTA_DAY ? 'festa' : 'proclamazione')

// Home and albums are split into sections from the festa day on.
export const sectionsOn = (now: Date): boolean => romeDay(now) >= FESTA_DAY

const ORDER: EventId[] = ['festa', 'proclamazione']

// Newest party first; parties with nothing are left out.
export function splitByEvent<T extends { day?: string }>(items: T[]): { event: EventId; items: T[] }[] {
  return ORDER
    .map(event => ({ event, items: items.filter(item => eventOfDay(item.day) === event) }))
    .filter(group => group.items.length > 0)
}
