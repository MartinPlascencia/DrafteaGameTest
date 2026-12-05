# Coin Flip — Draftea casino game client

A coin flip game client for a phone browser. The server decides every outcome; this client only
plays it back. Built with **PixiJS 8 + TypeScript + Vite**, talking to the challenge's mock server
over one WebSocket per player.

**Demo:** [screen recording on a phone](https://drive.google.com/file/d/1Gk6_NL5cU56Tpin_wcdljJC0x8Bzcqgv/view?usp=sharing) (Google Drive). There's no public URL: KNOWN_GAPS explains why.

## Run it

You need **Node 24+** (the mock server requires it) and npm.

The game and the mock server are **two separate repos** on purpose: the server is Draftea's,
unchanged, and this repo is only the client, the way a real game would talk to a backend it doesn't
own. Run each in its own terminal.

**1. Mock server** (from the challenge repo):

```bash
git clone https://github.com/Drafteame/challenge-coinflip && cd challenge-coinflip
npm install
npm start                      # ws://localhost:8080, faults on (delays, INTERNAL errors, drops)
```

**2. Game** (this repo, in another terminal):

```bash
npm install
npm run dev                     # opens http://localhost:5173 in Chrome
```

That's it: tap **START**, choose a side, set a bet, **FLIP**.

### Options

- Server address, game, user and timings live in [`src/data/network.json`](src/data/network.json).
- URL overrides for testing: `?wsHost=192.168.0.10&wsPort=8080&userId=ana`.
- Repeatable runs without fault injection: `npm start -- --faults off` on the mock server.
- A reload keeps the same session (the `sessionId` is kept in the tab's `sessionStorage`).

## How to play

| Control | What it does |
|---|---|
| Side button | Pick heads or tails. The first flip of a session asks you to choose. |
| BET | Opens a picker (1–1000): drag or scroll the wheel, or use −50 / +50, then CONFIRM. |
| MULTIPLIER / EST. WIN | The multiplier the server quoted for your bet, and bet × that multiplier. |
| FLIP | Places the bet. While the coin is in the air it becomes **TURBO**: once the server's result is in, it speeds the landing up (same result). |
| CLAIM | On a win, settles the round; the balance updates from the server. |

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server with hot reload (opens Chrome). |
| `npm run build` | Production build into `dist/`. |
| `npm run preview` | Serves the production build (use this to measure load time). |
| `npm run test:ws` | Opens the connection test page against the running mock server. |

## Documents

- [ARCHITECTURE.md](ARCHITECTURE.md) — layers, the server boundary, what a second game reuses.
- [DECISIONS.md](DECISIONS.md) — the decision log, including the brief's guided questions.
- [PERFORMANCE.md](PERFORMANCE.md) — what was measured, how, and what changed because of it.
- [KNOWN_GAPS.md](KNOWN_GAPS.md) — what was left out or left rough, and why.
- [AI_LOG.md](AI_LOG.md) — how AI tools were used: kept, changed, rejected.

## Libraries

| Library | Why |
|---|---|
| [PixiJS 8](https://pixijs.com/) | WebGL 2D renderer: batched sprites, filters, particle container; small, no game-framework lock-in. |
| [GSAP](https://gsap.com/) | Tweens and timelines; one global timeline we pause with the game. |
| [Howler.js](https://howlerjs.com/) | Audio across mobile browsers, including unlocking on the first tap. |
| Vite + TypeScript | Fast dev server, small production bundles, typed server contract. |

## Art and sounds

- **Sounds:** mostly from my own past sound libraries, plus free-to-use sounds from Pixabay.
- **Images:** mostly generated with ChatGPT. Most buttons aren't images at all: they're drawn
  with PixiJS `Graphics` rounded rectangles (`helpers/ShapeButton.ts`).
- **Coin animation:** I tried Gemini and ChatGPT first, but they were really bad at animations.
  I ended up using Meshi.AI: not perfect, but much easier to work with.
