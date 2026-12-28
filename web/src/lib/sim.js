// Everything that changes every frame lives here, outside React, so 19,000 moving
// points never trigger a re-render. The UI reads the clock a few times a second.
import { FRAME_MS } from './orbits.js'

export const HORIZON_H = 72

export class Sim {
  constructor(catalog) {
    this.catalog = catalog
    this.base = Date.now()
    this.now = this.base
    this.rate = 60
    this.playing = true
    this.frames = new Map()
    this.pending = new Set()
    this.traffic = [] // objects near the selected one
    this.hot = [] // objects drawn brighter
    this.shown = null // {a, b, index}: the pair of frames being drawn between
  }

  start() {
    this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
    this.worker.onmessage = ({ data }) => {
      if (data.ready) this.ready = true
      else {
        this.pending.delete(data.frame)
        this.frames.set(data.frame, data)
      }
    }
    this.worker.postMessage({ catalog: this.catalog })
    return () => {
      this.worker.terminate()
      this.ready = false
      this.pending.clear()
      this.frames.clear()
      this.shown = null
    }
  }

  get offsetH() { return (this.now - this.base) / 3_600_000 }

  setTraffic(list, me) {
    this.traffic = list
    this.hot = me === null ? [] : [me, ...list.map((t) => t.k)]
    this.hotChanged = true
  }

  /** The bright list if it changed since last asked, else null. */
  takeHot() {
    if (!this.hotChanged) return null
    this.hotChanged = false
    return this.hot
  }

  toggle() { this.playing = !this.playing }

  setRate(rate) {
    this.rate = rate
    this.playing = true
  }

  seek(hours) { this.now = this.base + hours * 3_600_000 }

  goLive() {
    this.base = Date.now()
    this.now = this.base
  }

  /** Advance the clock and keep the frames around it loaded. dt in real seconds. */
  tick(dt) {
    if (this.playing) {
      this.now += Math.min(dt, 0.25) * 1000 * this.rate
      const end = this.base + HORIZON_H * 3_600_000
      if (this.now >= end) { this.now = end; this.playing = false }
    }
    if (!this.ready) return
    const k = Math.floor(this.now / FRAME_MS)
    for (const f of [k, k + 1, k + 2]) {
      if (!this.frames.has(f) && !this.pending.has(f) && this.pending.size < 3) {
        this.pending.add(f)
        this.worker.postMessage({ frame: f })
      }
    }
    const a = this.frames.get(k), b = this.frames.get(k + 1)
    if (a && b && this.shown?.index !== k) {
      this.shown = { a, b, index: k }
      for (const f of this.frames.keys()) if (f < k || f > k + 2) this.frames.delete(f)
    }
  }

  /** Position within the shown pair of frames, 0..1. */
  get u() {
    if (!this.shown) return 0
    return Math.min(1, Math.max(0, this.now / FRAME_MS - this.shown.index))
  }
}
