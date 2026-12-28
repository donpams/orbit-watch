import { useMemo, useState } from 'react'
import { KINDS } from '../lib/kinds.js'
import { NEAR_KM } from '../lib/traffic.js'
import { EARTH_KM, epochMs, satrecAt, shape, stateAt } from '../lib/orbits.js'

const EXTRA = new Set(['Approx. height range', 'Time per orbit', 'Tilt to equator']) // hidden on phones
const km = (x) => `${Math.round(x).toLocaleString('en-US')} km`

export default function Details({ catalog, index, now, traffic, riding, onRide, onPick, onClose }) {
  const satrec = useMemo(() => satrecAt(catalog, index), [catalog, index])
  // The list reorders constantly, so hold it still while someone is reaching for it.
  const [held, setHeld] = useState(null)
  const nearest = held
    ? held.map((h) => traffic.find((t) => t.k === h.k) ?? h)
    : traffic.slice(0, 3)
  const s = stateAt(satrec, now)
  const kind = KINDS[catalog.kind[index]]
  const { periodMin, perigeeKm, apogeeKm } = shape(catalog, index)
  const ageH = (now - epochMs(catalog, index)) / 3_600_000
  const len = (v) => Math.hypot(v.x, v.y, v.z)
  const rows = [
    ['Height now', s ? km(len(s.position) - EARTH_KM) : 'unknown'],
    ['Speed', s ? `${len(s.velocity).toFixed(2)} km/s` : 'unknown'],
    ['Approx. height range', `${Math.round(perigeeKm).toLocaleString('en-US')} to ${km(apogeeKm)}`],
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
      <button type="button" className="ride" aria-pressed={riding} onClick={onRide}>
        {riding ? 'Back to Earth view' : 'Ride along'}
      </button>
      {s && (
        <div className="traffic" onPointerEnter={() => setHeld(traffic.slice(0, 3))} onPointerLeave={() => setHeld(null)}
          onFocus={() => setHeld((h) => h ?? traffic.slice(0, 3))} onBlur={() => setHeld(null)}>
          <p><strong>{traffic.length}</strong> {traffic.length === 1 ? 'object' : 'objects'} within {NEAR_KM} km right now</p>
          {nearest.map(({ k, km: d }) => (
            <button key={k} type="button" onClick={() => { setHeld(null); onPick(k) }}>
              <i style={{ background: KINDS[catalog.kind[k]].color }} /><span>{catalog.name[k]}</span><b>{km(d)}</b>
            </button>
          ))}
        </div>
      )}
      <dl>{rows.map(([k, v]) => <div key={k} className={EXTRA.has(k) ? 'extra' : undefined}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {!s && <p className="note">This orbit can’t be predicted at this time. The object has probably re-entered.</p>}
      {s && kind.key === 'starlink' && ageH > 24 && (
        <p className="note">Starlink satellites steer often. With data this old, expect the position to be 10 km off or more.</p>
      )}
    </aside>
  )
}
