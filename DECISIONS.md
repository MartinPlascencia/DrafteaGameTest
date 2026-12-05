# Decision log

One entry per meaningful choice: the decision, the options I considered, why I chose this one, and
what I would revisit with more time.
The brief's guided questions are answered in the entries marked with their topic.

| # | Decision | Guided question |
|---|---|---|
| 1 | PixiJS 8 + TypeScript + Vite | Stack |
| 2 | Four layers; the scene never talks to the server (reusable vs game-specific) | Server boundary, Architecture |
| 3 | `welcome` is the only truth after a reconnect | Server boundary |
| 4 | No send queue, no blind retries: a missing reply means "reconnect" | Server boundary |
| 5 | What the player sees on INTERNAL, drops and timeouts | Server boundary |
| 6 | The `userId` in the URL, and what DevTools can do | Trust and security |
| 7 | Turbo changes timing, never the result | Presentation and feel |
| 8 | Flip and win timing | Presentation and feel |
| 9 | The estimated win is the client's only arithmetic | Server boundary |
| 10 | Asset loading: START waits only for what the first screen shows | Architecture (assets) |
| 11 | Tunables in JSON, per game | Architecture |
| 12 | The first flip asks the player to choose a side | Presentation and feel |
| 13 | Loss messages don't encourage chasing losses | Presentation and feel |
| 14 | What I tested and what I didn't | Working method |
| 15 | What I'm least sure about | Working method |

**AI tools, two rejected proposals** (full detail in [AI_LOG.md](AI_LOG.md)):
1. *Coin animation from Gemini and ChatGPT.* The generated frames didn't hold together as one coin
   turning; I saw it by playing them in sequence, and used Meshi.AI instead.
2. *Compressing the coin animation for load time (Claude).* It hit the number but the coin showed
   visible artifacts; I saw it in the game, reverted it, and loaded the animation in the background
   instead (2.6 s with no quality loss).

---

## 1. Stack: PixiJS 8 + TypeScript + Vite

**Options:** PixiJS; Phaser; Cocos Creator; plain DOM/CSS.

