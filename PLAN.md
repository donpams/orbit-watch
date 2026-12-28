# Orbit Watch — Project Plan (v1, updated 2026-12-27)

**One line:** an interactive 3D view of everything in low Earth orbit that finds upcoming close approaches, estimates the chance each one is a collision (with honest uncertainty), puts a dollar figure on the risk, and lets visitors play satellite operator.

**The question it answers:** *How crowded is low Earth orbit, how risky is it really, and what does that risk cost?*

**Pace:** ~5 hrs/week · **Target:** v1 live ~mid-Mar 2027 (re-planned after a Dec break) (runs alongside the HIL project).
**Ground rules:** public data and open-source tools only; no employer content; no export-controlled material; not for operational use. Same COI / outside-activity check as Bird Strike Radar before posting publicly.

---

## Status log

- **Week 0 done.** Archiver running every ~8 h since 2026-11-10 (~92 clean runs by 2026-12-26; ~135 MB). Active-set row counts vary run to run (16,928–17,004), so there is no hidden cap. Some days have 1 run instead of 3 (GitHub delays scheduled jobs), and some consecutive snapshots are identical (CelesTrak hadn't updated): deduplicate by epoch when using the archive. Repo skeleton committed.
- **Week 1 done.** `propagate.py` + 7 tests passing, including the Vallado SGP4 verification case (to 1e-6 km) and OMM-vs-TLE agreement (to 1 m). First real run on the 2026-12-26 20:07 snapshot: 19,696 objects, 18,926 in LEO, 1 failed to propagate (likely decayed), ISS altitude 419.8 km.
- **Week 2 done.** `screen.py`: 18,926 LEO objects over 7 days in ~4 min.
- **Week 3 done.** Given SOCRATES's own element sets, our screen reproduces 855 of 857 comparable events (median difference 0.3 m, max 8.6 m; the other 2 used elements we don't have). With data ~4 h older it finds 49.6%, because new elements move the predictions. See `docs/SOCRATES_COMPARISON.md`.
- **Decision: Starlink horizon ~1 day.** Median Starlink error passes the 5 km threshold within a day (GP 9.9 km at 25 h). SupGP is better only for the first hours (1.3 vs 4.2 km at 10 h). The site shows Starlink events for about a day ahead at most, using SupGP; the horizon for other objects gets set in Week 5.
- **Catalog widened** from ~19,700 objects: archiver now collects all named debris, rocket bodies and analyst objects. Dead satellites still missing.
- **Week 4 done.** 3D viewer: every LEO object moving live, search, filters, 72 h time slider, nearby traffic within 500 km, ride-along camera. Browser and Python positions agree within 16 cm across the whole catalog.
- **Look:** matches Bird Strike Radar (black land, slate sea, teal accents, Space Grotesk and JetBrains Mono). A photo-realistic Earth was tried and dropped.
- **Speed lesson:** screen-wide glow, edge-smoothing and blurred panels made it choppy, so effects are drawn per object. `?stats` shows frame rate. A steady 30 frames/s usually means a battery saver, not the site.
- **Before going public:** ask CelesTrak whether publishing the viewer's `catalog.json` is fine. It is git-ignored until then.
- **Archive growth:** ~3 MB/day before the catalog was widened, more after; check the size monthly. Fine through v1; revisit (thin to one snapshot/day, or move to release assets) before then.

---

## 1. Decisions (my call, change any of them)

