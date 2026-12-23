# Taichung MINI Drive

A browser driving game built with three.js: drive a cartoon-style MINI hatchback through downtown Taichung, Taiwan, picking up a passenger and getting her to her destination before she runs out of patience. Roads, buildings, street trees and signals are generated from OpenStreetMap and Taichung City Government open data, and the ground follows the real terrain.

Status: milestone M1 in progress. The playable area ("range A", 12.75 × 8.0 km) covers Taichung Station, the Seventh Redevelopment Zone, Fengjia, Shuinan, Beitun and the Highway 74 corridor.

## Getting started

Requirements: Node.js 22, Python 3, and Google Chrome (only for browser tests and screenshot tools).

```bash
npm install
npm run map:pull   # fetch the map version pinned in map-data.lock (required once after cloning)
npm run dev
```

Open http://localhost:5173 and choose a mode on the title screen: **Free explore** (key 1) or **Pick up Cici** (key 2).

`npm run map:pull` downloads the prebuilt map from its separate Git ref into `public/map/range-a/` (ignored by git). Without it the game shows a loading error.

`map-data.lock` pins the map version that matches this code: `map:pull` fetches that exact version and checks its commit, so old revisions stay reproducible. `npm run map:pull:latest` fetches the shared `map-data` branch instead, which may be older or incompatible. Run the pinned pull again after switching branches.

## How to play

There are two modes. In **Free explore** you drive anywhere and can fast-travel from the full map. In **Pick up Cici** the full map is view-only (no fast travel). Each round, Cici appears somewhere on the map and asks for a ride. Follow the arrow and the minimap marker, and stop next to her to pick her up. She then names a destination; stop there to finish the round.

- Her impatience rises over time. If it reaches 100%, the round fails.
- Picking her up halves her impatience.
- Hitting other cars, walls or poles adds impatience.
- A successful round earns respect, which makes her impatience rise more slowly in later rounds. A failed round costs a little respect.

