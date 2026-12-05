# Architecture

The client is four layers stacked on a WebSocket. Each layer only talks to the one below it, and
**only the bottom three know the server exists**. The scene draws; it never decides.

```mermaid
flowchart TB
    subgraph game["Game-specific (games/coinflip, data/coinflip, scenes)"]
        scene["<b>MainScene + views</b><br/>coin, controls, balance, win screen<br/><i>draws what it is told</i>"]
        rc["<b>RoundController</b><br/>round lifecycle + recovery<br/><i>no Pixi</i>"]
        api["<b>CoinFlipApi</b><br/>typed coin flip calls<br/><i>reply shape checks</i>"]
    end
    subgraph framework["Reusable for any game (core, utils)"]
        session["<b>GameSession</b><br/>hello/welcome, reqId matching,<br/>heartbeat, sessionId, replaced"]
        ws["<b>WebSocketClient</b><br/>socket, reconnect + backoff"]
    end
    server[("Mock server<br/><b>decides everything</b>")]

    scene -- "flip / setBet / setPick / presentationDone" --> rc
    rc -- "spin / present(round) / abort / balance / quote / notice" --> scene
    rc --> api --> session --> ws <--> server
```

## The layers

| Layer | File | Knows about | Never does |
|---|---|---|---|
| Transport | `utils/WebSocketClient.ts` | sockets, close codes, backoff | parse game messages |
| Session | `core/GameSession.ts` | the platform contract: `hello` → `welcome`, `reqId`, `ping`, `error`, `session_replaced` | know what a coin is |
| Game API | `games/coinflip/CoinFlipApi.ts` | coin flip messages (`get_quote`, `place_round`, `ack_round`…) and their shapes | decide, retry, compute |
| Round logic | `games/coinflip/RoundController.ts` | the round lifecycle (idle → requesting → presenting → acknowledging → settled, + recovering) | draw anything |
| Presentation | `scenes/MainScene.ts`, `games/coinflip/views/*` | Pixi, animation, sound, layout | talk to the server |

`CoinFlipGame.ts` creates session + API + controller **once** for the app (scenes come and go, the
connection stays). `Game.ts` starts it at boot, so the handshake runs while the loading screen loads.

## Where "the server decided" ends

Everything the player sees about money or outcome arrives in a server message and is passed down
unchanged: the result, the applied multiplier and the payout come from `round`; every balance from
`welcome`, `balance`, `acked` or `balance_changed`; the multiplier from `quote` / `quote_changed`.

- The coin can only **land on a side it is given** (`CoinView.land(result)`); `spin()` is open-ended.
- The win screen counts up to `round.payout`; the balance rolls to the server's number.
- The one number the client computes is the **estimated win** (bet × quoted multiplier), labelled
  "EST. WIN" and never sent or credited (see DECISIONS.md).

## Connection and recovery

- `hello` is always the first message. Nothing else is sent until `welcome`; there is no send queue.
- Every request gets a `reqId`; replies are matched to it, duplicates are dropped.
- The client pings every 5 s; no reply in 6 s, or any request unanswered for 10 s on an open socket,
  means the connection is not trustworthy → reconnect (replies arrive in order, so a missing one
  means nothing after it arrived either).
- On every reconnect the URL carries the saved `sessionId` and **`welcome` is the source of truth**:
  - an `openRound` is played back (same result, same applied multiplier) and then acked;
  - no `openRound` while a flip was in flight → the bet was not placed, the player is told so;
  - an ack in flight → re-sent if the round is still open, otherwise the round counts as settled.
- `session_replaced` / close 4009 stops reconnecting and offers PLAY HERE.

## Reusable vs game-specific

Everything outside `games/coinflip/`, `data/coinflip/` and `scenes/MainScene.ts` knows nothing about
coins and can go into the next game unchanged.

### Reusable as is

**Game shell (`core/`, `Game.ts`)**

| File | What it gives the next game |
|---|---|
| `Game.ts` | Pixi app setup, resolution cap (2×), pause/resume with reasons (tab hidden, menu…) |
| `core/SceneManager.ts` | Scene switching with fade transitions, resize and pause forwarding |
| `core/BaseScene.ts` | Scene lifecycle: `init` → `resize` → `update` → `onExit`, plus pause hooks |
| `core/GameSession.ts` | The platform contract: `hello`/`welcome`, `reqId` matching, heartbeat, timeouts, recovery |

