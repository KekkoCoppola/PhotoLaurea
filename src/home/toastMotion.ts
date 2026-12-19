// Motion of the brindisi: two flutes sweep in, clink, recoil, drift away. Everything is a pure
// function of time (ms since the double tap), in design units (one flute is 140 tall).
// The origin is the point where the glasses touch; y grows downwards, as on the canvas.

export const CLINK_MS = 460 // the glasses touch
export const HOLD_MS = 45 // everything freezes for a beat: the hit reads as a hit
export const LEAVE_MS = 1600 // they start to drift apart and fade
export const END_MS = 2300

export const FOOT_Y = 140
export const BOWL_BOTTOM_Y = 84
export const LEVEL_Y = 23 // champagne surface, from the rim
export const MAX_SLOSH = 0.46

export type Side = -1 | 1 // left glass, right glass
export type Pose = { x: number; y: number; rot: number; alpha: number } // where the rim's centre goes

const rad = (deg: number) => (deg * Math.PI) / 180
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
export const smooth = (u: number) => { const v = clamp(u, 0, 1); return v * v * (3 - 2 * v) }
const lerp = (a: number, b: number, u: number) => a + (b - a) * u

/* ---------- the flute's outline (right half, rim at y = 0) ---------- */
type Point = readonly [number, number]
const SEGMENTS: [Point, Point, Point, Point][] = [
  [[14.5, 0], [16.4, 12], [17.5, 24], [17.2, 36]],
  [[17.2, 36], [16.8, 57], [8.6, 74], [2.7, BOWL_BOTTOM_Y]],
  [[2.7, BOWL_BOTTOM_Y], [1.4, 88], [1.2, 96], [1.2, 106]],
  [[1.2, 106], [1.2, 122], [1.3, 130], [2.6, 134]],
  [[2.6, 134], [5, 137.2], [13, 138.2], [19, 139.6]],
]
const SAMPLES = 24

export const OUTLINE: Point[] = SEGMENTS.flatMap(([a, b, c, d], s) =>
  Array.from({ length: s ? SAMPLES : SAMPLES + 1 }, (_, i): Point => {
    const t = (s ? i + 1 : i) / SAMPLES
    const m = 1 - t
    const at = (k: 0 | 1) => m * m * m * a[k] + 3 * m * m * t * b[k] + 3 * m * t * t * c[k] + t * t * t * d[k]
    return [at(0), at(1)]
  }),
)

export function halfWidthAt(y: number): number {
  const i = OUTLINE.findIndex(p => p[1] >= y)
  if (i < 0) return OUTLINE[OUTLINE.length - 1][0]
  if (i === 0) return OUTLINE[0][0]
  const [x0, y0] = OUTLINE[i - 1]
  const [x1, y1] = OUTLINE[i]
  return lerp(x0, x1, (y - y0) / (y1 - y0))
}

// The outermost point of a glass leaning inwards by `lean`: how far it reaches, and at what height.
function reach(lean: number): { x: number; y: number } {
  const cos = Math.cos(lean)
  const sin = Math.sin(lean)
  let best = { x: -Infinity, y: 0 }
  for (const [x, y] of OUTLINE) {
    const across = x * cos - y * sin
    if (across > best.x) best = { x: across, y: x * sin + y * cos }
  }
  return best
}

/* ---------- the two glasses ---------- */
// Slightly different on each side: two hands, not a mirror.
const HANDS = {
  [-1]: { start: rad(-7), hit: rad(17), rest: rad(11), drop: 44 },
  [1]: { start: rad(-5), hit: rad(13), rest: rad(8), drop: 58 },
} as const
const CONTACT_Y = { [-1]: reach(HANDS[-1].hit).y, [1]: reach(HANDS[1].hit).y } as const

const TRAVEL = 128
const REST_GAP = 6

