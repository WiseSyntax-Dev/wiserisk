import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildBrief } from '../src/brief.js';

function project(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wiserisk-brief-'));
  for (const [rel, body] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, body);
  }
  return dir;
}

const brief = (dir) => buildBrief(dir, Object.keys(walk(dir)), { files: [] });

function walk(dir, base = '') {
  const out = {};
  for (const entry of fs.readdirSync(path.join(dir, base), { withFileTypes: true })) {
    const rel = base ? `${base}/${entry.name}` : entry.name;
    if (entry.isDirectory()) Object.assign(out, walk(dir, rel));
    else out[rel] = true;
  }
  return out;
}

const entryFiles = (data) => data.entryPoints.filter((e) => e.file !== '-').map((e) => e.file);

test('a Vite page names its entry through the script tag', () => {
  const dir = project({
    'package.json': JSON.stringify({ name: 'vite-app', private: true }),
    'index.html': '<!doctype html><html><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>',
    'src/main.tsx': 'import { App } from "./App";\n',
    'src/App.tsx': 'export const App = () => null;\n',
    'vite.config.ts': 'import { defineConfig } from "vite";\nexport default defineConfig({ plugins: [] });\n'
  });
  const data = brief(dir);
  const files = entryFiles(data);
  assert.ok(files.includes('src/main.tsx'), JSON.stringify(data.entryPoints));
  assert.ok(!files.includes('src/App.tsx'), 'App.tsx is a component, not the entry');
  const main = data.entryPoints.find((e) => e.file === 'src/main.tsx');
  assert.equal(main.why, 'script in index.html');
  assert.ok(data.entryPoints.some((e) => e.file === '-' && /vite config: vite\.config\.ts/.test(e.why)));
});

test('a page one level down resolves its script relative to itself', () => {
  const dir = project({
    'package.json': JSON.stringify({ name: 'nested' }),
    'src/index.html': '<script type="module" src="./main.js"></script>',
    'src/main.js': 'console.log(1);\n'
  });
  const files = entryFiles(brief(dir));
  assert.deepEqual(files, ['src/main.js']);
});

test('a vite root and rollup inputs are read from the config', () => {
  const dir = project({
    'package.json': JSON.stringify({ name: 'multi' }),
    'vite.config.ts': [
      'import { defineConfig } from "vite";',
      'export default defineConfig({',
      "  root: 'app',",
      '  build: { rollupOptions: { input: { main: "./app/index.html", worker: "src/worker.ts" } } }',
      '});',
      ''
    ].join('\n'),
    'app/index.html': '<script type="module" src="./main.ts"></script>',
    'app/main.ts': 'export const a = 1;\n',
    'app/src/worker.ts': 'export const w = 1;\n'
  });
  const data = brief(dir);
  const files = entryFiles(data);
  assert.ok(files.includes('app/main.ts'), JSON.stringify(data.entryPoints));
  assert.ok(files.includes('app/src/worker.ts'), JSON.stringify(data.entryPoints));
  assert.ok(data.entryPoints.some((e) => e.file === '-' && /root: app/.test(e.why)));
});

test('package.json main is still an entry, and the conventional name is a fallback', () => {
  const declared = project({
    'package.json': JSON.stringify({ name: 'lib', main: './lib/index.js' }),
    'lib/index.js': 'module.exports = 1;\n'
  });
  assert.ok(entryFiles(brief(declared)).includes('lib/index.js'));

  const conventional = project({
    'package.json': JSON.stringify({ name: 'plain' }),
    'src/main.ts': 'export const a = 1;\n'
  });
  const data = brief(conventional);
  assert.deepEqual(entryFiles(data), ['src/main.ts']);
  assert.equal(data.entryPoints[0].why, 'conventional entry file name');
});

test('an entry is listed once, and a missing file is never invented', () => {
  const dir = project({
    'package.json': JSON.stringify({ name: 'dupes', main: 'src/main.tsx' }),
    'index.html': '<script type="module" src="/src/main.tsx"></script>',
    'src/main.tsx': 'export const a = 1;\n'
  });
  const files = entryFiles(brief(dir));
  assert.equal(files.filter((f) => f === 'src/main.tsx').length, 1);

  const empty = project({ 'package.json': JSON.stringify({ name: 'nothing', main: 'dist/gone.js' }) });
  const data = brief(empty);
  assert.equal(data.entryPoints.find((e) => e.file === 'dist/gone.js').why, 'package.json main (declared, not a source file in this repo)');
});