| Decision | Choice | Why |
|---|---|---|
| Orbit scope | **LEO only** (perigee < 2,000 km) | That's where the crowding, debris and mega-constellations are. Higher orbits can be v2. |
| Finance depth | **Light in v1**: per-satellite expected loss, implied insurance premium, cost of a dodge | Gives the consulting "so what" without becoming a second project. Fuller "economics of a congested orbit" analysis can be v2. |
| Gaming | **Operator mode in v1** | Dodge or don't, scored on risk vs fuel. Makes decisions under uncertainty playable, and it's the most memorable part of a demo. |
| Live data source | **CelesTrak GP data** | Free, public, intended for this kind of use. |
| Space-Track | **Not used in v1** | Free account, but its user agreement restricts passing data to third parties without approval. A public site makes that messy, so avoid it. |
| History source | **Build our own archive** of CelesTrak snapshots, starting Week 0 | Needed to measure how wrong predictions get over time. Doing it ourselves keeps the data clean and terms-safe. |
| 3D engine | **three.js via react-three-fiber** | Fits your React + Vite stack. GPU-instanced points handle tens of thousands of objects. No map-tile accounts. Full control of the look, so it can feel like a game, not a GIS tool. |
| Site architecture | **Static, like Bird Strike Radar** | Python precomputes conjunctions, risks and results to JSON. The browser propagates orbits for live animation. GitHub Pages, nothing to keep running. |

---

## 2. Data

| Source | What | Notes |
|---|---|---|
| CelesTrak GP (current) | Orbital elements for tracked objects | Use **OMM JSON/CSV, not TLE**: catalog numbers passed 99,999 in 2026 and new objects can't be written as TLEs. Respect the usage policy: one download per ~2-hour update cycle, stop on any error (403 = you're over the limit). |
| CelesTrak SupGP | Operator-supplied, more accurate elements (e.g. Starlink) | Serves as a better "truth" when measuring prediction error. |
| CelesTrak SATCAT | Object type (payload / rocket body / debris), size class, owner, launch date | Size feeds the collision radius. Type feeds the error model. |
| CelesTrak SOCRATES Plus | Published conjunction reports | **Validation target** for our own screening: do we find the same close approaches? |
| ESA Collision Avoidance Challenge dataset (Zenodo) | ~5 years (2015–19) of real conjunction warning sequences, anonymized, 103 features each | ML piece + operator-mode scenarios. Check the Zenodo license and cite it. |
| NASA CARA analysis tools (public GitHub) | Reference collision-probability code and test cases | Validation for our probability calculation (to confirm in Week 6). |

---

## 3. Architecture

```
GitHub Actions cron ──▶ archive CelesTrak OMM snapshots (private data store)
                                   │
Python pipeline (uv) ──────────────┘
  propagate (sgp4, OMM)  →  screen all pairs  →  refine closest approach
  error-growth model (from archive)  →  collision probability (+ Monte Carlo check)
  ESA CDM model  →  finance (expected loss, premium, dodge cost)  →  web/public/*.json
                                   │
React + Vite + react-three-fiber site (GitHub Pages)
  globe + live orbits (satellite.js in a Web Worker)
  satellite search → upcoming close approaches → encounter replay with uncertainty bubbles
  congestion leaderboard · risk/insurance calculator · operator mode · results page
```

