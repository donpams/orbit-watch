// What is flying near the selected object right now.
import { EARTH_KM, FRAME_MS, interpolate } from './orbits.js'

export const NEAR_KM = 500
const TOGETHER = (0.1 * FRAME_MS) / 1000 / EARTH_KM // 0.1 km/s in frame units: docked or in formation

/** Objects within NEAR_KM of object `me`, closest first, ignoring ones flying with it. */
export function trafficNear(shown, u, me, kinds, visible) {
  const { a, b } = shown
  const p = interpolate(a, b, me, u, [0, 0, 0]), q = [0, 0, 0], out = []
  const reach = NEAR_KM / EARTH_KM
  for (let k = 0; k < kinds.length; k++) {
    if (k === me || !visible[kinds[k]]) continue
    const o = k * 3
    // Cheap test on the frame before the exact one: nothing moves more than ~0.15 in a frame.
    if (Math.abs(a.pos[o] - p[0]) > 0.3 || Math.abs(a.pos[o + 1] - p[1]) > 0.3 || Math.abs(a.pos[o + 2] - p[2]) > 0.3) continue
    interpolate(a, b, k, u, q)
    const d = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2])
    if (d > reach) continue
    const m = me * 3
    const dv = Math.hypot(a.vel[o] - a.vel[m], a.vel[o + 1] - a.vel[m + 1], a.vel[o + 2] - a.vel[m + 2])
    if (dv > TOGETHER) out.push({ k, km: d * EARTH_KM })
  }
  return out.sort((x, y) => x.km - y.km)
}
