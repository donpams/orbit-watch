import { describe, expect, it } from 'vitest'
import { FRAME_MS } from '../src/lib/orbits.js'
import { moonRaDec, sunDir } from '../src/lib/sky.js'
import { trafficNear } from '../src/lib/traffic.js'

// Reference positions from astropy 7 (get_body), right ascension and declination in degrees.
const SKY = [
  ['2026-12-27T03:00:00', [140.58, 15.67], [275.42, -23.34]],
  ['2027-01-08T12:00:00', [296.96, -23.43], [289.06, -22.28]],
]

describe('Sun and Moon', () => {
  it.each(SKY)('are within 1 degree of astropy at %s', (t, moon, sun) => {
    const ms = Date.parse(t + 'Z')
    const m = moonRaDec(ms)
    expect(Math.abs(m.ra - moon[0]) * Math.cos((moon[1] * Math.PI) / 180)).toBeLessThan(1)
    expect(Math.abs(m.dec - moon[1])).toBeLessThan(1)
    const [x, y, z] = sunDir(ms)
    expect(((Math.atan2(-z, x) * 180) / Math.PI + 360) % 360).toBeCloseTo(sun[0], 0)
    expect((Math.asin(y) * 180) / Math.PI).toBeCloseTo(sun[1], 0)
  })
})

describe('nearby traffic', () => {
  // Four objects on the x axis at 1.1 Earth radii: me, one 319 km above crossing sideways,
  // one flying alongside at the same velocity, and one on the far side of the Earth.
  const v = 0.143
  const pos = Float32Array.from([1.1, 0, 0, 1.15, 0, 0, 1.1, 0.001, 0, -1.1, 0, 0])
  const vel = Float32Array.from([0, 0, v, 0, v, 0, 0, 0, v, 0, 0, v])
  const shown = { a: { pos, vel }, b: { pos, vel } }

  it('finds crossing objects, not companions or distant ones', () => {
    const near = trafficNear(shown, 0, 0, [0, 0, 0, 0], [true])
    expect(near.map((t) => t.k)).toEqual([1])
    expect(near[0].km).toBeCloseTo(0.05 * 6378.135, 0)
    expect(FRAME_MS).toBe(120_000)
  })
  it('respects the type filters', () => {
    expect(trafficNear(shown, 0, 0, [0, 1, 0, 0], [true, false])).toEqual([])
  })
})
