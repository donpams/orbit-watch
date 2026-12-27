import { useMemo, useState } from 'react'
import { KINDS } from '../lib/kinds.js'

export default function Search({ catalog, onPick }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const hits = useMemo(() => {
    const s = q.trim().toUpperCase()
    if (!s) return []
    const starts = [], contains = []
    for (let k = 0; k < catalog.id.length && starts.length < 8; k++) {
      const name = catalog.name[k].toUpperCase()
      if (name.startsWith(s) || String(catalog.id[k]) === s) starts.push(k)
      else if (contains.length < 8 && name.includes(s)) contains.push(k)
    }
    return [...starts, ...contains].slice(0, 8)
  }, [q, catalog])

  const pick = (k) => { onPick(k); setQ(''); setOpen(false) }
  return (
    <form className="search" role="search" onSubmit={(e) => { e.preventDefault(); if (hits.length) pick(hits[0]) }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
      <input type="search" value={q} placeholder="Find a satellite by name or number" aria-label="Find a satellite"
        onChange={(e) => { setQ(e.target.value); setOpen(true) }} onFocus={() => setOpen(true)} />
      {open && q.trim() && (
        <ul className="hits">
          {hits.map((k) => (
            <li key={k}>
              <button type="button" onClick={() => pick(k)}>
                <i style={{ background: KINDS[catalog.kind[k]].color }} />
                <span>{catalog.name[k]}</span><small>{catalog.id[k]}</small>
              </button>
            </li>
          ))}
          {!hits.length && <li className="none">Nothing in low Earth orbit matches “{q.trim()}”.</li>}
        </ul>
      )}
    </form>
  )
}
