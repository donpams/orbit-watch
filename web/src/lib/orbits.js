// Orbit maths shared by the page and the worker. No React, no three.js.
import { gstime, json2satrec, sgp4 } from 'satellite.js'

export const EARTH_KM = 6378.135
export const FRAME_MS = 120_000 // the worker computes exact positions every 2 simulated minutes
const JD_UNIX = 2440587.5
const DAY_MS = 86_400_000
const MU = 398600.8

export const jdOf = (ms) => ms / DAY_MS + JD_UNIX
export const gmst = (ms) => gstime(jdOf(ms))

export function satrecAt(cat, k) {
  return json2satrec({
    NORAD_CAT_ID: cat.id[k], OBJECT_NAME: cat.name[k], OBJECT_ID: cat.intl[k], EPOCH: cat.epoch[k],
    MEAN_MOTION: cat.n[k], ECCENTRICITY: cat.e[k], INCLINATION: cat.i[k],
    RA_OF_ASC_NODE: cat.raan[k], ARG_OF_PERICENTER: cat.argp[k], MEAN_ANOMALY: cat.ma[k],
    BSTAR: cat.bstar[k], MEAN_MOTION_DOT: 0, MEAN_MOTION_DDOT: 0, // SGP4 ignores these two
  })
}

export const epochMs = (cat, k) => Date.parse(cat.epoch[k] + 'Z')

/** SGP4 state in TEME (km, km/s), or null if SGP4 gives up (e.g. the object has decayed). */
export function stateAt(satrec, ms) {
  const s = sgp4(satrec, (jdOf(ms) - satrec.jdsatepoch) * 1440)
  return s && s.position && Number.isFinite(s.position.x) ? s : null
}

/** TEME km -> scene units (Earth radii, y up). */
export const toScene = (p, out = [], o = 0) => {
  out[o] = p.x / EARTH_KM
  out[o + 1] = p.z / EARTH_KM
  out[o + 2] = -p.y / EARTH_KM
  return out
}

/** Exact positions and velocities for all satellites at one instant, in scene units. */
export function computeFrame(satrecs, ms) {
  const pos = new Float32Array(satrecs.length * 3)
  const vel = new Float32Array(satrecs.length * 3) // Earth radii per frame interval
  const dt = FRAME_MS / 1000
  satrecs.forEach((rec, k) => {
    const s = stateAt(rec, ms)
    if (!s) return // stays at 0,0,0, which the shader hides
    toScene(s.position, pos, k * 3)
    toScene({ x: s.velocity.x * dt, y: s.velocity.y * dt, z: s.velocity.z * dt }, vel, k * 3)
  })
  return { pos, vel }
}

/** Cubic Hermite between two frames; u runs 0..1. The point shader does the same sum. */
export function interpolate(a, b, k, u, out) {
  const u2 = u * u, u3 = u2 * u
  const h0 = 2 * u3 - 3 * u2 + 1, h1 = u3 - 2 * u2 + u, h2 = 3 * u2 - 2 * u3, h3 = u3 - u2
  for (let c = 0; c < 3; c++) {
    const q = k * 3 + c
    out[c] = h0 * a.pos[q] + h1 * a.vel[q] + h2 * b.pos[q] + h3 * b.vel[q]
  }
  return out
}

/** One full orbit as scene points, for drawing the path. */
export function orbitPath(satrec, ms, periodMin, steps = 240) {
  const pts = []
  for (let s = 0; s <= steps; s++) {
    const st = stateAt(satrec, ms + (s / steps) * periodMin * 60_000)
    if (st) pts.push(toScene(st.position))
  }
  return pts
}

export function shape(cat, k) {
  const n = (cat.n[k] * 2 * Math.PI) / 86400 // rad/s
  const a = Math.cbrt(MU / (n * n))
  return {
    periodMin: 1440 / cat.n[k],
    perigeeKm: a * (1 - cat.e[k]) - EARTH_KM,
    apogeeKm: a * (1 + cat.e[k]) - EARTH_KM,
  }
}
