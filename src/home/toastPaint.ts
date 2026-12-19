import {
  BOWL_BOTTOM_Y, CLINK_MS, FOOT_Y, HOLD_MS, LEVEL_Y, OUTLINE,
  bubblesAt, clamp, dropsAt, dustAt, flashAt, halfWidthAt, placeToast, poseAt, sloshAt, type Side,
} from './toastMotion'

// Paints the brindisi on a canvas: clear crystal, champagne, the flash of the clink.
// Every piece is painted once, by the CPU; a frame only copies those pictures. Gradients, curved
// clips and shadows drawn live made the GPU compile a program for each on the very first toast,
// and the animation froze for over half a second.

// Canvas area around the clink point, in design units.
export const BOX = { left: 175, right: 175, top: 165, bottom: 190 }

// Sprite area around one glass (rim's centre at 0,0).
const SPRITE = { x: -34, y: -14, w: 68, h: 178 }
const WALL = 1.1 // glass thickness

type Ctx = CanvasRenderingContext2D
function surface(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(w)
  canvas.height = Math.ceil(h)
  return [canvas, canvas.getContext('2d', { willReadFrequently: true })!] // = keep it on the CPU
}

// Closed silhouette down to `bottom`, pulled in by `inset`.
function silhouette(inset: number, bottom: number): Path2D {
  const side = OUTLINE.filter(p => p[1] <= bottom).map(([x, y]) => [Math.max(0.2, x - inset), y] as const)
  const path = new Path2D()
  path.moveTo(-side[0][0], side[0][1])
  side.forEach(([x, y]) => path.lineTo(-x, y))
  for (let i = side.length - 1; i >= 0; i--) path.lineTo(side[i][0], side[i][1])
  path.closePath()
  return path
}

// A streak of light that follows the wall, `inset` in from the edge on one side.
function streak(side: Side, inset: number, width: number, from: number, to: number): Path2D {
  const pts = OUTLINE.filter(p => p[1] >= from && p[1] <= to)
  const path = new Path2D()
  pts.forEach(([x, y], i) => (i ? path.lineTo(side * (x - inset), y) : path.moveTo(side * (x - inset), y)))
  for (let i = pts.length - 1; i >= 0; i--) {
    const k = i / (pts.length - 1)
    path.lineTo(side * (pts[i][0] - inset - width * Math.sin(Math.PI * k)), pts[i][1]) // tapers at both ends
  }
  path.closePath()
  return path
}

function across(c: Ctx, half: number, stops: [number, string][]) {
  const g = c.createLinearGradient(-half, 0, half, 0)
  stops.forEach(([at, color]) => g.addColorStop(at, color))
  return g
}
function down(c: Ctx, y0: number, y1: number, stops: [number, string][]) {
  const g = c.createLinearGradient(0, y0, 0, y1)
  stops.forEach(([at, color]) => g.addColorStop(at, color))
  return g
}

function paintBack(c: Ctx, px: number) {
  // Soft shadow on the photo: the shape itself is drawn out of view.
  c.save()
  c.shadowColor = 'rgb(18 9 0 / 0.5)'
  c.shadowBlur = 9 * px
  c.shadowOffsetX = 1000 * px
  c.shadowOffsetY = 6 * px
  c.translate(-1000, 0)
  c.globalAlpha = 0.6
  c.fill(silhouette(0, FOOT_Y))
  c.restore()

  // Body: almost nothing in the middle, brighter where the wall turns away.
  c.fillStyle = across(c, 17.5, [
    [0, 'rgb(255 255 255 / 0.42)'], [0.12, 'rgb(255 255 255 / 0.14)'], [0.4, 'rgb(255 255 255 / 0.05)'],
    [0.75, 'rgb(255 255 255 / 0.07)'], [0.92, 'rgb(255 255 255 / 0.16)'], [1, 'rgb(255 255 255 / 0.38)'],
  ])
  c.fill(silhouette(0, BOWL_BOTTOM_Y))

  // Far side of the rim.
  c.beginPath()
  c.ellipse(0, 0, 14.5, 2.9, 0, Math.PI, Math.PI * 2)
  c.strokeStyle = 'rgb(255 255 255 / 0.55)'
  c.lineWidth = 0.7
  c.stroke()
}

