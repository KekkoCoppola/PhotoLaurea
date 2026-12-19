import { useEffect, useLayoutEffect, useRef } from 'react'
import { CLINK_MS, END_MS, placeToast } from './toastMotion'
import { BOX, drawToast, paintVeil, sizeToast, toastPixels } from './toastPaint'
import './ToastBurst.css'

export type Burst = { key: number; x: number; y: number; w: number; h: number } // the tap, and the photo's size (px)

const STILL_AT_MS = 1400 // reduced motion: the glasses at rest, fading in and out
const STILL_MS = 1500

// The brindisi over the photo: the photo dims a little, two flutes clink near the tap.
// leaving: another double tap has started a new one, this one makes way (and clinks no more).
export default function ToastBurst({ burst, leaving, onClink, onDone }: {
  burst: Burst
  leaving: boolean
  onClink: () => void // the glasses touch, right now
  onDone: (key: number) => void
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const veilRef = useRef<HTMLCanvasElement>(null)
  const leavingRef = useRef(leaving)
  useEffect(() => { leavingRef.current = leaving }, [leaving])
  const at = placeToast(burst.x, burst.y, burst.w, burst.h)

  useLayoutEffect(() => {
    if (veilRef.current) paintVeil(veilRef.current, at.x, at.y, burst.w, burst.h)
  }, [at.x, at.y, burst.w, burst.h])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const px = toastPixels(at.scale)
    sizeToast(canvas, px)

    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      drawToast(ctx, STILL_AT_MS, px, true)
      onClink()
      const t = window.setTimeout(() => onDone(burst.key), STILL_MS)
      return () => window.clearTimeout(t)
    }

    let start = 0
    let clinked = false
    let raf = requestAnimationFrame(function frame(now) {
      start ||= now
      const ms = now - start
      if (ms >= END_MS) {
        onDone(burst.key)
        return
      }
      drawToast(ctx, ms, px)
      if (ms >= CLINK_MS && !clinked) {
        clinked = true
        if (!leavingRef.current) onClink()
      }
      raf = requestAnimationFrame(frame)
    })
    return () => cancelAnimationFrame(raf)
  }, [burst.key, at.scale, onClink, onDone])

  return (
    <div className={`toast-burst${leaving ? ' is-leaving' : ''}`} aria-hidden="true">
      <canvas className="toast-burst__veil" ref={veilRef} style={{ animationDuration: `${END_MS}ms` }} />
      <canvas
        ref={canvasRef}
        style={{
          left: at.x - BOX.left * at.scale,
          top: at.y - BOX.top * at.scale,
          width: (BOX.left + BOX.right) * at.scale,
          height: (BOX.top + BOX.bottom) * at.scale,
        }}
      />
    </div>
  )
}
