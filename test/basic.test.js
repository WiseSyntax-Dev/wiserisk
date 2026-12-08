import test from 'node:test';
import assert from 'node:assert/strict';
import { findCycles } from '../src/graph.js';
import { buildHotspots } from '../src/score.js';
import { scan } from '../src/scan.js';

test('findCycles finds a two-node cycle', () => {
  const cycles = findCycles(['a', 'b', 'c'], [['a', 'b'], ['b', 'a'], ['c', 'a']]);
  assert.equal(cycles.length, 1);
  assert.deepEqual(cycles[0], ['a', 'b']);
});

test('findCycles finds no cycle in a dag', () => {
  assert.deepEqual(findCycles(['a', 'b', 'c'], [['a', 'b'], ['b', 'c'], ['a', 'c']]), []);
});

test('findCycles finds a self-contained three node cycle', () => {
  const cycles = findCycles(['x', 'y', 'z'], [['x', 'y'], ['y', 'z'], ['z', 'x']]);
  assert.equal(cycles.length, 1);
  assert.deepEqual(cycles[0], ['x', 'y', 'z']);
});

test('hotspot score ranks churn x complexity above a quiet simple file', () => {
  const files = [
    { path: 'hot.js', lang: 'JavaScript', lines: 200, decisions: 40, complexity: 41, minified: false },
    { path: 'cold.js', lang: 'JavaScript', lines: 40, decisions: 2, complexity: 3, minified: false }
  ];
  const churnData = {
    files: new Map([
      ['hot.js', { commits: 90, authors: new Set(['a', 'b']), recent: 20, first: 1, last: 2 }],
      ['cold.js', { commits: 2, authors: new Set(['a']), recent: 0, first: 1, last: 1 }]
    ])
  };
  const { rows } = buildHotspots(files, churnData);
  assert.equal(rows[0].path, 'hot.js');
  assert.ok(rows[0].score > rows[1].score);
});

test('scan counts decisions and skips non-code', () => {
  const res = scan(new URL('.', import.meta.url).pathname, ['../src/graph.js', '../README.md']);
  assert.equal(res.totals.codeFiles, 1);
  assert.ok(res.files[0].decisions > 0);
});
