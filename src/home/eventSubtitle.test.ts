import { expect, test } from 'vitest'
import { eventSubtitle } from './eventSubtitle'

test('17/12/2026 (ora di Roma) → Proclamazione', () => {
  // 2026-12-16T23:30:00Z è 00:30 del 17/12 a Roma (UTC+1)
  expect(eventSubtitle(new Date('2026-12-16T23:30:00Z'))).toBe('Proclamazione')
  expect(eventSubtitle(new Date('2026-12-17T12:00:00+01:00'))).toBe('Proclamazione')
  expect(eventSubtitle(new Date('2026-12-17T22:59:00Z'))).toBe('Proclamazione')
})

test('21/12/2026 (ora di Roma) → Festa', () => {
  expect(eventSubtitle(new Date('2026-12-20T23:05:00Z'))).toBe('Festa')
  expect(eventSubtitle(new Date('2026-12-21T18:00:00+01:00'))).toBe('Festa')
  expect(eventSubtitle(new Date('2026-12-21T22:59:00Z'))).toBe('Festa')
})

test('altri giorni → nessun sottotitolo', () => {
  expect(eventSubtitle(new Date('2026-12-16T14:00:00+01:00'))).toBeNull()
  expect(eventSubtitle(new Date('2026-12-18T12:00:00+01:00'))).toBeNull()
  expect(eventSubtitle(new Date('2026-12-22T00:05:00+01:00'))).toBeNull()
  expect(eventSubtitle(new Date('2025-12-17T12:00:00+01:00'))).toBeNull()
})