**Networking and plumbing (`utils/`)**

| File | What it does |
|---|---|
| `WebSocketClient.ts` | Generic transport: connect, reconnect with backoff, JSON in/out, close codes |
| `TypedEmitter.ts` | Typed events for objects with several instances (transport, session, controller) |
| `EventsSystem.ts` | App-wide event bus for global events |
| `LoadAssets.ts` | Pixi `Assets` manifest and bundles, with progress callbacks |
| `Sound.ts` | Howler wrapper: load, play, stop, master volume, mute, suspend/resume with the tab |
| `StartupTimings.ts` | `performance.mark` milestones with console output (PERFORMANCE.md) |
| `Pool.ts` | Object pool with explicit release, used by the particle and sender effects |

**Effects (`utils/`)**, all tuned from JSON

| File | What it does |
|---|---|
| `PlaneBasicAnimations.ts` | GSAP one-liners: press, pop/unpop, fade, wiggle, shake, pulse, slide in/out, move, camera shake |
| `ConfettiEmitter.ts` | Falling confetti in one `ParticleContainer` (gravity, drag, sway, tumble) |
| `SplashParticles.ts` | Sprite bursts from a point, optionally frame-animated (spinning coins), random speed/angle |
| `ObjectsSender.ts` | Pooled sprites flying from A to B (the coins to the wallet) |
| `MaskImage.ts` | Image revealed by a moving mask, for progress bars (not used by coin flip) |

**UI helpers (`helpers/`)**

| File | What it does |
|---|---|
| `Scale/Scaler.ts` | Positions and sizes an object as a fraction of the screen, separately for portrait and landscape (`UIAssetConfig` from `layout.json`) |
| `Scale/ScaledContainer`, `ScaledSprite`, `ScaledText`, `ScaledBitmapText` | Pixi objects with a `scaler` built in |
| `Button.ts` | Textured button with label, press animation, click sound, enabled state |
| `ShapeButton.ts` | Same button drawn with `Graphics` (rounded rect or circle): no art needed, sharp at any size |
| `GradientBackground.ts` | Full-screen two-color gradient, horizontal or vertical |
| `Effects.ts` | Full-screen overlays: scene fade, color flash (`redFade` on a loss) |

**Contract and config:** `types/protocol.d.ts`, `types/network.d.ts`, `types/game.d.ts`,
`data/network.json`, `data/colors.ts`, `data/fonts.ts`.

### Coin-flip specific

| Where | What |
|---|---|
| `games/coinflip/CoinFlipApi.ts`, `RoundController.ts`, `CoinFlipGame.ts` | Coin flip messages, round lifecycle, wiring |
| `games/coinflip/views/*` | Coin, side selector, bet wheel, balance, toast, win screen… (`MessageToast` and `ConnectionStatusView` would move to `helpers/` with little change) |
| `scenes/MainScene.ts` | Draws the controller's events |
| `data/coinflip/*.json` | Texts, effects, layout, bet limits |
| `types/coinflip.d.ts` | The coin flip messages |

### A second game

1. Add `types/<game>.d.ts` with its messages and `games/<game>/<Game>Api.ts` on top of `GameSession`
   (typed calls, ~150 lines following `CoinFlipApi`).
2. Write its round controller. The recovery rules (welcome is truth, never resend a bet blindly,
   ack after presentation) carry over; only the states between "requested" and "settled" change.
3. Add its views, a scene, and `data/<game>/` config. Set `gameId` in `network.json`.

Nothing in `core/` or `utils/` changes. What would change at scale (20 games, 5 people) is covered in
DECISIONS.md.

## Assets and loading

`data/assets.json` declares three bundles: `load-screen` (logo, bar, font), `game-screen` (what the
first screen needs: UI atlas + the two resting coin faces) and `game-extras` (flip animation, win
coins, reward rays). START waits for the first two plus the click sound; everything else loads in
the background right after START is tappable. Details and numbers: PERFORMANCE.md.