function paintFront(c: Ctx) {
  // Stem: a thin rod of glass, dark core between two bright edges.
  c.save()
  c.beginPath()
  c.rect(-6, BOWL_BOTTOM_Y - 1.5, 12, 53.5) // overlaps the end of the champagne: no gap between the two
  c.clip()
  c.fillStyle = across(c, 2.4, [
    [0, 'rgb(255 255 255 / 0.95)'], [0.3, 'rgb(255 255 255 / 0.35)'], [0.55, 'rgb(120 96 66 / 0.35)'],
    [0.75, 'rgb(255 255 255 / 0.5)'], [1, 'rgb(255 255 255 / 0.9)'],
  ])
  c.fill(silhouette(0, FOOT_Y))
  // the champagne's colour runs into the top of the stem
  c.fillStyle = down(c, BOWL_BOTTOM_Y - 1.5, BOWL_BOTTOM_Y + 20, [[0, 'rgb(206 138 48 / 0.95)'], [0.3, 'rgb(232 168 70 / 0.6)'], [1, 'rgb(255 190 70 / 0)']])
  c.fill(silhouette(0, FOOT_Y))
  c.restore()

  // Foot: a disc seen from just above.
  const foot = c.createRadialGradient(0, FOOT_Y - 2, 1, 0, FOOT_Y, 19)
  foot.addColorStop(0, 'rgb(255 255 255 / 0.75)')
  foot.addColorStop(0.3, 'rgb(255 255 255 / 0.18)')
  foot.addColorStop(0.8, 'rgb(255 255 255 / 0.22)')
  foot.addColorStop(1, 'rgb(255 255 255 / 0.6)')
  c.fillStyle = foot
  c.beginPath()
  c.ellipse(0, FOOT_Y, 19, 3.7, 0, 0, Math.PI * 2)
  c.fill()
  c.lineWidth = 0.6
  c.strokeStyle = 'rgb(255 255 255 / 0.55)'
  c.stroke()
  c.beginPath()
  c.ellipse(0, FOOT_Y, 18.6, 3.5, 0, Math.PI * 0.12, Math.PI * 0.72)
  c.lineWidth = 1
  c.strokeStyle = 'rgb(255 255 255 / 0.95)'
  c.stroke()

  // Edges of the bowl.
  c.lineWidth = 0.75
  c.strokeStyle = down(c, 0, BOWL_BOTTOM_Y, [[0, 'rgb(255 255 255 / 0.95)'], [0.6, 'rgb(255 255 255 / 0.6)'], [1, 'rgb(255 255 255 / 0.85)']])
  for (const side of [-1, 1]) {
    c.beginPath()
    OUTLINE.filter(p => p[1] <= BOWL_BOTTOM_Y).forEach(([x, y], i) => (i ? c.lineTo(side * x, y) : c.moveTo(side * x, y)))
    c.stroke()
  }

  // Reflections: a window on the left, a thin return on the right.
  c.fillStyle = down(c, 5, 66, [[0, 'rgb(255 255 255 / 0)'], [0.14, 'rgb(255 255 255 / 0.9)'], [0.6, 'rgb(255 255 255 / 0.55)'], [1, 'rgb(255 255 255 / 0)']])
  c.fill(streak(-1, 3, 4, 5, 66))
  c.fillStyle = down(c, 10, 58, [[0, 'rgb(255 255 255 / 0)'], [0.3, 'rgb(255 255 255 / 0.6)'], [1, 'rgb(255 255 255 / 0)']])
  c.fill(streak(1, 2.4, 1.5, 10, 58))

  // Near side of the rim.
  c.beginPath()
  c.ellipse(0, 0, 14.5, 2.9, 0, 0, Math.PI)
  c.lineWidth = 0.95
  c.strokeStyle = across(c, 14.5, [[0, 'rgb(255 255 255 / 0.75)'], [0.28, '#fff'], [0.6, 'rgb(255 255 255 / 0.7)'], [1, 'rgb(255 255 255 / 0.95)']])
  c.stroke()
}

