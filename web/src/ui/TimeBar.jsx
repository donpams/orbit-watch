import { HORIZON_H } from '../lib/sim.js'

const RATES = [[1, 'Real time'], [60, '1 min/s'], [600, '10 min/s']]
const stamp = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'UTC',
})

export default function TimeBar({ sim, refresh }) {
  const act = (fn) => () => { fn(); refresh() }
  const h = sim.offsetH
  return (
    <section className="time" aria-label="Time controls">
      <button type="button" className="play" aria-label={sim.playing ? 'Pause' : 'Play'} onClick={act(() => sim.toggle())}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d={sim.playing ? 'M8 6v12M16 6v12' : 'M8 5.5v13l10-6.5z'} />
        </svg>
      </button>
      <div className="clock">
        <output>{stamp.format(sim.now)} UTC</output>
        <span>{h < 0.02 ? 'now' : h < 1 ? `${Math.round(h * 60)} min ahead` : `${h.toFixed(1)} h ahead`}</span>
      </div>
      <input type="range" min="0" max={HORIZON_H} step="0.05" value={h} aria-label="Hours ahead of now"
        onChange={(e) => { sim.seek(+e.target.value); refresh() }} />
      <div className="rates" role="group" aria-label="Speed">
        {RATES.map(([r, label]) => (
          <button key={r} type="button" aria-pressed={sim.rate === r} onClick={act(() => sim.setRate(r))}>{label}</button>
        ))}
        <button type="button" onClick={act(() => sim.goLive())}>Back to now</button>
      </div>
    </section>
  )
}
