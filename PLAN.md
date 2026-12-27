# AI Campus Siting — Project Plan (Week 0 draft, 2026-11-08)

**Question:** Where in the US should a hyperscaler build its next AI training campus, and how confident can we be in that answer?

**Status:** Week 0 in progress. Framing decisions are locked (2026-11-08, defaults accepted). Next: issue tree (ISSUE_TREE.md) and repo setup.

## Ground rules
- Public data only. No employer content.
- About 5 hrs/week.
- Every number traces back to a source file and a script. No hand-typed figures.
- Every recommendation states what would change it.

## Framing (draft defaults; confirm in Week 0)
- **Client:** a hyperscaler choosing a site for its own use, not a developer leasing space.
  - Why: revenue barely depends on location for a training campus (latency doesn't matter), so the decision comes down to cost, speed, and risk.
- **Campus:**
  - 300 MW of IT load in phase 1, with land and power headroom to reach 1 GW
  - Liquid-cooled GPU halls
  - Latency-insensitive (training, not inference)
- **Decision metrics:**
  1. Levelized cost per MW-year of IT capacity over 20 years (capex + opex, discounted)
  2. Time-to-power: months until the grid or on-site generation can deliver 300 MW
  3. Value of speed: each month of delay costs idle GPUs and lost compute. Converting delay into dollars lets metrics 1 and 2 combine into one NPV.
  4. Risk: water stress, climate hazards, and regulatory or political exposure
- **Candidates:** about 20 named regions (draft list below).

## Draft candidate regions (edit freely)
Northern Virginia (Loudoun/Prince William) · Columbus/New Albany OH · Atlanta GA · Dallas–Fort Worth TX · Abilene TX · Phoenix AZ · Reno NV · Eagle Mountain UT · Council Bluffs/Des Moines IA · Omaha NE · Quincy WA · Hillsboro OR · Chicago suburbs IL · Memphis TN · Cheyenne WY · Ellendale ND · Richland Parish LA · Mount Pleasant WI · western Pennsylvania · New Mexico (Albuquerque area)

## Repo
- Name: `grid-to-gpu`
- Stack: Python with uv, pandas, numpy, pytest, matplotlib/plotly
- Deliverables are listed under Weeks 7–8.

## Weekly plan
- **Week 0 — Framing.** Confirm client, campus size, metrics, and region list. Build the issue tree (MECE: power · water · land & permitting · connectivity · incentives & tax · climate & hazard · workforce). Set up the repo.
- **Week 1 — Data.** One loader per source, each with validation checks that fail loudly. Candidate sources:
  - EIA: industrial electricity prices, generation mix, carbon intensity
  - LBNL: interconnection-queue data (as a proxy for time-to-power)
  - WRI Aqueduct: water stress
  - FEMA National Risk Index: climate and natural hazards
  - State data-center tax incentives
  - Land cost proxy
  - Fiber/backbone proxy
  - Verify every source's current edition before using it.
- **Week 2 — Screening scorecard.** Weighted multi-criteria score for all regions, plus a weight-sensitivity check: for each region, what weights would make it #1? This guards against tuning the weights to reach a preferred answer.
- **Week 3 — Cost model.**
  - Capex: shell, electrical, and cooling, adjusted by a regional construction-cost index
  - Opex: power dominates (IT MW × 8,760 h × PUE × $/MWh); also water, labor, and property tax net of incentives
- **Week 4 — Financial model.** A 20-year discounted cash flow per region. Outputs: levelized cost per MW-year, NPV including the value of speed, and payback.
- **Week 5 — Uncertainty.** Monte Carlo over power price, time-to-power, construction cost, discount rate, and GPU utilization. A tornado chart shows which inputs move the ranking most.
- **Week 6 — Recommendation.** Identify which sites are robust (top 3 in most scenarios) and which are fragile. Then answer: "What would have to be true for site X to win?"
- **Week 7 — Communication.**
  - A 10-slide consulting-style deck (action titles, one message per slide)
  - A one-page investment memo
  - A README
- **Week 8 — Polish.**
  - Optional interactive scenario page (move the sliders, watch the ranking change)
  - A "what could go wrong with this analysis" writeup
  - A LinkedIn post

## Decisions (locked 2026-11-08)
1. **Client:** a hyperscaler siting its own campus. The objective is cost + speed + risk, not lease IRR.
2. **Campus:** 300 MW of IT load in phase 1, expandable to 1 GW.
3. **Regions:** the draft list of 20, unchanged for now. Final cut comes after the hard screens in Week 1.
4. **Centerpiece:** deck + financial model. The interactive page is optional, in Week 8.

**Known soft spot:** the value-of-speed input ($ lost per MW per month of delay) has no good public source. It will be a scenario input with a stated low/base/high range, never a single hidden number. The deck must show whether the ranking survives across that range.
