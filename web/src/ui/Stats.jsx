import { useEffect, useState } from 'react'

/** Speed readout, shown only when the address ends in ?stats. */
export default function Stats() {
  const [text, setText] = useState('Measuring…')
  useEffect(() => {
    let id, last = performance.now(), from = last, gaps = []
    const canvas = document.querySelector('canvas')
    const gl = canvas?.getContext('webgl2')
    const info = gl?.getExtension('WEBGL_debug_renderer_info')
    const chip = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown chip'
    const tick = (t) => {
      gaps.push(t - last)
      last = t
      if (t - from > 1000) {
        const worst = Math.max(...gaps)
        setText(`${Math.round((1000 * gaps.length) / (t - from))} frames/s, slowest ${Math.round(worst)} ms, ${canvas?.width}×${canvas?.height}, ${chip}`)
        from = t
        gaps = []
      }
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [])
  return <p className="stats">{text}</p>
}
