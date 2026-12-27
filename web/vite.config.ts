import { defineConfig } from 'vite';
import { somatic } from './server/api';

// Relative base so the built folder runs from any static server on the demo Mac.
// The made-up player lives in mobile/, one folder up.
export default defineConfig({ base: './', plugins: [somatic()], server: { fs: { allow: ['..'] } }, build: { chunkSizeWarningLimit: 1500, rollupOptions: { input: ['index.html', 'follow.html'] } } });