// The champagne fills the whole bowl here; each frame shows only what is under the surface.
function paintLiquid(c: Ctx) {
  const inside = silhouette(WALL, BOWL_BOTTOM_Y)
  c.fillStyle = across(c, 16.5, [
    [0, '#b0660f'], [0.13, '#e39a2b'], [0.36, '#ffdf8e'], [0.56, '#ffcb5e'], [0.84, '#dc8c20'], [1, '#a35a0b'],
  ])
  c.fill(inside)
  c.fillStyle = down(c, LEVEL_Y - 8, BOWL_BOTTOM_Y, [
    [0, 'rgb(255 246 214 / 0.6)'], [0.35, 'rgb(255 236 180 / 0.08)'], [0.7, 'rgb(140 70 0 / 0.1)'], [1, 'rgb(120 55 0 / 0.42)'],
  ])
  c.fill(inside)
}

// Laid over it while the clink lights it: cream near the rim, still amber at the bottom.
function paintLit(c: Ctx) {
  c.fillStyle = down(c, LEVEL_Y - 8, BOWL_BOTTOM_Y, [[0, 'rgb(255 244 214 / 0.62)'], [0.7, 'rgb(255 226 160 / 0)']])
  c.fill(silhouette(WALL, BOWL_BOTTOM_Y))
}

// The surface seen from just above: a pale disc with a bright meniscus.
const TOP = { half: 16, x: 17, y: 4 } // ellipse half width, and half the sprite
function paintTop(c: Ctx) {
  c.beginPath()
  c.ellipse(0, 0, TOP.half, 2.9, 0, 0, Math.PI * 2)
  c.fillStyle = across(c, TOP.half, [[0, '#f0bd55'], [0.4, '#fff3cf'], [1, '#f2c565']])
  c.fill()
  c.lineWidth = 0.8
  c.strokeStyle = 'rgb(255 253 244 / 0.9)'
  c.stroke()
}

type GlassSprites = Record<'back' | 'liquid' | 'lit' | 'top' | 'front', HTMLCanvasElement>
let cached: { px: number; sprites: GlassSprites } | null = null
function glassSprites(px: number): GlassSprites {
  if (cached?.px === px) return cached.sprites
  const make = (paint: (c: Ctx) => void, at = SPRITE) => {
    const [canvas, c] = surface(at.w * px, at.h * px)
    c.setTransform(px, 0, 0, px, -at.x * px, -at.y * px)
    paint(c)
    return canvas
  }
  const sprites = {
    back: make(c => paintBack(c, px)),
    liquid: make(paintLiquid),
    lit: make(paintLit),
    top: make(paintTop, { x: -TOP.x, y: -TOP.y, w: TOP.x * 2, h: TOP.y * 2 }),
    front: make(paintFront),
  }
  cached = { px, sprites }
  return sprites
}

