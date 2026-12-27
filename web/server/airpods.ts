// Opens the small Mac app that reads the AirPods. It is always the same file from this repo: nothing that the page sends gets here.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile), BRIDGE = join(import.meta.dirname, '../../bridge'), APP = join(BRIDGE, 'AirPodsLabBridge.app');
let opening: Promise<void> | null = null;

/** Builds the app when it is not there yet, and opens it. When it already runs, nothing happens. */
export function openBridge(): Promise<void> {
  return (opening ??= (async () => {
    if (!existsSync(join(APP, 'Contents/MacOS/AirPodsLabBridge'))) await run('/bin/bash', [join(BRIDGE, 'build.sh')], { timeout: 90_000 });
    await run('/usr/bin/open', [APP], { timeout: 10_000 });
  })().finally(() => { opening = null; }));
}
