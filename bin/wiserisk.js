#!/usr/bin/env node
import { run } from '../src/cli.js';

try {
  process.exitCode = run(process.argv.slice(2));
} catch (err) {
  console.error('wiserisk: ' + (err && err.message ? err.message : String(err)));
  process.exitCode = 1;
}