export function poseAt(ms: number, side: Side): Pose {
  const hand = HANDS[side]
  let lean: number
  let gap: number
  let y: number
  let alpha: number
  if (ms < CLINK_MS) {
    // Starts from rest and is still moving when it hits: no braking before the clink.
    const u = clamp(ms / CLINK_MS, 0, 1)
    const p = 1.6 * u * u - 0.6 * u * u * u
    gap = TRAVEL * (1 - p)
    lean = lerp(hand.start, hand.hit, p * Math.sqrt(p))
    y = hand.drop * (1 - p) * (1 - p)
    alpha = smooth(u / 0.42)
  } else {
    const t = Math.max(0, ms - CLINK_MS - HOLD_MS) / 1000
    const recoil = 1 - Math.exp(-6.5 * t) * Math.cos(13 * t)
    const ringing = rad(0.55) * Math.exp(-10 * t) * Math.sin(2 * Math.PI * 12 * t)
    const leave = clamp((ms - LEAVE_MS) / (END_MS - LEAVE_MS), 0, 1)
    gap = REST_GAP * recoil + 30 * leave * leave
    lean = lerp(hand.hit, hand.rest, recoil) + ringing - rad(7) * smooth(leave)
    y = -5 * smooth(t / 1.1) - 14 * leave * leave
    alpha = 1 - smooth(leave / 0.85)
  }
  return {
    x: side * (reach(lean).x + gap),
    y: y - CONTACT_Y[side],
    rot: -side * lean,
    alpha,
  }
}

/* ---------- champagne: a damped surface pushed around by the glass ---------- */
const STEP_MS = 1000 / 240
const SLOSH_W = 2 * Math.PI * 2.3
const SLOSH_DAMPING = 0.16

function buildSlosh(side: Side): Float32Array {
  const dt = STEP_MS / 1000
  const out = new Float32Array(Math.ceil(END_MS / STEP_MS) + 2)
  let tilt = 0
  let speed = 0
  let before = 0
  let hit = false
  for (let i = 1; i < out.length; i++) {
    const ms = i * STEP_MS
    if (ms >= CLINK_MS && ms < CLINK_MS + HOLD_MS) {
      out[i] = tilt
      continue
    }
    let v = (poseAt(ms, side).x - poseAt(ms - STEP_MS, side).x) / dt
    if (!hit && ms >= CLINK_MS + HOLD_MS) {
      hit = true
      speed -= before * 0.0135 // the glass stops, the champagne does not
      before = v
    }
    if (hit && ms > LEAVE_MS) v = before // leaving is gentle: it does not stir it again
    const push = clamp((v - before) / dt / 5500, -0.4, 0.4)
    before = v
    speed += (SLOSH_W * SLOSH_W * (push - tilt) - 2 * SLOSH_DAMPING * SLOSH_W * speed) * dt
    tilt += speed * dt
    if (Math.abs(tilt) > MAX_SLOSH) {
      tilt = clamp(tilt, -MAX_SLOSH, MAX_SLOSH)
      speed = 0
    }
    out[i] = tilt
  }
  return out
}

const tables: Partial<Record<Side, Float32Array>> = {}

// Angle of the surface against the horizon (0 = level; positive = higher on the left).
export function sloshAt(ms: number, side: Side): number {
  const table = (tables[side] ??= buildSlosh(side))
  const at = clamp(ms / STEP_MS, 0, table.length - 2)
  const i = Math.floor(at)
  return lerp(table[i], table[i + 1], at - i)
}

/* ---------- light and particles ---------- */
// 1 at the clink, gone within half a second.
export function flashAt(ms: number): number {
  if (ms < CLINK_MS) return 0
  return Math.exp(-Math.max(0, ms - CLINK_MS - HOLD_MS) / 120)
}

// Same "random" every time: the animation is composed, not rolled.
function seeded(seed: number) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export type Particle = { x: number; y: number; r: number; alpha: number; angle: number; stretch: number }

const random = seeded(26)
const between = (lo: number, hi: number) => lo + (hi - lo) * random()

