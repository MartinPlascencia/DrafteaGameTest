import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths, so the build works from any folder (itch.io, a subpath, a CDN...).
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
