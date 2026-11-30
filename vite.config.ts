import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import os from 'node:os';
import path from 'node:path';

// The project lives in Dropbox, which locks files while syncing.
// Keep Vite's dependency cache outside the synced folder.
export default defineConfig({
  plugins: [react()],
  cacheDir: path.join(os.tmpdir(), 'kibua-zchuyot-vite'),
  // Relative paths so the built app works from any folder or sub-path (e.g. GitHub Pages).
  base: './',
  server: { port: 5180 },
});
