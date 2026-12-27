// Runs SGP4 for the whole catalog off the main thread, so the page never stutters.
import { computeFrame, FRAME_MS, satrecAt } from './orbits.js'

let satrecs = []
self.onmessage = ({ data }) => {
  if (data.catalog) {
    satrecs = data.catalog.id.map((_, k) => satrecAt(data.catalog, k))
    self.postMessage({ ready: true })
  } else {
    const { pos, vel } = computeFrame(satrecs, data.frame * FRAME_MS)
    self.postMessage({ frame: data.frame, pos, vel }, [pos.buffer, vel.buffer])
  }
}
