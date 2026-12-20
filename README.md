# Fjordlight Post

[![make.fun · best-flight-game-20261220-1200](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/c6179281-oss/fjordlight-post/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/c6179281-oss/fjordlight-post/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)

Bounty: https://make.fun/bounty/best-flight-game-20261220-1200

A sunrise mail flight over a Norwegian fjord, built for the make.fun
"best flight game" bounty. You fly a cream-and-teal high-wing mail plane from a
grass-bench runway, thread **8 glowing post rings** up the fjord, drop
**2 parcels** onto target rafts moored in the channel, then ride the west wall
home and land southbound on the strip. Dawn light, pine slopes, snow peaks, red
cabins, a lighthouse with a rotating beam, fishing boats, hot-air balloons and
a waterfall — all drawn in 3D on a plain 2D canvas, with every sound synthesised
in WebAudio. No libraries, no assets, no network requests: the whole game is
the static files under `game/`.

## The run

1. **Take off** heading north (full throttle, rotate around 130 km/h).
2. **Thread rings** — gold is next, teal are waiting, green are done. Centre
   hits pay bonus points, and every ring tops up your fuel a little.
3. **Drop parcels** with Space over each raft. Parcels fall under a small
   parachute; score by distance from the bullseye. Lead the target: your
   forward speed carries the parcel.
4. **Land** back on the runway heading south. Gear down (G), flaps (F) help,
   flare gently — sink rate, alignment and gear decide the landing grade.
5. Final score blends rings, drops, landing quality, hull and fuel remaining,
   and a time bonus, graded S / A / B / C / D. Best score is kept locally.

Mind the stall (slow + nose-up), the fuel gauge, balloon envelopes, the
lighthouse, and the fjord walls. Water and mountainside arrivals end the run
with a readable outcome card.

## Controls

| Input | Action |
| --- | --- |
| Shift / Ctrl | throttle up / down (mouse wheel works too) |
| ↑ ↓ or W S | pitch nose up / down |
| ← → or A D | bank left / right |
| Mouse drag | steer (bank + pitch) |
| Q / E | rudder |
| Space | drop parcel (over a raft objective) |
| C | chase ⇄ cockpit camera (lit gauges, artificial horizon, yoke) |
| G / F | landing gear / flaps |
| P | pause |
| M | mute |
| R | restart the run |
| Enter | start / fly again |

The HUD carries a compass tape with an objective bearing bug, airspeed and
altitude tapes, vertical speed, throttle/fuel/hull bars, a fjord minimap with
the route, an objective pointer with range, and stall/fuel/gear warnings.

## Run it

```sh
node serve.ts          # then open http://localhost:8080
```

Or open `game/index.html` through any static file server. Deterministic
screenshot scenes live at `?shot=cover`, `?shot=title`, `?shot=cockpit` and
`?shot=landing` (see `shots.json`).

Entry program (copies `game/` + `screenshots/` to the output directory and
writes `dossier.json` via the vendored make.fun library):

```sh
MAKEFUN_OUTPUT_DIR=/tmp/fjordlight-out node main.ts
```

## Source layout

| File | Job |
| --- | --- |
| `game/index.html` | page shell and canvas |
| `game/src/world.js` | fjord terrain height field, runway, landmarks |
| `game/src/flight-model.js` | throttle, pitch, banked turns, stall, touchdown grading |
| `game/src/missions.js` | the mail route, ring/drop detection, scoring, grades |
| `game/src/render-terrain.js` | camera projection, sky, terrain mesh, rings, rafts, scenery |
| `game/src/render-plane.js` | chase-view aircraft and cockpit with lit gauges |
| `game/src/hud.js` | compass/tape/bar instruments, minimap, title/results/crash screens |
| `game/src/audio.js` | synthesised prop, wind, chimes, splashes, stall beeper |
| `game/src/main.js` | input, state machine, parcels, particles, collisions, shot scenes |
| `main.ts` | make.fun entry program (dossier) |
| `serve.ts` | local static server for development |
| `vendor/makefun-game.ts` | vendored make.fun library, unchanged |

## License

MIT — see `LICENSE`.
