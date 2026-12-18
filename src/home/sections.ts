// Home from the festa day on: each guest once, under the newest party they shared something from.
// Their stack shows only that party's items; `items` stays whole, so the album still opens with all.
import { eventOfDay, type EventId } from './events'
import type { FeedUser } from './useFeed'

export type UserSection = { event: EventId; users: FeedUser[] }

const RECENT = 4 // as the backend sends: 3 visible cards + 1 blurred "+N" card

// Festa always comes first (empty: "nobody posted yet"); Proclamazione only when someone is left in it.
// ownEvent: the party of what this phone is sending right now, which pulls your own stack there.
export function sectionUsers(users: FeedUser[], isOwn: (user: FeedUser) => boolean, ownEvent: EventId | null): UserSection[] {
  const byEvent: Record<EventId, FeedUser[]> = { festa: [], proclamazione: [] }
  for (const user of users) {
    const all = user.items ?? user.recent
    const festa = all.filter(item => eventOfDay(item.day) === 'festa')
    const event: EventId = festa.length > 0 || (ownEvent === 'festa' && isOwn(user)) ? 'festa' : 'proclamazione'
    const mine = event === 'festa' ? festa : all.filter(item => eventOfDay(item.day) === 'proclamazione')
    // without items only the recent cards are known: keep the total when none of them moved away
    const count = user.items || mine.length < all.length ? mine.length : user.count
    byEvent[event].push({ ...user, recent: mine.slice(0, RECENT), count })
  }
  const sections: UserSection[] = [{ event: 'festa', users: byEvent.festa }]
  if (byEvent.proclamazione.length) sections.push({ event: 'proclamazione', users: byEvent.proclamazione })
  return sections
}
