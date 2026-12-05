import { defineConfig } from 'vite';

// `npm run dev` opens the game in Chrome. Vite opens the browser named in BROWSER;
// set BROWSER yourself to use another one (e.g. BROWSER=firefox), or BROWSER=none to open nothing.
process.env.BROWSER ??= 'chrome';

export default defineConfig({
  // Relative asset paths, so the build works from any folder (itch.io, a subpath, a CDN...).
  base: './',
  server: {
    // Open a browser tab when the dev server starts.
    open: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
