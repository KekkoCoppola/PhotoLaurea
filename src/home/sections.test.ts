import { expect, test } from 'vitest'
import { sectionUsers } from './sections'
import type { FeedUser } from './useFeed'

const item = (id: string, day?: string) => ({ id, mimeType: 'image/jpeg', ratio: 1, day })
const user = (name: string, days: (string | undefined)[]): FeedUser => {
  const items = days.map((d, i) => item(`${name}${i}`, d))
  return { name, avatarId: null, count: items.length, lastUpload: '', recent: items.slice(0, 4), items }
}
const nobody = () => false

test('chi ha qualcosa della festa sta in Festa, con solo quei contenuti nella pila', () => {
  const paolo = user('Paolo', ['2026-12-21', '2026-12-17', '2026-12-17'])
  const [festa, procl] = sectionUsers([paolo], nobody, null)
  expect(festa.event).toBe('festa')
  expect(festa.users.map(u => u.name)).toEqual(['Paolo'])
  expect(festa.users[0].count).toBe(1)
  expect(festa.users[0].recent.map(i => i.id)).toEqual(['Paolo0'])
  expect(festa.users[0].items).toBe(paolo.items) // l'album si apre con tutto
  expect(procl).toBeUndefined()
})

test('chi non ha nulla della festa sta in Proclamazione; Festa c\'è anche vuota', () => {
  const giulia = user('Giulia', ['2026-12-17', undefined])
  expect(sectionUsers([giulia], nobody, null)).toEqual([
    { event: 'festa', users: [] },
    { event: 'proclamazione', users: [{ ...giulia, count: 2, recent: giulia.items }] },
  ])
})

test('ordine conservato dentro ogni sezione', () => {
  const users = [user('A', ['2026-12-17']), user('B', ['2026-12-21']), user('C', ['2026-12-17']), user('D', ['2026-12-22'])]
  const [festa, procl] = sectionUsers(users, nobody, null)
  expect(festa.users.map(u => u.name)).toEqual(['B', 'D'])
  expect(procl.users.map(u => u.name)).toEqual(['A', 'C'])
})

test('feed senza items: si usano le carte recenti', () => {
  const old: FeedUser = { name: 'Old', avatarId: null, count: 9, lastUpload: '', recent: [item('x', '2026-12-17')] }
  const [, procl] = sectionUsers([old], nobody, null)
  expect(procl.users[0].count).toBe(9)
})

test('mentre carichi una foto della festa la tua pila sale in Festa', () => {
  const me = user('Me', ['2026-12-17'])
  const [festa] = sectionUsers([me], u => u.name === 'Me', 'festa')
  expect(festa.users.map(u => u.name)).toEqual(['Me'])
  expect(festa.users[0].count).toBe(0)
  expect(festa.users[0].recent).toEqual([])
})
