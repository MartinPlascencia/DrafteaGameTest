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

`hello` first, nothing sent before `welcome`, every reply matched by `reqId`, a ping every 5 s, and
any silence (6 s on a ping, 10 s on a request) means reconnect with the saved `sessionId`. After a
reconnect **`welcome` is the source of truth**: an open round is played back and acked, no open
round means the bet wasn't placed. Details and reasons: DECISIONS #3–#5.

## Reusable vs game-specific

| Reusable as is (knows nothing about coins) | Coin-flip specific |
|---|---|
| **Shell:** `Game` (resolution cap, pause reasons), `SceneManager` (fades), `BaseScene` (lifecycle) | `games/coinflip/`: `CoinFlipApi`, `RoundController`, `CoinFlipGame` |
| **Network:** `WebSocketClient`, `GameSession`, `TypedEmitter`, `EventsSystem`, protocol types, `network.json` | `games/coinflip/views/`: coin, side selector, bet wheel, balance, win screen… |
| **Loading and sound:** `LoadAssets` (bundles), `Sound` (Howler: volume, mute, suspend with the tab), `StartupTimings` | `scenes/MainScene.ts`: draws the controller's events |
| **Layout:** `Scaler` + `ScaledContainer` / `Sprite` / `Text` / `BitmapText` (position and size as a fraction of the screen, per orientation, from `layout.json`) | `data/coinflip/*.json`: texts, effects, layout, bet limits |
| **UI:** `Button`, `ShapeButton` (drawn, no art), `GradientBackground`, `Effects` (fades, `redFade`) | `types/coinflip.d.ts`: the coin flip messages |
| **Effects:** `PlaneBasicAnimations` (pop, fade, wiggle, pulse, shake, camera shake…), `ConfettiEmitter`, `SplashParticles`, `ObjectsSender`, `Pool`, `MaskImage` | |

`MessageToast` and `ConnectionStatusView` are generic enough to move to `helpers/` with small changes.

### A second game

Nothing in the reusable column changes. The new game adds:
1. `types/<game>.d.ts` and `games/<game>/<Game>Api.ts` on top of `GameSession` (`CoinFlipApi` is the
   template).
2. Its round controller, with the same recovery rules (`welcome` is truth, never resend a bet
   blindly, ack after presenting); only the states between "requested" and "settled" change.
3. Its views, a scene, a `data/<game>/` folder, its bundles in `assets.json`, and its `gameId`.

## Assets and loading

Three bundles: `load-screen` (loading atlas, font), `game-screen` (UI atlas, resting coin faces) and
`game-extras` (flip animation, win effects). START waits for the first two plus the flip, land and win sounds;
the rest loads in the background. Reasons: DECISIONS #10; numbers: PERFORMANCE.md.
