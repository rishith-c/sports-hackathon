import { join } from 'node:path';
import { defineConfig } from 'vite';
import { somatic } from './server/api';

// Every page of the app. Without this list only index.html is built.
const pages = ['index', 'app', 'arena', 'people', 'follow'].map((p) => join(import.meta.dirname, `${p}.html`));

// Relative base so the built folder runs from any static server on the demo Mac.
// The made-up player lives in mobile/, one folder up.
export default defineConfig({ base: './', plugins: [somatic()], server: { fs: { allow: ['..'] } }, build: { chunkSizeWarningLimit: 1500, rolldownOptions: { input: pages } } });
