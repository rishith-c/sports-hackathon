import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import { planPlugin } from './server/plan';

export default defineConfig(({ mode }) => {
  const dir = import.meta.dirname;
  const input = [join(dir, 'index.html')];
  const arena = join(dir, 'arena.html');
  if (existsSync(arena)) input.push(arena);
  const key = process.env.VITEST ? undefined : loadEnv(mode, dir, '').ANTHROPIC_API_KEY;
  return {
    // Relative base so the built folder runs from any static server on the demo Mac.
    base: './',
    envDir: process.env.VITEST ? false : dir,
    plugins: [planPlugin(key)],
    build: { chunkSizeWarningLimit: 1500, rolldownOptions: { input } },
  };
});
