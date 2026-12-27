import { defineConfig } from 'vite';
import { somatic } from './server/api';

// Relative base so the built folder runs from any static server on the demo Mac.
export default defineConfig({ base: './', plugins: [somatic()], build: { chunkSizeWarningLimit: 1500 } });
