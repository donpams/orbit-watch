# Check against CelesTrak SOCRATES Plus

**Question:** does the screener find the right close approaches?
**Reference:** SOCRATES Plus run on data as of 2026-12-26 10:05 UTC, covering 26 Dec 13:00 to 2 Jan 13:00 UTC.
The search form returns at most 5,000 of its 198,420 events, so this is the closest 5,000 (all under 0.48 km).

| SOCRATES events | Count |
|---|---|
| In the file | 5,000 |
| Same constellation, or flying together (excluded) | 3,795 |
| Involve an object missing from our catalog | 348 |
| Comparable | 857 |

## Result 1: with the same input data, the answers agree
Replaying the 857 comparable events with the element sets SOCRATES used: 855 could be rebuilt, and all 855
agree. Miss distance differs by a median of 0.3 m and at most 8.6 m. The other 2 used element sets
that are not in our archive.

## Result 2: with data about 4 hours older, half the events change
Our normal screen used the 05:51 snapshot and found 425 of 857 (49.6%).

| Objects with the same element set in both runs | Events | Found |
|---|---|---|
| Both | 76 | 76 (100%) |
| One | 365 | 229 (63%) |
| Neither | 416 | 120 (29%) |

Every element-set difference was a newer one on SOCRATES's side. "Missed" events were not overlooked:
the newer data moved the predicted miss beyond our 5 km threshold. A predicted miss of a few hundred
metres from public data is therefore not a reliable statement on its own. It needs an uncertainty.

## Result 3: Starlink predictions expire quickly
Starlink positions predicted from 2026-12-20 04:58 UTC, compared with SpaceX's own later data
(about 11,140 satellites, median error in km):

| Hours ahead | Public GP | SpaceX SupGP |
|---|---|---|
| 10 | 4.2 | 1.3 |
| 25 | 9.9 | 12.5 |
| 50 | 21.9 | 53.7 |
| 73 | 38.1 | 118.7 |
| 145 | 110.9 | 482.4 |

SupGP is better for the first hours and worse from about a day on. This is one start date, and the
reference is itself SupGP, which may flatter SupGP at short range.

## Catalog gap
348 of the 1,205 non-excluded events (29%) involve an object we did not have: 175 debris, 71 rocket
bodies, 102 other (dead or unidentified). The archiver now also collects all named debris, rocket
bodies and analyst objects. Dead satellites are still missing.

## Reproduce
`python -m orbit_watch.compare replay <socrates.csv> <day_dir>:<stamp> ...`
It prints 855/1205: the 348 events with objects we lack are counted in the total here.
