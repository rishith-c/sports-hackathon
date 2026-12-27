import { defineConfig } from 'vite';

// Relative base so the built folder runs from any static server on the demo Mac.
export default defineConfig({ base: './', build: { chunkSizeWarningLimit: 1500 } });