| Key | Action |
|---|---|
| W / ↑ | Throttle |
| S / ↓ | Brake, then reverse |
| W + S / ↑ + ↓ | Brake to a stop and hold |
| A D / ← → | Steer |
| Space | Handbrake (drift) |
| R | Reset to the nearest road |
| C | Cycle camera: chase / close chase / first person / top-down |
| M | Open the full map (in Free explore, click a spot to fast-travel there) |
| N | Toggle night mode |
| T | Toggle traffic |
| H | Horn (enable sound first) |
| ` | Handling tuning panel |
| Esc | Pause (the pause menu also has **Back to title** to switch modes) |

Choose graphics, traffic density and sound on the title or pause screen. Balanced keeps bloom and limits pixel density to 2. Low caps it at 1 and uses smaller shadows. High enables GTAO. Sound starts off. Preferences are stored in the browser when available.

Traffic density targets 15, 30 (default) or 45 nearby vehicles. Reducing the target removes distant vehicles first. Press T to clear traffic immediately. The speedometer shows a map speed limit where available and changes color when the displayed speed exceeds it. Open **按鍵** to see the controls while driving.

Pickup mode checks the active directed road network within 6 km. If the current road has no reachable order when entering the mode, the car returns to the starting street. Arrivals need a low speed and the correct road level. Fast travel in Free explore keeps the original area loaded until arrival or cancellation.

Traffic lights follow the game clock. Nearby AI drivers stop at signals matched to their lane. Timing and junction groups are inferred for gameplay. Pausing or opening the city map freezes the lights. At night, nearby shops, signs and sidewalks share a lighting pattern based on the building and its surroundings.

URL options:

| Option | Effect |
|---|---|
| `?fps` | Show the frame rate |
| `?mode=free` | Default mode for scripts calling `__game.start()` (the title screen still asks) |
| `?traffic=off` | No other cars on the road. Signals keep cycling. |
| `?night=1` | Start in night mode |
| `?trees=off` / `?scooters=on` | Hide street trees / bring back parked scooters (hidden by default) |
| `?terrain=off` | Flat ground instead of the 3D terrain |
| `?tiles=off` | Load the whole map at once (`world.json`) instead of streaming 1 km tiles |
| `?mapUrl=<url>` | Load the map from another location |
| `?bld=old` | Previous building facade style |
| `?props=tripo` | Use the older Tripo tree and street light models |
| `?car=gen` | Use the procedural car |
| `?carstyle=pbr` | Use realistic car materials instead of the toon style |
| `?hud=a` / `?hud=b` | Alternative HUD themes |

## Map data

Players and most development only need `npm run map:pull` (see Getting started). Rebuilding the map needs the raw data in `data/` (not version-controlled) and runs in this order:

```bash
npm run map:fetch:range-a      # 1. raw OSM data from Overpass (plus tools/map-build/fetch-range-a-nodes.sh)
#                                 2. government data: download by hand, see docs/research/data-sources.md
npm run map:widths:range-a     # 3. match government road widths to OSM ways
npm run map:lanes:range-a      # 4. match lane counts and speed limits
npm run map:build:range-a      # 5. build public/map/range-a/world.json
npm run map:tile:range-a       # 6. optional, regenerate index + 1 km tiles from world.json without altering it
npm run map:elevation:range-a  # 7. terrain heights from the 20 m DTM
npm run map:skyline:range-a    # 8. distant mountain skyline
npm run map:layers                        # refresh land, open spaces and junction symbols
node tools/map-build/manifest.mjs write     # 9. capture source and output hashes
npm run map:verify                         # 10. verify all map files before publishing
npm run map:push -- --version-only         # 11. pin an immutable version on this branch
# npm run map:release runs steps 5–9 together and requires all local source files.
# Omit --version-only only to also replace the shared map-data branch.
```

Keep the matching OSM surface snapshot at `data/osm/raw/range-a/range-a_surfaces.json` ([source and query](docs/qa/taichung-10-2026-12-13/land/README.md)). Commit all three generated JSON layers under `src/world/gen` with the map lock.

For range A, keep the 2025 R0002 centreline files (SHP and DBF) beside the R0003 surface SHP as listed in `tools/map-build/manifest.mjs`. The builder writes per-way observations to `data/osm/derived/corridors-range-a.json` and building changes to `data/osm/derived/building-changes-range-a.jsonl`. Keep these local. The published manifest contains source hashes and output checksums. See the [map comparison](docs/qa/2026-12-12-map.md).

The data sources, dataset IDs and download steps are listed in `docs/research/data-sources.md`.

## Tests

```bash
npm test           # unit tests (vitest)
npm run test:e2e   # browser smoke and performance test (set HEADLESS=1 for headless Chrome)
npm run build      # build once before the following production checks
node --import tsx tests/e2e/route-audit.mjs    # 82 places and 30 pickup rounds
node --import tsx tests/e2e/traffic-audit.mjs  # stationary and braking scenarios
node --import tsx tests/e2e/signal-audit.ts    # signal groups and AI stop-line crossings
node tests/e2e/signals.mjs                   # capture the same light in three phases
node tests/e2e/travel.mjs                    # fast travel and direct repositioning
node tests/e2e/streets.mjs                   # fixed cameras with traffic off
node tests/e2e/streets.mjs tests/e2e/out/quality seventh,city,city-night --quality
node tests/e2e/map-baseline.mjs
node tests/e2e/modes.mjs
node tests/e2e/drive-route.mjs 300  # 5 minutes on Highway 74, no traffic, toggles night every 50 s
```

See the [street, traffic and rendering report](docs/qa/2026-12-12-streets.md) for map measurements and fixed-camera comparisons. See [December QA results](docs/qa/2026-12-12-game.md) for the machine, test conditions, and frame timings.

The [8A–8E report](docs/qa/2026-12-12-drive-8.md) tracks map corrections, vehicle handling, traffic and lighting. Open the [22-view comparison](docs/qa/drive-8-2026-12-12/compare.html) in a local browser to slide between versions.

The [9A–9E report](docs/qa/2026-12-13-taichung-9.md) covers street widths, building setbacks, interchanges, lane markings, district facades and streaming. Open the [43 camera comparisons](docs/qa/taichung-9-2026-12-13/compare.html), [street section map](docs/qa/taichung-9-2026-12-13/scale/scale-view.html) or [driving telemetry](docs/qa/taichung-9-2026-12-13/final/drive-view.html) in a local browser. Keep the comparison page alongside its image folders.

The [11A–11E report](docs/qa/2026-12-14-taichung-11.md) includes [street comparisons](docs/qa/taichung-11/compare.html), the [remaining map issues](docs/qa/taichung-11/remaining.html) and [driving telemetry](docs/qa/taichung-11/final/drive-view.html). Run `node tools/research/verify-11.mjs` to check the recorded measurements against the locked map.

The [10A–10E report](docs/qa/2026-12-13-taichung-10.md) documents street alignment, storefront access, ramp openings, building overlap, land cover and driving tests. Open the [79 paired views](docs/qa/taichung-10-2026-12-13/compare.html) or [map of remaining issues](docs/qa/taichung-10-2026-12-13/remaining.html) from a local checkout. The maps link to [measured street sections](docs/qa/taichung-10-2026-12-13/sections/scale-view.html) and [driving telemetry](docs/qa/taichung-10-2026-12-13/final/drive-view.html).

## Project layout

| Path | Contents |
|---|---|
| `src/` | Game runtime: map streaming, physics (Rapier), vehicle, camera, rendering, HUD |
| `tools/map-build/` | Map build pipeline (OSM to game data) |
| `tools/models/` | Blender scripts for preparing 3D models |
| `tools/shots/`, `tools/dev/` | Screenshot and handling measurement tools |
| `tests/` | Unit and end-to-end tests |
| `docs/` | Design decisions and milestone reports (Traditional Chinese) |

## Credits

- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL.
- Road widths, lane counts and speed limits, building footprints with floor counts, street trees and sidewalks: Taichung City Government ([road widths](https://data.gov.tw/dataset/83822), [1/1000 road map 2025 edition](https://data.gov.tw/dataset/162899), [buildings 2025 edition](https://data.gov.tw/dataset/158889), [street trees](https://data.gov.tw/dataset/109853), [sidewalk extents](https://data.gov.tw/dataset/178341)), Open Government Data License, version 1.0. Building heights come from the recorded floor counts; OpenStreetMap buildings are kept only for landmarks, named places, metro stations and buildings missing from the government map.
- The elevated metro line and the named places (department stores, hotels, stations) are positioned from OpenStreetMap; their signs show names only and the buildings are simplified stand-ins.
- Terrain: Taiwan Ministry of the Interior 20 m DTM (Open Government Data License, version 1.0).
- The car, street trees and street light models were generated with Tripo AI. The landmark buildings are made with Blender scripts in `tools/models/`.

This is a fan project. It is not affiliated with or endorsed by BMW or MINI.