type LightSprites = Record<'glow' | 'disc' | 'wave' | 'bubble' | 'drop', HTMLCanvasElement>
let lights: LightSprites | null = null
function lightSprites(): LightSprites {
  if (lights) return lights
  const round = (size: number, stops: [number, string][], cx = 0.5, cy = 0.5) => {
    const [canvas, c] = surface(size, size)
    const g = c.createRadialGradient(size * cx, size * cy, 0, size / 2, size / 2, size / 2)
    stops.forEach(([at, color]) => g.addColorStop(at, color))
    c.fillStyle = g
    c.fillRect(0, 0, size, size)
    return canvas
  }
  lights = {
    glow: round(128, [[0, 'rgb(255 252 240)'], [0.12, 'rgb(255 240 200 / 0.85)'], [0.35, 'rgb(255 205 110 / 0.28)'], [1, 'rgb(255 180 60 / 0)']]),
    disc: round(64, [[0, 'rgb(255 214 130 / 0.75)'], [0.45, 'rgb(255 214 130 / 0.6)'], [1, 'rgb(255 214 130 / 0)']]),
    wave: round(256, [[0, 'rgb(255 222 150 / 0)'], [0.62, 'rgb(255 222 150 / 0)'], [0.89, 'rgb(255 226 165)'], [1, 'rgb(255 222 150 / 0)']]),
    bubble: round(24, [[0, 'rgb(255 250 232 / 0.85)'], [0.8, 'rgb(255 250 232 / 0.85)'], [1, 'rgb(255 250 232 / 0)']]),
    drop: round(48, [[0, '#fffdf4'], [0.22, '#fff0c4'], [0.5, '#ffcf6b'], [0.86, '#f0a838'], [1, 'rgb(240 168 56 / 0)']], 0.6, 0.38),
  }
  return lights
}

// Paints the pieces before the first double tap (w, h: the photo's size on screen).
export function prepareToast(w: number, h: number) {
  glassSprites(toastPixels(placeToast(0, 0, w, h).scale))
  lightSprites()
}

// The shade over the photo (w, h: its size), lighter around the clink at x, y. Painted small and
// stretched: as a CSS gradient it froze the first toast for a quarter of a second.
export function paintVeil(canvas: HTMLCanvasElement, x: number, y: number, w: number, h: number) {
  canvas.width = Math.ceil(w / 4)
  canvas.height = Math.ceil(h / 4)
  const c = canvas.getContext('2d', { willReadFrequently: true })
  if (!c) return
  c.scale(canvas.width / w, canvas.height / h)
  const g = c.createRadialGradient(x, y, 0, x, y, 0.75 * Math.hypot(Math.max(x, w - x), Math.max(y, h - y)))
  g.addColorStop(0, 'rgb(40 24 8 / 0.34)')
  g.addColorStop(1, 'rgb(14 8 3 / 0.56)')
  c.fillStyle = g
  c.fillRect(0, 0, w, h)
}

export function sizeToast(canvas: HTMLCanvasElement, px: number) {
  canvas.width = Math.round((BOX.left + BOX.right) * px)
  canvas.height = Math.round((BOX.top + BOX.bottom) * px)
}

// Canvas pixels per design unit: sharp, but no more than phones can show.
export const toastPixels = (scale: number) => scale * Math.min(window.devicePixelRatio || 1, 2.5)

const copy = (c: Ctx, img: HTMLCanvasElement, x: number, y: number, rx: number, ry: number) =>
  c.drawImage(img, x - rx, y - ry, rx * 2, ry * 2)

function paintChampagne(c: Ctx, side: Side, ms: number, rot: number, flash: number, alpha: number, s: GlassSprites) {
  const angle = sloshAt(ms, side) - rot // the glass leans, the surface stays with the horizon
  const slope = Math.tan(angle)
  const level = (x: number) => LEVEL_Y + slope * x

  c.save()
  c.beginPath()
  c.moveTo(-24, level(-24))
  c.lineTo(24, level(24))
  c.lineTo(24, BOWL_BOTTOM_Y)
  c.lineTo(-24, BOWL_BOTTOM_Y)
  c.clip()
  c.drawImage(s.liquid, SPRITE.x, SPRITE.y, SPRITE.w, SPRITE.h)
  if (flash > 0.01) {
    c.globalAlpha = alpha * flash
    c.drawImage(s.lit, SPRITE.x, SPRITE.y, SPRITE.w, SPRITE.h)
  }
  const { bubble } = lightSprites()
  for (const b of bubblesAt(ms, side)) {
    c.globalAlpha = alpha * b.alpha
    copy(c, bubble, b.x, b.y, b.r, b.r)
  }
  c.restore()

  // The surface reaches from wall to wall, wherever the tilt makes it meet them.
  const wall = (to: Side) => {
    let x = to * TOP.half
    for (let i = 0; i < 4; i++) x = to * (halfWidthAt(level(x)) - WALL)
    return x
  }
  const left = wall(-1)
  const right = wall(1)
  const middle = (left + right) / 2
  const half = (right - left) / 2 / Math.cos(angle)
  c.save()
  c.translate(middle, level(middle))
  c.rotate(angle)
  copy(c, s.top, 0, 0, (TOP.x * half) / TOP.half, TOP.y)
  c.restore()
}

