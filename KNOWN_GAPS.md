# Known gaps

What's missing or rough, and what I'd do about it. Ordered roughly by how much it matters.

## Contract and security

- **No real authentication.** The `userId` comes from the URL (or `network.json`). Anyone can type another player's id. This is the server contract's gap; the client would pass a platform token on connect. See DECISIONS #6.
- **`ws://` only, localhost only.** The mock server listens on `127.0.0.1` (hardcoded in its `server.ts`), so a phone on the same Wi-Fi can't reach it without changing that line or tunnelling. Production would be `wss://`.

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
