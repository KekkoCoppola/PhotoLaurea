import { expect, test } from 'vitest'
import { eventOfDay, romeDay, sectionsOn, splitByEvent } from './events'

test('romeDay: giorno di calendario a Roma', () => {
  expect(romeDay(new Date('2026-12-16T23:30:00Z'))).toBe('2026-12-17')
  expect(romeDay(new Date('2026-12-17T12:00:00+01:00'))).toBe('2026-12-17')
})

test('eventOfDay: dal 21/12 è Festa, prima Proclamazione', () => {
  expect(eventOfDay('2026-12-17')).toBe('proclamazione')
  expect(eventOfDay('2026-12-20')).toBe('proclamazione')
  expect(eventOfDay('2026-12-21')).toBe('festa')
  expect(eventOfDay('2026-12-22')).toBe('festa')
  expect(eventOfDay(undefined)).toBe('proclamazione') // risposte in cache senza day
})

test('sectionsOn: le sezioni compaiono dalla mezzanotte del 21/12 a Roma', () => {
  expect(sectionsOn(new Date('2026-12-20T22:59:00Z'))).toBe(false)
  expect(sectionsOn(new Date('2026-12-20T23:00:00Z'))).toBe(true)
  expect(sectionsOn(new Date('2026-12-28T12:00:00Z'))).toBe(true)
})

test('splitByEvent: Festa prima, gruppi vuoti tolti, ordine conservato', () => {
  const items = [
    { id: 'a', day: '2026-12-21' },
    { id: 'b', day: '2026-12-17' },
    { id: 'c', day: '2026-12-22' },
    { id: 'd' },
  ]
  expect(splitByEvent(items)).toEqual([
    { event: 'festa', items: [items[0], items[2]] },
    { event: 'proclamazione', items: [items[1], items[3]] },
  ])
  expect(splitByEvent([items[1]])).toEqual([{ event: 'proclamazione', items: [items[1]] }])
  expect(splitByEvent([])).toEqual([])
})
