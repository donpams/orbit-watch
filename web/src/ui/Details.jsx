import { useMemo } from 'react'
import { KINDS } from '../lib/kinds.js'
import { EARTH_KM, epochMs, satrecAt, shape, stateAt } from '../lib/orbits.js'

const km = (x) => `${Math.round(x).toLocaleString('en-US')} km`

export default function Details({ catalog, index, now, onClose }) {
  const satrec = useMemo(() => satrecAt(catalog, index), [catalog, index])
  const s = stateAt(satrec, now)
  const kind = KINDS[catalog.kind[index]]
  const { periodMin, perigeeKm, apogeeKm } = shape(catalog, index)
  const ageH = (now - epochMs(catalog, index)) / 3_600_000
  const len = (v) => Math.hypot(v.x, v.y, v.z)
  const rows = [
    ['Height now', s ? km(len(s.position) - EARTH_KM) : 'unknown'],
    ['Speed', s ? `${len(s.velocity).toFixed(2)} km/s` : 'unknown'],
    ['Approx. height range', `${km(perigeeKm)} to ${km(apogeeKm)}`],
    ['Time per orbit', `${periodMin.toFixed(1)} min`],
    ['Tilt to equator', `${catalog.i[index].toFixed(1)}°`],
    ['Orbit data age', ageH < 48 ? `${Math.max(0, ageH).toFixed(0)} hours` : `${(ageH / 24).toFixed(1)} days`],
  ]
  return (
    <aside className="details" aria-label="Selected object">
      <header>
        <div>
          <h2>{catalog.name[index]}</h2>
          <p><i style={{ background: kind.color }} />{kind.one}, number {catalog.id[index]}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close details">×</button>
      </header>
      <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {!s && <p className="note">This orbit can’t be predicted at this time. The object has probably re-entered.</p>}
      {s && kind.key === 'starlink' && ageH > 24 && (
        <p className="note">Starlink satellites steer often. With data this old, expect the position to be 10 km off or more.</p>
      )}
    </aside>
  )
}
