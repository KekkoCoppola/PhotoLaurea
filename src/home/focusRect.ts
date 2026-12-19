// Where the open card sits: centred and large, with a strip on its right for the brindisi.

export type CardRect = { left: number; top: number; width: number; height: number }

export const SIDE_SPACE = 58 // right of the card: the glasses and their number
export const ACTIONS_SPACE = 64 // under the card: the owner's actions
const LEFT_MARGIN = 14

// Keeps the photo's own proportions. On a phone the card moves left just enough to free the strip.
export function focusRect(ratio: number, withActions: boolean, vw: number, vh: number): CardRect {
  const r = Math.min(2.2, Math.max(0.5, ratio))
  const width = Math.min(vw - LEFT_MARGIN - SIDE_SPACE, 440, (vh * (withActions ? 0.64 : 0.7)) / r)
  const height = width * r
  return {
    left: Math.min((vw - width) / 2, vw - SIDE_SPACE - width),
    top: (vh - height - (withActions ? ACTIONS_SPACE : 0)) / 2,
    width,
    height,
  }
}