**Why:** the game is a handful of sprites, particles and text over a WebSocket. Pixi is a renderer,
not an engine, so the game structure (scenes, round logic, networking) stays ours and testable
without a framework's lifecycle. It batches sprites, has a `ParticleContainer` (used for confetti)
and filters (the coin's motion blur), and its WebGL path is solid on mid-range Android. TypeScript
types the server contract end to end: a reply shape that doesn't match is a compile error. GSAP for
tweens (one global timeline to pause), Howler for audio unlocking on mobile.

**What I gave up:** Phaser's built-ins (physics, input managers, loader UI) and a larger community
of game examples. Cocos gives a visual editor and a full asset pipeline, at a much larger runtime
and a lock-in to its editor.

**Low-end Android:** render resolution capped at 2× (3× screens cost twice the fill rate for no
visible gain); confetti in one `ParticleContainer` batch with a hard cap; the blur filter is only
attached while the coin spins (quality 2); the game pauses with the tab. Not yet measured on a real low-end device (see #15).

**Twenty games, five people, two years:** I'd keep Pixi but turn `core/` + `utils/` into a versioned
internal package, add a shared asset pipeline (TexturePacker CLI in CI, size budgets that fail the
build) and a per-game template generator. If designers needed to build screens themselves, a
scene editor (Cocos, or Pixi with a layout tool) would become worth its weight.

**Revisit:** measure Phaser vs Pixi bundle size and frame time on the same low-end phone.

## 2. Four layers; the scene never talks to the server

**Options:** scene calls the WebSocket directly; one "network manager"; layered transport → session
→ game API → round controller → scene.

**Why:** the brief's second priority is a clean server/client split. With layers, the outcome data
has exactly one path: server → `CoinFlipApi` (shape check) → `RoundController` (lifecycle) → scene
(draws). The scene only receives `present(round)`, `balance(n)`, `quote(q)`; it cannot place a bet,
read a socket, or invent a number. `GameSession` and `WebSocketClient` know nothing about coins, so
a second game reuses them unchanged (ARCHITECTURE.md).

**Which parts are game-specific and which are reusable?** The rule is the folder:

- **Game-specific:** `games/coinflip/` (API, round controller, views), `scenes/MainScene.ts`,
  `data/coinflip/*.json` and `types/coinflip.d.ts`. That's everything that knows what a coin, a side
  or a multiplier is.
- **Reusable as is:** everything else. The connection (`WebSocketClient`, `GameSession`, the
  protocol types), the shell (`Game`, `SceneManager`, `BaseScene`), loading and sound (`LoadAssets`,
  `Sound`, `StartupTimings`), the layout system (`Scaler` and the `Scaled*` objects, driven by
  `layout.json`), buttons and backgrounds (`Button`, `ShapeButton`, `GradientBackground`, `Effects`)
  and the effects (`PlaneBasicAnimations`, `ConfettiEmitter`, `SplashParticles`, `ObjectsSender`).
  The full list is in ARCHITECTURE.md.

**What would a second game need to change?** Nothing in the reusable part. It adds:
1. its message types and an API class on top of `GameSession` (`CoinFlipApi` is the template);
2. its round controller, keeping the same recovery rules (`welcome` is the truth, never resend a
   bet blindly, ack after presenting) and changing only the states in between;
3. its views, a scene and a `data/<game>/` folder (texts, effects, layout, rules);
4. its asset bundles in `assets.json` and its `gameId` in `network.json`.

**Revisit:** the controller emits events the scene subscribes to; with several games I'd make the
"view contract" (spin / present / abort…) an explicit interface each game implements, and move the
round controller's shared recovery logic into a base class.

## 3. `welcome` is the only truth after a reconnect

**Options:** save the round and balance locally and restore them; replay the server's re-sent
replies; rebuild everything from `welcome`.

**Socket drop or reload mid-flip, step by step:**
1. The client keeps only the `sessionId` (tab `sessionStorage`). No result, balance or round is
   stored locally.
2. It reconnects with `?userId=…&sessionId=…`, sends `hello`, waits for `welcome`.
3. From `welcome` it rebuilds: the balance, and `openRound` if any.
4. `openRound` present → the coin spins and lands on `openRound.result`; the win screen shows
   `openRound.payout` and the applied multiplier; then `ack_round`.
5. No `openRound` while a `place_round` was in flight → no round was created; the coin stops without
   landing and the player reads "Your bet was not placed".
6. An `ack_round` in flight → re-sent if the round is still open (harmless twice), otherwise settled.

**What it refuses to trust:** anything local about money or outcome (it never had it), a reply that
doesn't match its request's `reqId` (dropped), a reply whose shape is wrong (treated as an error,
never guessed), and re-sent replies from before the drop (logged; `welcome` already decided).

**Why not rely on the server re-sending missed replies?** It only re-sends what it hadn't handed to
the socket; a reply lost in flight is not re-sent. `welcome` is complete, replays are not.

**Revisit:** if the server ever stops putting the open round in `welcome` (several games, rounds
with many steps), add an explicit `get_open_round` after `welcome` instead of trusting one field.

## 4. No send queue, no blind retries: a missing reply means "reconnect"

**Options:** queue messages while disconnected and flush on reconnect; retry a request that gets no
reply; no queue, and treat a missing reply as a broken connection.

**Why no queue:** the first message on a socket must be `hello`, and a queued bet replayed after a
reconnect could use an expired quote or be placed twice. Requests only go out when the session is
ready; a bet with an unknown outcome waits for `welcome`. Quotes are single-use on the server
(consumed by the round), so the controller fetches a fresh one after every round, and a flip waits
for a quote request that is already in flight instead of using the one it replaces.

**How I tell lost from slow:** the server answers in order, and TCP doesn't drop single messages on
a live socket. So a reply can't be "lost" while the socket is alive, only slow; and a slow reply
blocks everything behind it. Rules:
- Ping every 5 s (the server sends no heartbeat); no answer in 6 s → dead → reconnect.
- Any request without a reply after 10 s → the connection is not trustworthy → fail it as
  `TIMEOUT` ("outcome unknown") and reconnect; `welcome` then says what happened.
- The mock server's injected 2 s delay is well inside both limits, so slow ≠ dead.

**Rejected:** per-request retry (could double a bet), short timeouts (a 2 s delay would look dead).

**Revisit:** tune the 5 s / 6 s / 10 s numbers from real network data (see #15), and if the server
added idempotency keys to `place_round`, a safe automatic retry would become possible.

## 5. What the player sees when the server fails

**Options:** hide errors and retry silently; show a generic error dialog; show a specific,
recoverable state per case that never pretends to know the outcome. I chose the last one.

| Situation | Player sees | Why that's right |
|---|---|---|
| `INTERNAL` on `place_round` (~1 in 15) | coin stops without landing, "Flip failed. Your bet was not taken." | the server answered: no round exists, nothing was charged |
| `QUOTE_EXPIRED` | "The multiplier was updated. Flip again to confirm." + new quote | the player must agree to the new price |
| `ROUND_OPEN` | the open round is fetched and played back | a round they own exists; show it |
| Socket drop mid-flip | coin keeps spinning, "Reconnecting…" banner, then the real outcome | the outcome is unknown until `welcome`; spinning is honest |
| Drop when idle | "Reconnecting…" banner, controls locked | nothing to lose; no blocking dialog |
| Another tab took over | blocking "Playing elsewhere" + PLAY HERE | two tabs must not fight over one session |
| Server unreachable | "Can't connect" + RETRY | after backoff gives up |

The rule behind every row: **never show a result that wasn't received**. Every state can be left
without reloading the page: the player flips again, waits for the reconnect, or taps RETRY / PLAY
HERE.

**Revisit:** test the wording with players; "your bet was not taken" is the line that matters most
for trust, and it should be checked against what support teams hear.

## 6. Trust and security: the `userId` in the URL

**Options:** keep the contract as given and document the risk; invent a client-side token scheme;
leave it to the server and say exactly what has to change. The server owns identity, so I did the
third.

**Before real money, the contract needs:** authentication (a short-lived signed token from the
platform, not a `userId` anyone can type), `wss://` only, server-side validation of everything (it
already decides outcomes), rate limits, and an audit trail of rounds.

**What belongs to the client:** get the token from the platform's login flow and pass it on connect
(never in a URL that ends up in logs; an auth message or header), refresh it on reconnect, never
persist it in `localStorage`, and keep refusing to compute money.

**What someone with DevTools would try first:** change `?userId=` to another player, edit the
`balance` text or JS variables, call `place_round` with a huge bet or a tampered `quoteId`, replay
or forge WebSocket frames. **What stops them:** the client holds nothing worth tampering with: the
balance on screen is display only; bets, quotes and outcomes are validated and decided on the server
(`INVALID_BET`, `QUOTE_EXPIRED`, `INSUFFICIENT_BALANCE`). What does **not** stop them today is the
`userId`: with this contract, impersonation is one URL edit away; that's the server's fix (authentication, above).

**Revisit:** add the token flow to `GameSession` behind the same `hello` once the platform defines
it; nothing above the session layer would change.

## 7. Turbo changes timing, never the result

**Options:** skip to the final frame; hide the coin and show the result text; speed up the same
animation. I chose speeding up.

During a flip the FLIP button reads TURBO. It enables only once the server's result has arrived,
and then only speeds up playback (4×) and skips the remaining minimum loops. The coin still lands on
the exact frame sequence for `round.result`. The coin view has no way to land anywhere else: landing
takes the side as an argument, and spin has no result at all.

**Rejected:** a skip that jumps straight to the final frame (loses the landing, feels like a cut);
allowing Turbo before the result (nothing to land on yet).

**Revisit:** a persistent "auto-turbo" toggle for players who flip a lot, using the same speed-up.

## 8. Flip and win timing

**Options:** land as soon as the result arrives (fast but flat when the server is quick, and jumpy
when it's slow); a fixed-length flip; a minimum build-up that stretches while waiting. I chose the
last one: the spin keeps going for as long as the server takes, then finishes with the same landing.

- **Anticipation:** the coin spins at least two full loops even if the result is already here, so
  every flip has the same build-up and Turbo has something to cut.
- **Motion:** a horizontal blur fades in when the loop starts and out before landing; the landing
  frames slow down one by one (45 → 120 ms) and end with a small bump.
- **Win:** land → camera shake, glow burst, coin wiggle, reward rays → win screen ~1.8 s later with
  the payout counting up → CLAIM → coins fly to the wallet, balance wiggles, cash sound.
- **Loss:** a short red wash and a neutral message; no long pause.
- **Balance:** it only ever shows the server's latest number. It drops when the server takes the
  bet (`balance_changed`), and the payout arrives with the `acked` reply, which the client sends
  after CLAIM, so it lands as the coins reach the wallet.
- **Phones:** tapping START also switches Android phones to full screen, for more room and no
  address bar.

**Tried and rejected:** opening the win screen on landing (its dark backdrop hid the shake and the
coin's moment); a stronger shake (felt like an error). Every number lives in
`data/coinflip/effects.json`.

**Revisit:** shorten the win sequence for small wins (scale the celebration with payout / bet), and
test the timings with real players rather than by my own eye.

## 9. The estimated win is the client's only arithmetic

**Options:** show only the multiplier and let the player multiply; ask the server for the potential
win (no such message); show bet × quoted multiplier, clearly labelled as an estimate.

The brief asks for the potential win shown live, and the contract has no field for it. The client
shows bet × quoted multiplier, rounded to cents, labelled **EST. WIN**, and shows "—" without a
quote. It is never sent to the server or credited; the win screen counts up to `round.payout`. If
the applied multiplier differs from the quote, the player is told ("Multiplier changed to x1.90").

**Revisit:** ask for a `potentialPayout` field in the quote, so even this multiplication moves to the
server and rounding can never disagree.

## 10. Asset loading: START waits only for what the first screen shows

**Options:** load everything behind the loading bar (simple, 4.6 s); load everything lazily on first
use (fast START, but the first flip would stall); load what the first screen needs, then the rest in
the background. I chose the last one.

**Strategy:** three bundles in `data/assets.json`, loaded in order of when the player needs them:

| Bundle | Contents | When | Blocks |
|---|---|---|---|
| `load-screen` | loading atlas, font (preloaded from `index.html`) | page load | the loading screen |
| `game-screen` + flip, land and win sounds | UI atlas, resting heads and tails faces | during the loading bar | **START** |
| `game-extras` + other sounds | flip animation, reward rays, win coins, button click, win-screen, coins and cash sounds | right after START is tappable, in the background | only **FLIP** (the flip animation) |

**How I decided what loads before the first interaction:** I asked what the very first screen
draws and what the first tap needs. The first screen is the coin at rest, the bet controls and the
balance, so START needs the UI atlas and the two static coin faces. The flip, land and win sounds
come too, because the brief requires them to work from the first tap and I didn't want that to
depend on download timing. To make that cheap I cut them down (mono, lower bitrate, trailing silence
trimmed): ~37 kB together instead of ~112 kB. The START button plays the flip sound, so the button
click doesn't need to be there yet; it and the celebration sounds (win screen, coins, cash) load in
the background. Nothing else is visible until the first flip, and before that the player has to
choose a side and a bet, which gives the background download a few seconds. So the biggest file,
the 262 kB flip animation, moved out of the critical path, and the coin shows still faces until it
arrives.

**Safety nets:** FLIP waits for the flip animation; if the player is faster than the download they
see a "Loading…" banner, and a failed download is retried twice before a message. Missing sounds or
effects never block the game (`allSettled`).

**Audio after the first tap:** mobile browsers keep audio locked until the player touches the page.
START is that first touch: Howler unlocks the audio context on it, so every sound after START plays,
and the START tap itself plays the flip sound.

**How I measured it:** Chrome throttled to 1.6 Mbps / 750 kbps / 150 ms, production build, cache
off, with `StartupTimings` marks in the console. START went from 4.64 s to 2.64 s, after 309 kB
of the 899 kB total, then to 2.78 s once the required sounds moved before START: 0.14 s I chose to
spend so audio never depends on download timing (PERFORMANCE.md). Other savings along the way: WebP images, a trimmed WOFF2 font,
a re-exported UI atlas (153 → 15 kB), unused sounds and fonts removed.

**Rejected:** compressing the coin animation harder (saved ~75 kB, looked visibly worse); loading
the game sounds before START at their original size (~110 kB more, pushing START past 3 s); I
shrank the required ones instead.

**Revisit:** fetch the first quote in parallel with the assets, and add size budgets to the build.

## 11. Tunables in JSON, per game

**Options:** constants at the top of each class (my first version, see AI_LOG); one big config file;
one JSON file per concern (texts, effects, layout, rules) per game.

Texts, timings, effect strengths, screen layout and client-side rules live in
`data/coinflip/{texts,effects,layout,game}.json`, read through a typed `config.ts` (a missing key is
a build error). A designer can retune the game without touching a scene, and a second game gets its
own folder. Component internals (where a caption sits in its button) stay in code with the drawing
that depends on them.

**Revisit:** load texts per language (`texts.es.json`), and validate the JSON at startup so a typo in
a hand-edited file shows a clear error instead of a broken screen.

## 12. The first flip asks the player to choose a side

**Options:** default to heads; remember the last side; make the player choose before the first flip.

The side button starts as "CHOOSE SIDE" and pulses; FLIP is off until a side is chosen. It's a
deliberate choice by the player (no default bet on heads), and it covers the second or so the flip
animation needs to load in the background. A round recovered after a reload already has a side, so
it skips the prompt. After the first flip the last side is kept.

**Revisit:** check with real players whether the prompt slows them down; if it does, keep it only
for the very first session.

## 13. Loss messages don't encourage chasing losses

**Options:** no message at all; upbeat "try again" lines; friendly, neutral lines.

The loss lines are friendly but none suggests the next flip is more likely to win ("Not this time.
Good luck!", not "The next one's yours!"). Real money moves through this client; copy that nudges
players to chase losses is a responsible-gambling problem, not a tone choice.

**Revisit:** have the lines reviewed by whoever owns responsible gambling at Draftea, and add the
usual tools (session time, loss limits) that belong to the platform, not this game.

## 14. What I tested, and what I didn't

**Tested against the real mock server:**
- Connection layer (`npm run test:ws`, `test.html`): handshake, reqId matching, quotes,
  `INVALID_BET`, `QUOTE_EXPIRED`, `ROUND_OPEN`, a full round, double ack, drop mid-request, drop with
  a round open, reload resume, session replacement and takeover, unknown game, server down.
- Round controller scenarios: drop right after FLIP, drop while acknowledging, reload with a round
  in the air, a round opened elsewhere, a second tab, insufficient balance. Soak: 60 flips with
  faults on and 15 random drops, twice: the controller's balance always equalled the server's, no
  round left open, no double settles. These scripts ran outside the repo (KNOWN_GAPS).
- Load time with Chrome throttling.
- Layouts at many resolutions in Chrome's device emulation, portrait and landscape, including the
  brief's 390×844 phone viewport, and on desktop windows of different sizes. Everything is placed as
  a fraction of the screen per orientation (`Scaler` + `layout.json`), so there are no fixed
  breakpoints to miss.
- Played on a real phone, a Samsung Galaxy S24 Ultra in Chrome for Android (the demo recording).

**Not tested:** visual regressions (no screenshot tests), other browsers than Chrome, old or low-end
phones, long sessions for memory growth.

**Options:** unit tests with a fake socket; tests against the real mock server; manual play only.
I chose the real mock server, because its faults (delays, `INTERNAL`, drops) are exactly what has to
be survived, and a fake would only test my own idea of them.

**Why this split:** the risk in this brief is in the money path under faults, so that's where tests
went; the visuals are checked by eye in portrait and landscape.

**Revisit:** move the controller scenarios and the soak into the repo and run them in CI with a
fixed `--seed`, then add a few screenshot tests of the main screens.

## 15. What I'm least sure about

**How the game behaves on really old phones with a bad connection.** I'm fairly confident it works
on mid-range phones and on a throttled connection: START is ready in 2.8 s at 1.6 Mbps, effects
use batched particles, and the blur only runs while the coin spins. But the load times were measured in
desktop Chrome with network throttling, which doesn't slow down the CPU, the GPU or the memory,
and the only real phone I played on is a high-end one (Galaxy S24 Ultra). On a very low-end device, realtime online games are often barely playable: the
JavaScript takes longer to start, WebGL is slow or limited, and the browser can kill a background
tab or a socket. Any of those could push START past 3 s, make the flip stutter, or cause more
reconnects than the mock server's faults ever produced.

**How I'd find out:** play it on two or three really old Android phones (2 GB RAM or less, an old
Chrome) over a real weak mobile connection, not DevTools throttling. Measure `start-tappable` and
the frame rate during a flip and a win, and count reconnects in a 10-minute session. If it falls
short, the first levers are: lower the renderer resolution on weak devices, turn off the blur and
cut the particle counts, and load fewer sounds before the first flip.
