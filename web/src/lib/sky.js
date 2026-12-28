// Where the Sun and Moon really are, as scene directions (same axes as the satellites).
import { sunPos } from 'satellite.js'
import { jdOf } from './orbits.js'

const RAD = Math.PI / 180

/** Right ascension and declination in degrees -> unit vector in scene axes. */
export function skyDir(ra, dec, out = [], r = 1) {
  const c = Math.cos(dec * RAD) * r
  out[0] = c * Math.cos(ra * RAD)
  out[1] = Math.sin(dec * RAD) * r
  out[2] = -c * Math.sin(ra * RAD)
  return out
}

export function sunDir(ms) {
  const { x, y, z } = sunPos(jdOf(ms)).rsun
  const n = Math.hypot(x, y, z)
  return [x / n, z / n, -y / n]
}

/** Low-precision Moon (Astronomical Almanac formula, good to about half a degree). */
export function moonRaDec(ms) {
  const t = (jdOf(ms) - 2451545) / 36525
  const s = (a, b) => Math.sin((a + b * t) * RAD), c = (a, b) => Math.cos((a + b * t) * RAD)
  const lon = 218.32 + 481267.881 * t + 6.29 * s(135.0, 477198.87) - 1.27 * s(259.3, -413335.36)
    + 0.66 * s(235.7, 890534.22) + 0.21 * s(269.9, 954397.74) - 0.19 * s(357.5, 35999.05) - 0.11 * s(186.5, 966404.03)
  const lat = 5.13 * s(93.3, 483202.02) + 0.28 * s(228.2, 960400.89) - 0.28 * s(318.3, 6003.15) - 0.17 * s(217.6, -407332.21)
  const par = 0.9508 + 0.0518 * c(135.0, 477198.87) + 0.0095 * c(259.3, -413335.36) + 0.0078 * c(235.7, 890534.22)
  const eps = 23.439 * RAD, l = lon * RAD, b = lat * RAD
  const x = Math.cos(b) * Math.cos(l)
  const y = Math.cos(eps) * Math.cos(b) * Math.sin(l) - Math.sin(eps) * Math.sin(b)
  const z = Math.sin(eps) * Math.cos(b) * Math.sin(l) + Math.cos(eps) * Math.sin(b)
  return { ra: (Math.atan2(y, x) / RAD + 360) % 360, dec: Math.asin(z) / RAD, distance: 1 / Math.sin(par * RAD) }
}
