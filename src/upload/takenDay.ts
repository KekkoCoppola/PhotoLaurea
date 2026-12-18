// The day a photo was taken, read on the phone from the original file: compression re-encodes the
// photo and drops its EXIF, so the backend would only see the upload day. Sent as takenDay.
import { romeDay } from '../home/events'

const HEAD_BYTES = 128 * 1024 // EXIF sits at the start of a JPEG (APP1 is at most 64 KB)

const TAG_DATETIME = 0x0132 // IFD0: last change, usually the capture time
const TAG_EXIF_IFD = 0x8769
const TAG_DATETIME_ORIGINAL = 0x9003

// 'YYYY:MM:DD HH:MM:SS' → 'YYYY-MM-DD', or null if it is not a real day.
function dayOf(exifTime: string): string | null {
  const m = /^(\d{4}):(\d{2}):(\d{2})/.exec(exifTime)
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const date = new Date(Date.UTC(y, mo - 1, d))
  const real = y > 1970 && date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d
  return real ? `${m[1]}-${m[2]}-${m[3]}` : null
}

// Capture day from a JPEG's EXIF (DateTimeOriginal, else DateTime); null for anything else.
export function exifDay(buf: ArrayBuffer): string | null {
  try {
    const v = new DataView(buf)
    if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return null
    let off = 2
    while (off + 4 <= v.byteLength) {
      if (v.getUint8(off) !== 0xff) return null
      const marker = v.getUint8(off + 1)
      if (marker === 0xda || marker === 0xd9) return null // image data: no metadata after this
      const length = v.getUint16(off + 2)
      if (marker === 0xe1 && v.getUint32(off + 4) === 0x45786966) return tiffDay(v, off + 10) // "Exif"
      off += 2 + length
    }
    return null
  } catch {
    return null // truncated: a read ran past the end
  }
}

function tiffDay(v: DataView, start: number): string | null {
  const little = v.getUint16(start) === 0x4949
  const u16 = (at: number) => v.getUint16(start + at, little)
  const u32 = (at: number) => v.getUint32(start + at, little)
  // tag → its value field (for a 20-byte ASCII date: the offset of the text)
  const ifd = (at: number) => {
    const tags = new Map<number, number>()
    for (let i = 0, n = u16(at); i < n; i++) tags.set(u16(at + 2 + i * 12), u32(at + 2 + i * 12 + 8))
    return tags
  }
  const text = (at: number) => {
    let s = ''
    for (let i = 0; i < 19; i++) s += String.fromCharCode(v.getUint8(start + at + i))
    return s
  }
  const ifd0 = ifd(u32(4))
  const exifAt = ifd0.get(TAG_EXIF_IFD)
  const original = exifAt === undefined ? undefined : ifd(exifAt).get(TAG_DATETIME_ORIGINAL)
  for (const at of [original, ifd0.get(TAG_DATETIME)]) {
    const day = at === undefined ? null : dayOf(text(at))
    if (day) return day
  }
  return null
}

// EXIF first; else the file's date (on Android often when it was taken or received), never in the future.
export async function takenDayOf(file: File, now: Date = new Date()): Promise<string | null> {
  try {
    const day = exifDay(await file.slice(0, HEAD_BYTES).arrayBuffer())
    if (day) return day
  } catch {
    // unreadable: fall back to the file's date
  }
  const t = file.lastModified
  return t > 0 && t <= now.getTime() ? romeDay(new Date(t)) : null
}
