import { Canvas } from '@react-three/fiber'
import { memo, Suspense, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { KINDS } from './lib/kinds.js'
import { Sim } from './lib/sim.js'
import * as THREE from 'three'
import CameraRig from './scene/CameraRig.jsx'
import Globe from './scene/Globe.jsx'
import Governor from './scene/Governor.jsx'
import Selection from './scene/Selection.jsx'
import Sky from './scene/Sky.jsx'
import Swarm from './scene/Swarm.jsx'
import Details from './ui/Details.jsx'
import Guide from './ui/Guide.jsx'
import Search from './ui/Search.jsx'
import Stats from './ui/Stats.jsx'
import TimeBar from './ui/TimeBar.jsx'

const FAMOUS = [[25544, 'ISS'], [48274, 'Tiangong'], [20580, 'Hubble']]

const FOV = 42
const SHOW_STATS = new URLSearchParams(window.location.search).has('stats')

/** Far enough back that the whole globe fits, on a wide screen or a phone. */
function startPosition() {
  const half = Math.tan((FOV / 2) * Math.PI / 180) * Math.min(1, window.innerWidth / window.innerHeight)
  const d = 1.42 / Math.sin(Math.atan(half))
  return new THREE.Vector3(0.66, 0.35, 0.66).setLength(d)
}

/** The 3D scene. Memoised so the ticking clock in the page around it never touches it. */
const Stage = memo(function Stage({ sim, selected, riding, figures, visible, focus, reading, onPick, onHover }) {
  // 1.5 looks close to full Retina sharpness for almost half the pixels.
  const [dpr, setDpr] = useState(() => Math.min(1.5, window.devicePixelRatio))
  const home = useMemo(() => startPosition(), [])
  return (
    <Canvas className="stage" flat dpr={dpr} gl={{ antialias: false, alpha: false, powerPreference: 'high-performance' }}
      camera={{ position: home.clone().multiplyScalar(2.6), fov: FOV, near: 0.01, far: 200 }}>
      <color attach="background" args={['#07090d']} />
      <Governor dpr={dpr} setDpr={setDpr} />
      <Suspense fallback={null}>
        <Globe sim={sim} />
        <Sky sim={sim} showFigures={figures} />
        <Swarm sim={sim} visible={visible} focus={focus} selected={selected} riding={riding} onPick={onPick} onHover={onHover} />
        {selected !== null && <Selection sim={sim} index={selected} visible={visible} riding={riding} />}
        <CameraRig sim={sim} selected={selected} riding={riding} reading={reading} home={home} />
      </Suspense>
    </Canvas>
  )
})

function Viewer({ sim }) {
  const { catalog } = sim
  const snapshot = catalog.snapshot_utc.slice(0, 16).replace('T', ' ')
  const [selected, setSelected] = useState(null)
  const [hover, setHover] = useState(null)
  const [visible, setVisible] = useState(() => KINDS.map(() => true))
  const [focus, setFocus] = useState(null)
  const [riding, setRiding] = useState(false)
  const [figures, setFigures] = useState(false)
  const [guide, setGuide] = useState(() => window.location.hash === '#guide')
  const [pin, setPin] = useState(null) // a type the guide is pointing out
  const guideButton = useRef()
  const [, refresh] = useReducer((x) => x + 1, 0)

  useEffect(() => sim.start(), [sim])
  useEffect(() => {
    const t = setInterval(refresh, 250)
    return () => clearInterval(t)
  }, [])
  const close = useCallback(() => { setSelected(null); setRiding(false) }, [])
  const closeGuide = useCallback(() => {
    setGuide(false)
    setPin(null)
    requestAnimationFrame(() => guideButton.current?.focus()) // back where the reader came from
  }, [])
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.target.matches('input[type=search]')) return
      if (guide) closeGuide()
      else if (riding) setRiding(false)
      else close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [riding, close, guide, closeGuide])
  const counts = useMemo(() => KINDS.map((_, k) => catalog.kind.filter((x) => x === k).length), [catalog])
  const total = counts.reduce((n, c, k) => n + (visible[k] ? c : 0), 0)

  const pick = useCallback((k) => {
    setSelected(k)
    setHover(null)
    setVisible((v) => (v[catalog.kind[k]] ? v : v.map((x, i) => x || i === catalog.kind[k])))
  }, [catalog])

  // On a phone the guide covers the globe, so step aside when it points at something.
  const stepAside = useCallback(() => { if (window.innerWidth <= 860) setGuide(false) }, [])
  const pinKind = useCallback((k) => {
    setPin(k)
    if (k === null) return
    setSelected(null)
    setRiding(false)
    setVisible((v) => (v[k] ? v : v.map((x, i) => x || i === k)))
    stepAside()
  }, [stepAside])
  const toggleFigures = useCallback(() => { setFigures((f) => !f); stepAside() }, [stepAside])
  const iss = useMemo(() => catalog.id.indexOf(25544), [catalog])
  const rideIss = useCallback(() => {
    setPin(null)
    pick(iss)
    setRiding(true)
    stepAside()
  }, [pick, iss, stepAside])
  const all = catalog.id.length

  return (
    <>
      <Stage sim={sim} selected={selected} riding={riding} figures={figures} visible={visible} focus={focus ?? pin} reading={guide}
        onPick={pick} onHover={setHover} />

      <div className={guide ? 'left reading' : pin !== null ? 'left pinned' : 'left'}>
        <header className="title">
          <svg viewBox="0 0 40 40" aria-hidden="true">
            <circle cx="20" cy="20" r="7" /><ellipse cx="20" cy="20" rx="18" ry="7" transform="rotate(-28 20 20)" />
            <circle className="dot" cx="34.5" cy="10" r="2.6" />
          </svg>
          <div>
            <h1>Orbit Watch</h1>
            <p>{total.toLocaleString('en-US')} in low Earth orbit</p>
          </div>
        </header>

        <fieldset className="kinds">
          <legend>Show</legend>
          {KINDS.map((k, i) => counts[i] > 0 && (
            <label key={k.key} onPointerEnter={() => setFocus(i)} onPointerLeave={() => setFocus(null)}>
              <input type="checkbox" checked={visible[i]} style={{ accentColor: k.color }}
                onChange={() => setVisible((v) => v.map((x, j) => (j === i ? !x : x)))} />
              <span>{k.label}</span><b>{counts[i].toLocaleString('en-US')}</b>
            </label>
          ))}
          <label className="sky">
            <input type="checkbox" checked={figures} style={{ accentColor: '#2dd4bf' }} onChange={() => setFigures((f) => !f)} />
            <span>Constellations</span>
          </label>
        </fieldset>
        <button type="button" className="open-guide" ref={guideButton} aria-expanded={guide} onClick={() => setGuide(true)}>
          <span>What am I looking at?</span>
        </button>
      </div>
      {guide && (
        <Guide onClose={closeGuide} snapshot={snapshot} total={all} counts={counts} pin={pin} onPin={pinKind}
          hasIss={iss >= 0} onIss={rideIss} figures={figures} onFigures={toggleFigures} />
      )}
      {pin !== null && !guide && (
        <button type="button" className="unpin" onClick={() => { setPin(null); setGuide(true) }}>
          Showing {KINDS[pin].label.toLowerCase()}. Back to guide
        </button>
      )}

      <div className="side">
        <Search catalog={catalog} onPick={pick} />
        {selected === null ? (
          <p className="famous">Click a dot or try{' '}
            {FAMOUS.map(([id, label]) => {
              const k = catalog.id.indexOf(id)
              return k >= 0 && <button key={id} type="button" onClick={() => pick(k)}>{label}</button>
            })}
          </p>
        ) : <Details catalog={catalog} index={selected} now={sim.now} traffic={sim.traffic} riding={riding} onRide={() => setRiding((r) => !r)} onPick={pick} onClose={close} />}
      </div>

      {SHOW_STATS && <Stats />}
      <TimeBar sim={sim} refresh={refresh} />
      <p className="credit">Orbit data: CelesTrak, {snapshot} UTC. Not for operational use.</p>
      {hover && !riding && <div className="tip" style={{ left: hover.x, top: hover.y }}>{catalog.name[hover.k]}</div>}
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
