# Known gaps

What's missing or rough, and what I'd do about it. Ordered roughly by how much it matters.

## Scope and time

About **12 hours** of work, inside the brief's time box. I spent them in this order, because that's
the brief's order of priorities: the server boundary and recovery first (connection layer, round
controller, tests against the mock server's faults), then the feel of the flip and the win on a
phone, then load time, then these documents. I stopped there; what follows is what that left out.

**No public URL.** I planned to put the game on my own server and run the mock server on a free
hosting service with a secure WebSocket (`wss://`), so the game could be played from any phone. Setting
that up properly (hosting, TLS, the server listening beyond localhost) would have taken a good part of
the remaining time, so I dropped it and recorded the game on a real phone instead, which the brief
also accepts.

## Contract and security

- **No real authentication.** The `userId` comes from the URL (or `network.json`). Anyone can type another player's id. This is the server contract's gap; the client would pass a platform token on connect. See DECISIONS #6.
- **`ws://` only, localhost only.** The mock server listens on `127.0.0.1` (hardcoded in its `server.ts`), so a phone on the same Wi-Fi can't reach it without a small local change (passing `host: '0.0.0.0'` in its `main.ts`) or Chrome's USB port forwarding. Production would be `wss://`.

- **The optional `streak` field isn't supported.** The contract's `Round` can carry
  `streak: { offered, multiplier }`, but the mock server never sends it, so there was nothing to
  test against. The types would need the field, and the win screen an offer button that asks the
  server; the client would still never decide a streak itself.
- **Sessions live only in the mock server's memory.** Restarting the server forgets every session,
  so the next reconnect gets a new one at the starting balance. The client handles it (it trusts
  `welcome` and shows "Your previous session expired"), but on a real backend that would be a bug.

## Game behaviour

- **No quote prefetch.** After each round the client asks for a new quote. With the mock server's injected 2 s delay, the multiplier and EST. WIN can lag behind a bet change for up to ~2 s (FLIP waits for the quote, so the bet is never placed on a stale price, but it can feel slow).
- **Background-load edge cases.** If the player flips before the background bundle finishes:
  - the win coins / reward rays can be missing on a very fast first win.
  The flip animation itself is covered (FLIP waits, with a "Loading…" banner and retries).
- **Asset retry is untested in the browser.** A failed flip-animation load is retried at 1 s and 2 s, then a toast. Pixi's loader drops a failed request from its cache (checked in its source), so a retry really downloads again, but I never forced the failure with DevTools request blocking to watch the whole path.
- **One tab wins.** A second tab takes over the session and the first shows "Playing elsewhere". That's deliberate, but there's no cross-tab hint before it happens.

## Testing

- **The round-controller scenario and soak tests aren't in the repo.** They ran as scripts against the mock server during development (DECISIONS #14). Only the connection tests (`npm run test:ws`) are committed. Next step: move them into `src/tests/` next to the connection tests.
- **No automated visual tests**; layouts checked by eye in portrait and landscape.
- **Only Chrome tested:** desktop, its phone emulation, and one real phone (Samsung Galaxy S24 Ultra, Chrome for Android). Not tested on Safari for iOS or on old or low-end Android phones, where audio unlocking, WebGL limits and slow CPUs are the usual surprises.
- **No long-session memory check** (hundreds of flips with the Performance/Memory panel).

## Code

- Template leftovers not used by this game (e.g. `SideSelector.listExtent` and a few helpers in `utils/`). Harmless, but they make the codebase look bigger than it is.
- `RoundController` is the biggest class; with a second game I'd split the quote handling out of it.
