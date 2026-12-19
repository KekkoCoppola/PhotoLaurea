import { describe, expect, it } from 'vitest'
import {
  CLINK_MS, END_MS, HOLD_MS, LEAVE_MS, MAX_SLOSH, OUTLINE,
  dropsAt, dustAt, flashAt, halfWidthAt, placeToast, poseAt, sloshAt, type Side,
} from './toastMotion'

// The glass's inner edge on the canvas: rightmost point of the left one, leftmost of the right one.
function edge(ms: number, side: Side): number {
  const p = poseAt(ms, side)
  const xs = OUTLINE.map(([x, y]) => p.x + -side * x * Math.cos(p.rot) - y * Math.sin(p.rot))
  return side < 0 ? Math.max(...xs) : Math.min(...xs)
}

describe('the two glasses', () => {
  it('touch exactly at the clink', () => {
    expect(edge(CLINK_MS, -1)).toBeCloseTo(0, 5)
    expect(edge(CLINK_MS, 1)).toBeCloseTo(0, 5)
  })

  it('never pass through each other', () => {
    for (let ms = 0; ms <= END_MS; ms += 5) {
      expect(edge(ms, 1) - edge(ms, -1)).toBeGreaterThanOrEqual(-1e-6)
    }
  })

  it('move without jumps', () => {
    for (const side of [-1, 1] as const) {
      for (let ms = 4; ms <= END_MS; ms += 4) {
        const a = poseAt(ms - 4, side)
        const b = poseAt(ms, side)
        expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeLessThan(4)
        expect(Math.abs(b.rot - a.rot)).toBeLessThan(0.03)
      }
    }
  })

  it('appear from nothing and fade to nothing', () => {
    expect(poseAt(0, -1).alpha).toBe(0)
    expect(poseAt(CLINK_MS, -1).alpha).toBe(1)
    expect(poseAt(LEAVE_MS, 1).alpha).toBe(1)
    expect(poseAt(END_MS, 1).alpha).toBe(0)
  })
})

describe('champagne', () => {
  it('surges towards the other glass after the clink, then calms down', () => {
    const peak = (side: Side) => {
      const v = Array.from({ length: 40 }, (_, i) => sloshAt(CLINK_MS + HOLD_MS + i * 5, side))
      return v.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a))
    }
    expect(peak(-1)).toBeLessThan(-0.15) // left glass: higher on the right
    expect(peak(1)).toBeGreaterThan(0.15)
    expect(Math.abs(sloshAt(LEAVE_MS, -1))).toBeLessThan(0.1)
  })

  it('stays in the glass', () => {
    for (let ms = 0; ms <= END_MS; ms += 5) expect(Math.abs(sloshAt(ms, -1))).toBeLessThanOrEqual(MAX_SLOSH + 1e-6)
  })
})

describe('light and particles', () => {
  it('start with the clink and are over by the end', () => {
    expect(flashAt(CLINK_MS - 1)).toBe(0)
    expect(flashAt(CLINK_MS)).toBe(1)
    expect(flashAt(END_MS)).toBeLessThan(0.001)
    expect(dropsAt(CLINK_MS)).toEqual([])
    expect(dustAt(CLINK_MS + 300).length).toBeGreaterThan(20)
    expect(dustAt(END_MS)).toEqual([])
    expect(dropsAt(END_MS)).toEqual([])
  })
})

describe('placeToast', () => {
  it('keeps the tapped point when there is room', () => {
    expect(placeToast(170, 200, 335, 440)).toMatchObject({ x: 170, y: 200 })
  })

  it('moves in from the corners so both glasses stay on the photo', () => {
    const p = placeToast(2, 438, 335, 440)
    expect(p.x).toBeCloseTo(80 * p.scale)
    expect(p.y).toBeCloseTo(440 - 148 * p.scale)
  })

  it('shrinks on a panorama', () => {
    expect(placeToast(100, 100, 335, 167).scale).toBeLessThan(1)
  })
})

it('halfWidthAt follows the outline', () => {
  expect(halfWidthAt(0)).toBe(14.5)
  expect(halfWidthAt(36)).toBeCloseTo(17.2, 1)
  expect(halfWidthAt(100)).toBeLessThan(1.5)
})
