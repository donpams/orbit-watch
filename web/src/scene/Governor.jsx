import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'

/**
 * Lowers sharpness on slow computers. If that doesn't make it faster, the limit is something
 * else (a battery saver capping the browser at 30 frames a second), so it puts sharpness back.
 */
export default function Governor({ dpr, setDpr }) {
  const s = useRef({ time: 0, frames: 0, before: null, done: false, warm: 0 })
  useFrame((_, dt) => {
    const g = s.current
    if (g.done || document.hidden || dt > 0.5) return
    g.warm += dt
    if (g.warm < 4) return // ignore loading and the opening shot
    g.time += dt
    g.frames++
    if (g.time < 2) return
    const fps = g.frames / g.time
    g.time = g.frames = 0
    if (g.before) {
      if (fps < g.before.fps * 1.2) setDpr(g.before.dpr)
      g.done = true
    } else if (fps < 50 && dpr > 1) {
      g.before = { fps, dpr }
      g.warm = 3
      setDpr(1)
    }
  })
  return null
}
