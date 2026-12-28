import { memo, useEffect, useRef, useState } from 'react'
import { KINDS } from '../lib/kinds.js'
import { NEAR_KM } from '../lib/traffic.js'

const TABS = ['The view', 'Controls', 'The data']
const ABOUT = {
  active: 'Weather, imaging, phones, science and crewed stations.',
  starlink: 'SpaceX’s internet satellites, the biggest group in orbit by far.',
  debris: 'Broken pieces. Many come from a 2007 missile test and a 2009 collision.',
  rocket: 'Used rocket stages left behind after a launch.',
  other: 'Dead satellites and objects nobody has identified.',
}

const Show = ({ on, onClick, children = 'Show me' }) => (
  <button type="button" className="show" aria-pressed={on} onClick={onClick}>{on ? 'Stop' : children}</button>
)

function TheView({ total, counts, pin, onPin, onIss, hasIss, figures, onFigures }) {
  return (
    <>
      <p className="lead">
        Every dot is a real object circling the Earth: {total.toLocaleString('en-US')} of them, all in low orbit,
        which means their lowest point is under 2,000 km up. They move at about 7 or 8 km a second, and most go around in
        90 to 110 minutes.
      </p>

      <h3>What the colors mean</h3>
      <ul className="key">
        {KINDS.map((k, i) => counts[i] > 0 && (
          <li key={k.key}>
            <i style={{ background: k.color }} />
            <p><strong>{k.label}</strong>{ABOUT[k.key]}</p>
            <Show on={pin === i} onClick={() => onPin(pin === i ? null : i)} />
          </li>
        ))}
      </ul>

      <h3>What else you can see</h3>
      <dl>
        <dt>Streaks</dt>
        <dd>The tail behind each dot shows where it has just been, so you can tell which way it’s going.</dd>
        <dt>Bright bands</dt>
        <dd>Satellites are launched into tilted orbits. Each one turns back at its highest latitude, so they bunch up there and form lines.</dd>
        <dt>Dark and light sides</dt>
        <dd>Day and night are where they would really be at the time shown. The orange glow is city lights.</dd>
        <dt>Stars, Sun and Moon</dt>
        <dd>In their real positions. <Show on={figures} onClick={onFigures}>Show constellations</Show></dd>
      </dl>

      {hasIss && (
        <>
          <h3>Try this</h3>
          <p>See how busy it gets around the International Space Station.</p>
          <button type="button" className="go" onClick={onIss}>Ride along with the ISS</button>
        </>
      )}
    </>
  )
}

function Controls() {
  return (
    <>
      <dl>
        <dt>Look around</dt>
        <dd>Drag to turn the Earth. Scroll or pinch to zoom.</dd>
        <dt>Pick something</dt>
        <dd>Click any dot, or search by name or catalog number. A teal line shows its next lap.</dd>
        <dt>Nearby traffic</dt>
        <dd>Lines join your pick to everything within {NEAR_KM} km. Blue is far and yellow is close. Click a name in the list to jump to it. Being on the list doesn’t mean it’s in danger.</dd>
        <dt>Ride along</dt>
        <dd>Fly just behind your pick. Drag to look around and scroll to move closer. Press Esc to leave.</dd>
        <dt>Time</dt>
        <dd>One second here is one minute in orbit, unless you change it. Drag the slider to look up to 3 days ahead, or press Back to now.</dd>
        <dt>Filters</dt>
        <dd>Tick or untick a type to show or hide it. Hover over one to pick it out.</dd>
      </dl>
    </>
  )
}

function TheData({ snapshot }) {
  return (
    <>
      <p className="lead">
        These are predictions, not live tracking. Each position is worked out from the object’s last published orbit.
      </p>
      <h3>How it works</h3>
      <ol>
        <li>CelesTrak publishes the orbit of each tracked object. This page uses its data from {snapshot} UTC.</li>
        <li>Your browser runs SGP4, the standard formula for predicting orbits, for every object.</li>
        <li>The same sums run in Python as a check. Across the whole catalog, the two agree to within 16 cm.</li>
      </ol>

      <h3>How far to trust it</h3>
      <dl>
        <dt>Predictions age</dt>
        <dd>Satellites steer and the air drags on them. In one test, a typical Starlink prediction was 4 km off after 10 hours and 10 km off after a day.</dd>
        <dt>Dots are far too big</dt>
        <dd>At this scale a dot covers tens of kilometers. Most satellites are a few meters wide, so space is much emptier than it looks.</dd>
        <dt>Some objects are missing</dt>
        <dd>Pieces too small to track aren’t here, and neither are many dead satellites.</dd>
        <dt>The Moon is enlarged</dt>
        <dd>It’s drawn 1.6 times its real size in the sky so you can spot it.</dd>
      </dl>
      <p className="warn">A personal project using public data. Don’t use it for real spacecraft decisions.</p>
    </>
  )
}

/** The explainer. Memoised: the page around it re-renders four times a second. */
export default memo(function Guide({ onClose, snapshot, ...view }) {
  const [tab, setTab] = useState(0)
  const box = useRef(), body = useRef()
  useEffect(() => { box.current.focus() }, [])
  const open = (i) => { setTab(i); body.current.scrollTop = 0 }
  const onArrow = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
    if (!step) return
    const next = (tab + step + TABS.length) % TABS.length
    open(next)
    e.currentTarget.children[next].focus()
  }
  return (
    <aside className="guide" aria-label="Guide" ref={box} tabIndex={-1}>
      <header>
        <h2>Guide</h2>
        <button type="button" onClick={onClose} aria-label="Close guide">×</button>
      </header>
      <div className="tabs" role="tablist" aria-label="Guide sections" onKeyDown={onArrow}>
        {TABS.map((t, i) => (
          <button key={t} type="button" role="tab" id={`tab-${i}`} aria-selected={tab === i} aria-controls="guide-body"
            tabIndex={tab === i ? 0 : -1} onClick={() => open(i)}>{t}</button>
        ))}
      </div>
      <div className="guide-body" id="guide-body" role="tabpanel" aria-labelledby={`tab-${tab}`} ref={body}>
        {tab === 0 && <TheView {...view} />}
        {tab === 1 && <Controls />}
        {tab === 2 && <TheData snapshot={snapshot} />}
      </div>
    </aside>
  )
})
