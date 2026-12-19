import { describe, expect, it } from 'vitest'
import { ACTIONS_SPACE, focusRect, SIDE_SPACE } from './focusRect'

const PHONES = [[360, 640], [375, 667], [390, 844], [430, 932]] as const
const RATIOS = [0.42, 0.56, 1, 1.33, 1.78, 3]

describe('focusRect', () => {
  it('always leaves room for the glasses on the right, inside the screen', () => {
    for (const [vw, vh] of PHONES) for (const ratio of RATIOS) for (const actions of [false, true]) {
      const r = focusRect(ratio, actions, vw, vh)
      expect(r.left).toBeGreaterThanOrEqual(14)
      expect(r.left + r.width + SIDE_SPACE).toBeLessThanOrEqual(vw + 0.01)
      expect(r.top).toBeGreaterThanOrEqual(58) // below the close button
      expect(r.top + r.height + (actions ? ACTIONS_SPACE : 0)).toBeLessThanOrEqual(vh)
    }
  })

  it('stays in the middle of the screen when there is room on both sides', () => {
    const r = focusRect(1.33, false, 1280, 800)
    expect(r.left + r.width / 2).toBeCloseTo(640)
  })

  it('keeps the proportions, within limits', () => {
    const a = focusRect(1.33, false, 390, 844)
    expect(a.height / a.width).toBeCloseTo(1.33)
    const b = focusRect(9, false, 390, 844)
    expect(b.height / b.width).toBeCloseTo(2.2)
  })

  it('sits higher when the owner has buttons below', () => {
    const plain = focusRect(1, false, 390, 844)
    const own = focusRect(1, true, 390, 844)
    expect(own.top).toBeCloseTo(plain.top - ACTIONS_SPACE / 2)
  })
})