**Cross-check rule (same idea as Bird Strike Radar's web-vs-Python test):** a JS test propagates sample objects with satellite.js and checks positions against the Python sgp4 output within a tolerance. Another test recomputes probabilities in JS for published encounters and compares them with Python.

---

## 4. Week-by-week (~5 hrs/week)

| Wk | Dates | Work | Done when |
|---|---|---|---|
| 0 ✅ | Nov 9 | Repo skeleton (uv + Vite). **Start the snapshot archiver now**, every ~8 h, because the error model needs weeks of history by Week 4. Read CelesTrak usage policy + OMM docs. | Archiver has run 24 h cleanly; repo builds |
| 1 ✅ | Dec 27 | Propagation: load OMM → sgp4 → positions; frame conversion (TEME → Earth-fixed / inertial for display). Unit tests against the published SGP4 verification cases. | Test vectors pass; ISS position sanity-checked |
| 2 ✅ | Dec 28 | Screening: altitude-overlap filter → spatial grid → refine time and distance of closest approach. Time it. | All-LEO screen over 7 days runs in minutes, not hours |
| 3 ✅ | Jan 4 | Compare our close approaches with SOCRATES Plus. Explain the differences. | Overlap table + written explanation of misses |
| 4 ✅ | Jan 11 | **3D viewer v0**: globe, all objects as instanced points colored by type, click → details, time slider. satellite.js in a Worker. JS-vs-Python position test. | Smooth at full catalog on a laptop; cross-check test passes |
| 5 | Jan 18 | **Error-growth model**: predict from each archived snapshot, compare with later snapshots / SupGP; along-track, cross-track and radial error vs prediction age, by altitude, type and drag. Detect and exclude maneuvers. | Error curves + holdout check that predicted error spreads cover reality ~90% of the time |
| 6 | Jan 25 | **Collision probability**: standard short-encounter 2D method + Monte Carlo cross-check; collision radius from size class. Validate on reference test cases. | Matches references; Monte Carlo agrees |
| 7 | Feb 1 | **ESA warning data**: predict final risk from warnings ≥ 2 days out. Baseline = "latest warning's risk" (hard to beat). Report honestly either way. | Model vs baseline on held-out events |
| 8 | Feb 8 | **Finance**: expected loss per satellite/year (P(collision) × replacement + lost revenue), implied premium, dodge cost (fuel → lost life → revenue). Congestion leaderboard by altitude band. | Calculator numbers traceable to stated assumptions |
| 9 | Feb 15 | **Site features**: encounter replay with uncertainty bubbles, search, leaderboard, calculator. | Every number on screen comes from the published JSON |
| 10 | Feb 22 | **Operator mode**: scenarios from ESA events + our own; dodge / wait / dodge-later; scoring = collisions avoided vs fuel spent, compared with "always dodge above threshold" and the ideal choice in hindsight. | Playable; score breakdown explains each decision |
| 11 | Mar 1 | Results page, README, WHAT_COULD_GO_WRONG.md, CI (pytest + npm test + build). | Writeup checked against test evidence |
| 12 | Mar 8 | Demo video, polish, LinkedIn post (after COI check). | **v1 public** |

**Possible v2:** higher orbits (GEO); fuller congestion economics (what a constellation pays per year for crowding); Kessler-style debris growth simulation; launch-window screening.

---

## 5. Repo layout

```
orbit-watch/
  src/orbit_watch/   archive.py, propagate.py, screen.py, errors.py, pc.py, cdm_model.py, finance.py, pipeline.py
  tests/             sgp4 vectors, screening, Pc reference cases, finance
  web/               React + Vite + react-three-fiber; src/ (Globe, Encounter, Leaderboard, Calculator, Operator, Results)
  docs/              WHAT_COULD_GO_WRONG.md, img/
  .github/workflows/ archive.yml (cron), deploy.yml (tests → build → Pages)
```

---

## 6. Known gotchas (honest list)

- **Public orbit data has no stated uncertainty.** Our error model is our own estimate, and the site says so. Probabilities from public data are a screening indicator, not what an operator would act on.
- **Low probability isn't always good news.** If position uncertainty is huge, the computed collision chance can look small simply because we don't know where anything is ("probability dilution"). Show it in the replay; it's a great interview point.
- **Maneuvers look like enormous prediction errors.** Starlink and other active satellites move often. Detect and exclude maneuvers, or the error model will be wildly pessimistic.
- **Starlink dominates close-approach counts**, mostly near its own satellites, which SpaceX coordinates. Split leaderboards so this doesn't swamp the story.
- **ESA data is 2015–19**, before mega-constellations, and anonymized. Fine for learning warning dynamics; don't claim it describes today's orbit.
- **Frames and time scales** (TEME vs Earth-fixed, UTC vs TT) are the classic source of quiet kilometre-scale bugs. That's why there are test vectors from Week 1.
- **Browser performance:** tens of thousands of moving objects need instanced rendering and propagation off the main thread.
- **Data terms:** keep raw archived snapshots out of the public site and repo; publish derived results. Re-check CelesTrak's usage policy before automating.

---

## 7. Interview story (one paragraph)

"Low Earth orbit is filling up fast, and operators have to decide which collision warnings are worth spending fuel on. I built a public tool that screens the whole tracked catalog for close approaches, measures how wrong public orbit predictions get over time, and turns that into collision probabilities with honest uncertainty. It prices the risk as expected loss and insurance cost, and lets you play operator on real warning scenarios. Every number is cross-checked between Python and the browser and validated against published conjunction reports and reference test cases."