const DROPS = Array.from({ length: 13 }, (_, i) => ({
  x: (i % 2 ? 1 : -1) * between(2, 9),
  vx: (i % 2 ? 1 : -1) * between(25, 165),
  vy: -between(110, 340),
  r: between(0.6, 1.9),
  life: between(480, 860),
}))
const GRAVITY = 820

// Champagne leaping off the two rims.
export function dropsAt(ms: number): Particle[] {
  const since = ms - CLINK_MS - HOLD_MS
  if (since <= 0) return []
  const t = since / 1000
  return DROPS.filter(d => since < d.life).map(d => {
    const vy = d.vy + GRAVITY * t
    return {
      x: d.x + d.vx * t,
      y: -3 + d.vy * t + (GRAVITY * t * t) / 2,
      r: d.r,
      alpha: 1 - smooth((since / d.life - 0.6) / 0.4),
      angle: Math.atan2(vy, d.vx),
      stretch: 1 + Math.min(0.9, Math.hypot(d.vx, vy) / 420),
    }
  })
}

const DUST = Array.from({ length: 34 }, (_, i) => {
  const soft = i % 5 === 0 // a few large, out of focus
  return {
    soft,
    angle: between(-Math.PI, 0) + between(-0.35, 0.35),
    far: between(24, 118),
    rise: between(8, 30),
    sway: between(2, 7),
    phase: between(0, Math.PI * 2),
    r: soft ? between(5, 10) : between(0.5, 1.5),
    life: between(900, 1750),
  }
})

// Gold dust: thrown by the clink, slowed by the air, then floating up.
export function dustAt(ms: number): (Particle & { soft: boolean })[] {
  const since = ms - CLINK_MS - HOLD_MS
  if (since <= 0) return []
  const t = since / 1000
  return DUST.filter(d => since < d.life).map(d => {
    const out = d.far * (1 - Math.exp(-4.2 * t))
    const k = since / d.life
    const twinkle = d.soft ? 1 : 0.65 + 0.35 * Math.sin(d.phase + t * 11)
    return {
      soft: d.soft,
      x: Math.cos(d.angle) * out + Math.sin(d.phase + t * 2.2) * d.sway * k,
      y: Math.sin(d.angle) * out * 0.85 - d.rise * t,
      r: d.r,
      alpha: smooth(k / 0.08) * (1 - smooth((k - 0.35) / 0.65)) * twinkle,
      angle: 0,
      stretch: 1,
    }
  })
}

const BUBBLES = Array.from({ length: 18 }, () => ({
  lane: between(-0.8, 0.8),
  speed: between(0.5, 1.05),
  phase: random(),
  r: between(0.4, 1.05),
}))

// Bubbles inside a glass (glass coordinates); the clink shakes them loose.
export function bubblesAt(ms: number, side: Side): Particle[] {
  const shaken = 620 * (1 - Math.exp(-Math.max(0, ms - CLINK_MS - HOLD_MS) / 260))
  return BUBBLES.map((b, i) => {
    const k = (b.phase + ((ms + shaken) / 1000) * b.speed + (side > 0 ? 0.37 : 0)) % 1
    const y = lerp(BOWL_BOTTOM_Y - 5, LEVEL_Y, k)
    return {
      x: b.lane * halfWidthAt(y) * 0.82 + Math.sin(k * 9 + i) * 0.5,
      y,
      r: b.r * (0.6 + 0.6 * k),
      alpha: 0.85 * smooth(k / 0.12),
      angle: 0,
      stretch: 1,
    }
  })
}

/* ---------- where it goes on the photo ---------- */
// Size from the photo, and a clink point near the tap that keeps both glasses on it.
export function placeToast(x: number, y: number, w: number, h: number) {
  const scale = clamp(Math.min(w / 290, h / 185), 0.78, 1.3)
  const fit = (v: number, before: number, after: number, size: number) =>
    size < before + after ? before + (size - before - after) / 2 : clamp(v, before, size - after)
  return {
    scale,
    x: fit(x, 80 * scale, 80 * scale, w),
    y: fit(y, 26 * scale, 148 * scale, h),
  }
}
