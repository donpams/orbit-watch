// The browser and Python must agree on where things are: the fixture is Python's answer.
import { describe, expect, it } from 'vitest'
import { computeFrame, EARTH_KM, FRAME_MS, gmst, interpolate, satrecAt, stateAt, toScene } from '../src/lib/orbits.js'
import fixture from './fixtures/crosscheck.json'

const { catalog, times, r_km, v_km_s, gmst_rad } = fixture
const recs = catalog.id.map((_, k) => satrecAt(catalog, k))
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

describe('browser SGP4 vs Python SGP4', () => {
  it.each(catalog.name.map((n, k) => [n, k]))('%s agrees within 1 m over 3 days', (_, k) => {
    times.forEach((t, j) => {
      const { position: p, velocity: v } = stateAt(recs[k], Date.parse(t))
      expect(dist([p.x, p.y, p.z], r_km[k][j])).toBeLessThan(0.001)
      expect(dist([v.x, v.y, v.z], v_km_s[k][j])).toBeLessThan(1e-6)
    })
  })

  it('turns the Earth by the same angle', () => {
    times.forEach((t, j) => expect(gmst(Date.parse(t))).toBeCloseTo(gmst_rad[j], 6))
  })
})

describe('drawing between exact frames', () => {
  it('stays within 100 m of SGP4 for low orbits', () => {
    const f = Math.floor(Date.parse(times[0]) / FRAME_MS)
    const a = computeFrame(recs, f * FRAME_MS), b = computeFrame(recs, (f + 1) * FRAME_MS)
    for (const k of [0, 1, 2]) {
      for (const u of [0.25, 0.5, 0.75]) {
        const drawn = interpolate(a, b, k, u, [])
        const exact = toScene(stateAt(recs[k], (f + u) * FRAME_MS).position)
        expect(dist(drawn, exact) * EARTH_KM).toBeLessThan(0.1)
      }
    }
  })
})