function paintGlass(c: Ctx, side: Side, ms: number, px: number, flash: number) {
  const pose = poseAt(ms, side)
  if (pose.alpha <= 0) return
  const s = glassSprites(px)
  c.save()
  c.globalAlpha = pose.alpha
  c.translate(pose.x, pose.y)
  c.rotate(pose.rot)
  c.drawImage(s.back, SPRITE.x, SPRITE.y, SPRITE.w, SPRITE.h)
  paintChampagne(c, side, ms, pose.rot, flash, pose.alpha, s)
  c.drawImage(s.front, SPRITE.x, SPRITE.y, SPRITE.w, SPRITE.h)
  c.restore()
}

function paintDrops(c: Ctx, ms: number) {
  const { drop } = lightSprites()
  for (const d of dropsAt(ms)) {
    c.save()
    c.globalAlpha = d.alpha
    c.translate(d.x, d.y)
    c.rotate(d.angle)
    copy(c, drop, 0, 0, d.r * d.stretch, d.r / Math.sqrt(d.stretch))
    c.restore()
  }
}

function paintLight(c: Ctx, ms: number, flash: number) {
  const { glow, disc, wave } = lightSprites()
  c.save()
  c.globalCompositeOperation = 'lighter'

  // A soft wave of light: no outline, just a glow that widens and thins out.
  const k = (ms - CLINK_MS - HOLD_MS) / 560
  if (k > 0 && k < 1) {
    const r = 20 + 92 * (1 - (1 - k) ** 3)
    c.globalAlpha = 0.2 * (1 - k) ** 2
    copy(c, wave, 0, 0, r, r)
  }

  if (flash > 0.01) {
    const size = 0.55 + 0.45 * flash
    c.globalAlpha = flash
    copy(c, glow, 0, 0, 62 * size, 62 * size)
    copy(c, glow, 0, 0, 150 * size, 2.6) // long horizontal flare, like through a lens
    copy(c, glow, 0, 0, 2.2, 74 * size)
    c.save()
    c.rotate(Math.PI / 4)
    c.globalAlpha = flash * 0.6
    copy(c, glow, 0, 0, 40 * size, 1.5)
    copy(c, glow, 0, 0, 1.5, 40 * size)
    c.restore()
  }

  for (const d of dustAt(ms)) {
    c.globalAlpha = clamp(d.alpha, 0, 1) * (d.soft ? 0.38 : 1)
    const r = d.soft ? d.r : d.r * 3.4
    copy(c, d.soft ? disc : glow, d.x, d.y, r, r)
  }
  c.restore()
}

// One frame. px: canvas pixels per design unit. still: just the two glasses (reduced motion).
export function drawToast(c: Ctx, ms: number, px: number, still = false) {
  c.setTransform(1, 0, 0, 1, 0, 0)
  c.clearRect(0, 0, c.canvas.width, c.canvas.height)
  c.setTransform(px, 0, 0, px, BOX.left * px, BOX.top * px)
  const flash = still ? 0 : flashAt(ms)
  paintGlass(c, -1, ms, px, flash)
  paintGlass(c, 1, ms, px, flash)
  if (still) return
  paintDrops(c, ms)
  paintLight(c, ms, flash)
}
