#!/usr/bin/env node
/**
 * The `gosfuig` executable. Deliberately the only file that touches `process`:
 * everything it needs lives in `cli.ts`, which is side-effect free and tested
 * in-process.
 */
import { runCli } from './cli.js';

runCli(process.argv.slice(2))
  .then((code) => {
    // Not process.exit: Node now and then crashes in it on macOS, and 139 replaces the real code.
    process.exitCode = code;
  })
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
