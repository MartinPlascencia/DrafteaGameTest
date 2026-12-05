# Performance

## Target

From the brief: first interactive in under 3 s on a throttled mobile connection.
I define "interactive" as **START is tappable** and the next screen can take a side and a bet with no further waiting.

## How it was measured

- **Build:** production (`npm run build && npm run preview`), not the dev server. Vite dev serves unbundled modules and isn't representative.
- **Browser:** Chrome DevTools, *Disable cache* on, custom network profile **1.6 Mbps down / 750 kbps up / 150 ms latency**. No CPU throttling: the network was the bottleneck being measured.
- **Clock:** `src/utils/StartupTimings.ts` calls `performance.mark()` at each milestone and prints the time since navigation start to the console. The marks also appear in the Performance panel's *Timings* track.

| Mark | Meaning |
|---|---|
| `js-running` | bundle parsed, `main.ts` started |
| `loading-screen-visible` | loading atlas + font in, first frame drawn |
| `server-welcome` | WebSocket `welcome` received (balance known) |
| `start-tappable` | `game-screen` bundle + click and flip sounds loaded, START enabled |
| `background-assets-loaded` | flip animation, rays, remaining sounds done |

Each figure below is a single run, so expect ±0.1 s between reloads (e.g. 2.62 s and 2.64 s for the same build).

## Results

| Step | Change | `start-tappable` |
|---|---|---|
| Baseline | template assets, everything loaded before START | **4.64 s** |
| 1 | removed unused sounds and bitmap fonts; coin sheet PNG → WebP; font TTF → WOFF2 | — |
| 2 | non-critical sounds, flip animation and reward rays moved to a background bundle | — |
| 3 | `game_atlas` re-exported (153 → 15 KB); font subset (41 → 21 KB); `preload` links for the loading atlas and font; Pixi workers off so preloads are reused | — |
| (rejected) | coin animation compressed harder | 3.85 s, artifacts visible on the coin: reverted |
| 4 | START waits only for the two static coin faces; flip animation loads in the background, covered by "choose your side" | **2.62 s** |
| 5 | flip sound re-encoded (36 → 9 kB) and moved before START, so the first flip always has it | not re-timed (+9 kB before START) |

Only the baseline and final builds were timed end to end; steps 1–3 were measured by file size.

### First-load size

One throttled reload of the production build (cache disabled). Chrome's bottom bar: **921 kB
transferred in 27 requests**, Finish 5.81 s (the last *background* file), DOMContentLoaded 1.41 s.

| Group | Files | Transferred |
|---|---|---|
| **Before START** | page (1.2), font (22.1), loading atlas (27.8), JS chunks (208.8), game atlas (16.6), heads + tails faces (31.5), click sound (8.6) | **~317 kB** |
| After START, in the background | coin animation (263.4), reward rays (52.4), 6 sounds (227.6), win-screen coin bursts (60.5) | ~604 kB |
| Total | | 921 kB |

Before the changes, everything (~1,426 kB of assets plus the JS) loaded before START.

This run is from before step 5: the flip sound (36.2 kB here, in the background) is now ~9 kB and
loads before START, so the pre-START total is ~326 kB and the background ~568 kB.

### Startup timeline

From `StartupTimings` in the console, on a reload with the same setup:

| Moment | Time | Transferred so far |
|---|---|---|
| `js-running` | 1.43 s | 197 kB |
| `loading-screen-visible` | 2.18 s | 254 kB |
| `server-welcome` | 2.34 s | 255 kB |
| **`start-tappable`** | **2.64 s** | **309 kB** |
| `background-assets-loaded` | 5.88 s | 899 kB |

START is ready at 2.64 s, after about a third of the bytes. The other ~590 kB keep loading for
another 3.2 s while the player chooses a side and a bet, and nobody waits for them.

![Console startup timings](docs/perf-startup-console.png)

![Network panel, throttled reload](docs/perf-throttled.png)

## Runtime

What keeps frame time low on a mid-range phone (not formally profiled on a device):

- Confetti and coin splashes use one `ParticleContainer` each, so they're a single draw call, with a cap on the particle count.
- The motion blur filter is attached only while the coin spins, at quality 2, and removed when it lands.
- Renderer resolution is capped at 2× `devicePixelRatio`.
- GSAP and the ticker pause when the tab is hidden.
- UI is in one atlas (`game_atlas`), so the idle screen batches into a few draw calls.

## What I'd do next

- Measure on a real low-end Android over a real 3G-like connection, not just DevTools.
- Add size budgets to the build (fail CI if the pre-START payload grows past ~350 KB).
- Fetch the first quote in parallel with the asset load so the multiplier is ready on the first screen.
