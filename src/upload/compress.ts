// Phone photos are 3–8 MB; on the party's network that is the slow part of an upload.
// Big photos are scaled down on the phone first: long side MAX_SIDE, JPEG at QUALITY.
// Anything that goes wrong (cannot decode, not smaller) sends the original instead.

export const MAX_SIDE = 3000
export const QUALITY = 0.9
export const COMPRESS_FROM_BYTES = 1.5 * 1024 * 1024 // smaller photos go as they are

export function shouldCompress(type: string, size: number): boolean {
  return /^image\//.test(type) && type !== 'image/gif' && size >= COMPRESS_FROM_BYTES
}

export function fitWithin(width: number, height: number, max = MAX_SIDE) {
  const scale = Math.min(1, max / Math.max(width, height))
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

export function jpegName(name: string): string {
  return name.replace(/\.[^./]*$/, '') + '.jpg'
}

export async function compressPhoto(file: File): Promise<File> {
  if (!shouldCompress(file.type, file.size)) return file
  try {
    // from-image: apply the EXIF rotation, so portrait shots stay upright
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const { width, height } = fitWithin(bitmap.width, bitmap.height)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.fillStyle = '#fff' // JPEG has no transparency: white, not black, behind transparent PNGs
    ctx.fillRect(0, 0, width, height)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', QUALITY))
    canvas.width = canvas.height = 0 // free the pixels now (iOS keeps canvas memory around)
    if (!blob || blob.size >= file.size) return file
    return new File([blob], jpegName(file.name), { type: 'image/jpeg', lastModified: file.lastModified })
  } catch {
    return file
  }
}
