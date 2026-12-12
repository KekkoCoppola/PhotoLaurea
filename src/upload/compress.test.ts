import { expect, test } from 'vitest'
import { COMPRESS_FROM_BYTES, MAX_SIDE, fitWithin, jpegName, shouldCompress } from './compress'

test('fitWithin: riduce il lato lungo a MAX_SIDE mantenendo le proporzioni', () => {
  expect(fitWithin(4032, 3024)).toEqual({ width: 2560, height: 1920 })
  expect(fitWithin(3024, 4032)).toEqual({ width: 1920, height: 2560 })
  expect(fitWithin(8000, 1000)).toEqual({ width: MAX_SIDE, height: 320 })
})

test('fitWithin: le foto già piccole non vengono ingrandite', () => {
  expect(fitWithin(1600, 1200)).toEqual({ width: 1600, height: 1200 })
  expect(fitWithin(2560, 2000)).toEqual({ width: 2560, height: 2000 })
})

test('shouldCompress: solo immagini grandi, mai GIF', () => {
  expect(shouldCompress('image/jpeg', 5_000_000)).toBe(true)
  expect(shouldCompress('image/png', 5_000_000)).toBe(true)
  expect(shouldCompress('image/heic', 5_000_000)).toBe(true)
  expect(shouldCompress('image/jpeg', COMPRESS_FROM_BYTES - 1)).toBe(false)
  expect(shouldCompress('image/gif', 5_000_000)).toBe(false) // animated: keep it
  expect(shouldCompress('video/mp4', 50_000_000)).toBe(false)
  expect(shouldCompress('', 5_000_000)).toBe(false)
})

test('jpegName: cambia estensione in .jpg', () => {
  expect(jpegName('IMG_1234.HEIC')).toBe('IMG_1234.jpg')
  expect(jpegName('foto.png')).toBe('foto.jpg')
  expect(jpegName('senza-estensione')).toBe('senza-estensione.jpg')
  expect(jpegName('IMG_1.jpg')).toBe('IMG_1.jpg')
})
