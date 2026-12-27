import { OrbitControls } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { useCallback, useEffect, useMemo, useReducer, useState } from 'react'
import { KINDS } from './lib/kinds.js'
import { Sim } from './lib/sim.js'
import Globe from './scene/Globe.jsx'
import Selection from './scene/Selection.jsx'
import Swarm from './scene/Swarm.jsx'
import Details from './ui/Details.jsx'
import Search from './ui/Search.jsx'
import TimeBar from './ui/TimeBar.jsx'

const FAMOUS = [[25544, 'ISS'], [48274, 'Tiangong'], [20580, 'Hubble']]

const FOV = 42

/** Far enough back that the whole globe fits, on a wide screen or a phone. */
function startPosition() {
  const half = Math.tan((FOV / 2) * Math.PI / 180) * Math.min(1, window.innerWidth / window.innerHeight)
  const d = 1.38 / Math.sin(Math.atan(half))
  return [0.66 * d, 0.35 * d, 0.66 * d]
}

function Viewer({ sim }) {
  const { catalog } = sim
  const [selected, setSelected] = useState(null)
  const [hover, setHover] = useState(null)
  const [visible, setVisible] = useState(() => KINDS.map(() => true))
  const [, refresh] = useReducer((x) => x + 1, 0)

  useEffect(() => sim.start(), [sim])
  useEffect(() => {
    const t = setInterval(refresh, 250)
    return () => clearInterval(t)
  }, [])
  const counts = useMemo(() => KINDS.map((_, k) => catalog.kind.filter((x) => x === k).length), [catalog])
  const total = counts.reduce((n, c, k) => n + (visible[k] ? c : 0), 0)

  const pick = useCallback((k) => {
    setSelected(k)
    setVisible((v) => (v[catalog.kind[k]] ? v : v.map((x, i) => x || i === catalog.kind[k])))
  }, [catalog])

  return (
    <>
      <Canvas className="stage" camera={{ position: startPosition(), fov: FOV, near: 0.05, far: 60 }} dpr={[1, 2]}>
        <Globe sim={sim} />
        <Swarm sim={sim} visible={visible} onPick={pick} onHover={setHover} />
        {selected !== null && <Selection sim={sim} index={selected} />}
        <OrbitControls enablePan={false} minDistance={1.25} maxDistance={12} rotateSpeed={0.5} />
      </Canvas>

      <header className="title">
        <h1>Orbit Watch</h1>
        <p><strong>{total.toLocaleString('en-US')}</strong> objects in low Earth orbit</p>
      </header>

      <fieldset className="kinds">
        <legend>Show</legend>
        {KINDS.map((k, i) => counts[i] > 0 && (
          <label key={k.key}>
            <input type="checkbox" checked={visible[i]} style={{ accentColor: k.color }}
              onChange={() => setVisible((v) => v.map((x, j) => (j === i ? !x : x)))} />
            <span>{k.label}</span><b>{counts[i].toLocaleString('en-US')}</b>
          </label>
        ))}
      </fieldset>

      <div className="side">
        <Search catalog={catalog} onPick={pick} />
        {selected === null ? (
          <p className="famous">Click any dot, or try{' '}
            {FAMOUS.map(([id, label]) => {
              const k = catalog.id.indexOf(id)
              return k >= 0 && <button key={id} type="button" onClick={() => pick(k)}>{label}</button>
            })}
          </p>
        ) : <Details catalog={catalog} index={selected} now={sim.now} onClose={() => setSelected(null)} />}
      </div>

      <TimeBar sim={sim} refresh={refresh} />
      <p className="credit">Orbit data: CelesTrak, {catalog.snapshot_utc.slice(0, 16).replace('T', ' ')} UTC. Not for operational use.</p>
      {hover && <div className="tip" style={{ left: hover.x, top: hover.y }}>{catalog.name[hover.k]}</div>}
    </>
  )
}

export default function App() {
  const [sim, setSim] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => {
    let live = true
    fetch(`${import.meta.env.BASE_URL}data/catalog.json`)
      .then((r) => {
        // A dev server answers a missing file with the page itself, so check the type too.
        if (!r.ok || !r.headers.get('content-type')?.includes('json')) throw new Error('missing')
        return r.json()
      })
      .then((c) => live && setSim(new Sim(c)))
      .catch(() => live && setError(true))
    return () => { live = false }
  }, [])

  if (error) {
    return (
      <main className="message">
        <h1>No orbit data yet</h1>
        <p>From the orbit-watch folder, run this and reload the page:</p>
        <code>uv run python -m orbit_watch.export_web ../orbit-watch-data/snapshots</code>
      </main>
    )
  }
  return sim ? <Viewer sim={sim} /> : <main className="message"><p>Loading orbits…</p></main>
}
