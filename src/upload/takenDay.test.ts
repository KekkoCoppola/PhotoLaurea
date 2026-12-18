import { expect, test } from 'vitest'
import { exifDay, takenDayOf } from './takenDay'

// A tiny JPEG: SOI, one APP1 "Exif" segment (TIFF with IFD0 and, if given, an Exif IFD), EOI.
function jpeg({ original, dateTime }: { original?: string; dateTime?: string }, little = true): ArrayBuffer {
  const ifd0Tags: [number, number, number][] = [] // tag, type, value-or-offset
  const n0 = (dateTime ? 1 : 0) + (original ? 1 : 0)
  const ifd0Size = 2 + n0 * 12 + 4
  const exifIfd = 8 + ifd0Size
  const exifSize = original ? 2 + 12 + 4 : 0
  let strings = exifIfd + exifSize
  const texts: [number, string][] = []
  if (dateTime) { ifd0Tags.push([0x0132, 2, strings]); texts.push([strings, dateTime]); strings += 20 }
  if (original) ifd0Tags.push([0x8769, 4, exifIfd])
  const tiff = new DataView(new ArrayBuffer(strings + (original ? 20 : 0)))
  const u16 = (o: number, v: number) => tiff.setUint16(o, v, little)
  const u32 = (o: number, v: number) => tiff.setUint32(o, v, little)
  tiff.setUint16(0, little ? 0x4949 : 0x4d4d)
  u16(2, 42)
  u32(4, 8)
  u16(8, n0)
  ifd0Tags.forEach(([tag, type, value], i) => {
    const e = 10 + i * 12
    u16(e, tag); u16(e + 2, type); u32(e + 4, type === 2 ? 20 : 1); u32(e + 8, value)
  })
  if (original) {
    u16(exifIfd, 1)
    u16(exifIfd + 2, 0x9003); u16(exifIfd + 4, 2); u32(exifIfd + 6, 20); u32(exifIfd + 10, strings)
    texts.push([strings, original])
  }
  texts.forEach(([at, s]) => [...s].forEach((c, i) => tiff.setUint8(at + i, c.charCodeAt(0))))

  const out = new Uint8Array(4 + 2 + 6 + tiff.byteLength + 2)
  const v = new DataView(out.buffer)
  v.setUint16(0, 0xffd8)
  v.setUint16(2, 0xffe1)
  v.setUint16(4, 2 + 6 + tiff.byteLength)
  out.set([0x45, 0x78, 0x69, 0x66, 0, 0], 6)
  out.set(new Uint8Array(tiff.buffer), 12)
  v.setUint16(out.length - 2, 0xffd9)
  return out.buffer
}

test('exifDay: data di scatto (DateTimeOriginal), entrambi gli ordini di byte', () => {
  expect(exifDay(jpeg({ original: '2026:12:17 11:30:00', dateTime: '2026:12:21 18:00:00' }))).toBe('2026-12-17')
  expect(exifDay(jpeg({ original: '2026:12:17 11:30:00' }, false))).toBe('2026-12-17')
})

test('exifDay: senza DateTimeOriginal usa DateTime', () => {
  expect(exifDay(jpeg({ dateTime: '2026:12:21 18:00:00' }))).toBe('2026-12-21')
})

test('exifDay: niente EXIF, date non valide, file troncati o non JPEG → null', () => {
  expect(exifDay(jpeg({}))).toBeNull()
  expect(exifDay(jpeg({ original: '0000:00:00 00:00:00' }))).toBeNull()
  expect(exifDay(jpeg({ original: '2026:12:17 11:30:00' }).slice(0, 30))).toBeNull()
  expect(exifDay(new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer)).toBeNull()
  expect(exifDay(new ArrayBuffer(0))).toBeNull()
})

test('takenDayOf: EXIF prima, poi data del file, mai nel futuro', async () => {
  const now = new Date('2026-12-21T20:00:00Z')
  const withExif = new File([jpeg({ original: '2026:12:17 11:30:00' })], 'a.jpg', { lastModified: now.getTime() })
  expect(await takenDayOf(withExif, now)).toBe('2026-12-17')
  const noExif = new File([jpeg({})], 'b.jpg', { lastModified: new Date('2026-12-17T10:00:00Z').getTime() })
  expect(await takenDayOf(noExif, now)).toBe('2026-12-17')
  const future = new File([jpeg({})], 'c.jpg', { lastModified: new Date('2027-01-01T10:00:00Z').getTime() })
  expect(await takenDayOf(future, now)).toBeNull()
})
