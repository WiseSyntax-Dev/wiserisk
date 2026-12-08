import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildGraph, loadAliases, resolveAlias } from '../src/graph.js';

function project(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wiserisk-graph-'));
  for (const [rel, body] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, body);
  }
  return dir;
}

const hasEdge = (edges, from, to) => edges.some(([a, b]) => a === from && b === to);

test('tsconfig paths alias resolves to the file it points at', () => {
  const root = project({
    'tsconfig.json': JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '@/*': ['src/*'] } } }),
    'src/a.ts': "import { b } from '@/b';\nexport const a = b;\n",
    'src/b.ts': 'export const b = 1;\n'
  });
  const files = ['src/a.ts', 'src/b.ts'];
  const edges = buildGraph(root, files);
  assert.ok(hasEdge(edges, 'src/a.ts', 'src/b.ts'), JSON.stringify(edges));
});

test('a bare baseUrl resolves non-relative imports from that directory', () => {
  const root = project({
    'jsconfig.json': JSON.stringify({ compilerOptions: { baseUrl: 'src' } }),
    'src/c.js': "const d = require('d');\nmodule.exports = d;\n",
    'src/d.js': 'module.exports = 1;\n'
  });
  const edges = buildGraph(root, ['src/c.js', 'src/d.js']);
  assert.ok(hasEdge(edges, 'src/c.js', 'src/d.js'), JSON.stringify(edges));
});

test('paths are inherited through a relative extends chain', () => {
  const root = project({
    'tsconfig.base.json': JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '~/*': ['lib/*'] } } }),
    'tsconfig.json': JSON.stringify({ extends: './tsconfig.base.json' }),
    'app/main.ts': "import { x } from '~/x';\nexport const y = x;\n",
    'lib/x.ts': 'export const x = 1;\n'
  });
  const aliases = loadAliases(root);
  assert.equal(aliases.paths.length, 1);
  assert.equal(resolveAlias('~/x', aliases, new Set(['lib/x.ts'])), 'lib/x.ts');
  const edges = buildGraph(root, ['app/main.ts', 'lib/x.ts']);
  assert.ok(hasEdge(edges, 'app/main.ts', 'lib/x.ts'), JSON.stringify(edges));
});

test('an alias that matches nothing stays unresolved instead of guessing', () => {
  const root = project({
    'tsconfig.json': JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '@/*': ['src/*'] } } }),
    'src/a.ts': "import { gone } from '@/missing';\n"
  });
  assert.deepEqual(buildGraph(root, ['src/a.ts']), []);
});

test('tsconfig with comments and trailing commas does not crash the reader', () => {
  const root = project({
    'tsconfig.json': '{\n  // comments are legal in tsconfig\n  "compilerOptions": {\n    "baseUrl": ".", /* inline */\n    "paths": { "@/*": ["src/*"] }\n  }\n}\n',
    'src/a.ts': "import { b } from '@/b';\n",
    'src/b.ts': 'export const b = 1;\n'
  });
  const edges = buildGraph(root, ['src/a.ts', 'src/b.ts']);
  assert.ok(hasEdge(edges, 'src/a.ts', 'src/b.ts'), JSON.stringify(edges));
});

test('a nested tsconfig resolves against its own directory', () => {
  const root = project({
    'apps/web/tsconfig.json': JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '@/*': ['./*'] } } }),
    'apps/web/lib/a.ts': "import { b } from '@/lib/b';\nexport const a = b;\n",
    'apps/web/lib/b.ts': 'export const b = 1;\n'
  });
  const edges = buildGraph(root, ['apps/web/lib/a.ts', 'apps/web/lib/b.ts']);
  assert.ok(hasEdge(edges, 'apps/web/lib/a.ts', 'apps/web/lib/b.ts'), JSON.stringify(edges));
});

test('the nearest config wins, and the root config still covers its own patterns', () => {
  const root = project({
    'tsconfig.json': JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '~/*': ['shared/*'] } } }),
    'packages/app/tsconfig.json': JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '@/*': ['src/*'] } } }),
    'packages/app/src/x.ts': "import { y } from '@/y';\nimport { s } from '~/s';\nexport const z = [y, s];\n",
    'packages/app/src/y.ts': 'export const y = 1;\n',
    'shared/s.ts': 'export const s = 1;\n'
  });
  const edges = buildGraph(root, ['packages/app/src/x.ts', 'packages/app/src/y.ts', 'shared/s.ts']);
  assert.ok(hasEdge(edges, 'packages/app/src/x.ts', 'packages/app/src/y.ts'), 'nearest config: ' + JSON.stringify(edges));
  assert.ok(hasEdge(edges, 'packages/app/src/x.ts', 'shared/s.ts'), 'root config: ' + JSON.stringify(edges));
});

test('a nested config without paths still inherits an ancestor extends chain', () => {
  const root = project({
    'tsconfig.base.json': JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '#/*': ['lib/*'] } } }),
    'apps/site/tsconfig.json': JSON.stringify({ extends: '../../tsconfig.base.json' }),
    'apps/site/m.ts': "import { q } from '#/q';\nexport const m = q;\n",
    'lib/q.ts': 'export const q = 1;\n'
  });
  const aliases = loadAliases(path.join(root, 'apps/site'), root);
  assert.equal(resolveAlias('#/q', aliases, new Set(['lib/q.ts'])), 'lib/q.ts');
});
