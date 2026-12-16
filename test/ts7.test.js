import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { loadTypeScript, tsAst, applyAstComplexity, describeTypeScriptModule } from '../src/complexity.js';

function tmpdir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'wiserisk-ts7-'));
}

function write(dir, rel, body) {
  const abs = path.join(dir, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, body);
}

// The repo's own TypeScript (a devDependency) stands in for the parser inside the
// TypeScript 7 shim below, so the numbers asserted here come from a real syntax tree.
function realTypeScript() {
  try {
    return createRequire(import.meta.url).resolve('typescript');
  } catch {
    return null;
  }
}

const TS_FIXTURE = `// if this comment counted, the test would fail
export function simple(a: number) { return a; }

export function branching(a: number, b: number) {
  const note = 'if while for';
  if (a) return 1;
  if (b && a) return 2;
  return 3;
}

export const arrow = (x: number) => (x > 0 ? x : -x);

export function outer(items: number[]) {
  const inner = (v: number) => { if (v) { return v; } return 0; };
  return items.map(inner);
}
`;

const TS7_SHIM = `const ts = require(__REAL__);
const fs = require('node:fs');

// TypeScript 7 exposes no createSourceFile: files are parsed by the program a sync API
// snapshot returns, and every node carries its own forEachChild. This shim keeps that
// shape and parses with the real compiler underneath.
function wrap(node, sf) {
  return new Proxy(node, {
    get(target, key) {
      if (key === 'forEachChild') return (cb) => ts.forEachChild(target, (child) => cb(wrap(child, sf)));
      const value = target[key];
      return typeof value === 'function' ? value.bind(target) : value;
    }
  });
}

class API {
  updateSnapshot({ openFiles }) {
    const files = new Map();
    const claimed = openFiles.length === 1 ? openFiles : openFiles.filter((f) => !f.endsWith('loose.ts'));
    for (const file of claimed) {
      let text;
      try {
        text = fs.readFileSync(file, 'utf8');
      } catch {
        continue;
      }
      const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
      files.set(file, wrap(sf, sf));
    }
    return {
      getDefaultProjectForFile(file) {
        if (!files.has(file)) return undefined;
        return { program: { getSourceFile: (target) => files.get(target) || null } };
      },
      dispose() {}
    };
  }
  close() {}
}

module.exports = { API };
`;

function ts7Project(extraFiles = {}) {
  const real = realTypeScript();
  const dir = tmpdir();
  write(dir, 'package.json', JSON.stringify({ name: 'fixture', version: '1.0.0' }));
  write(
    dir,
    'node_modules/typescript/package.json',
    JSON.stringify({
      name: 'typescript',
      version: '7.0.2',
      exports: {
        '.': './lib/version.cjs',
        './unstable/ast': './unstable/ast.cjs',
        './unstable/sync': './unstable/sync.cjs'
      }
    })
  );
  write(dir, 'node_modules/typescript/lib/version.cjs', "module.exports = { version: '7.0.2', versionMajorMinor: '7.0' };\n");
  write(
    dir,
    'node_modules/typescript/unstable/ast.cjs',
    `const ts = require(${JSON.stringify(real)});\nmodule.exports = { SyntaxKind: ts.SyntaxKind, ScriptKind: ts.ScriptKind };\n`
  );
  write(dir, 'node_modules/typescript/unstable/sync.cjs', TS7_SHIM.replace('__REAL__', JSON.stringify(real)));
  write(dir, 'src/sample.ts', TS_FIXTURE);
  for (const [rel, body] of Object.entries(extraFiles)) write(dir, rel, body);
  return dir;
}

test('TypeScript 7 is read through typescript/unstable/ast instead of falling back to a keyword count', (t) => {
  if (!realTypeScript()) {
    t.skip('typescript is not installed for this checkout');
    return;
  }
  const dir = ts7Project();
  const loaded = loadTypeScript(dir);
  assert.equal(loaded.ok, true, loaded.reason);
  assert.equal(loaded.mode, 'ts7');
  assert.equal(loaded.api, 'typescript/unstable/ast');
  assert.equal(loaded.version, '7.0.2');

  const res = tsAst(dir, ['src/sample.ts']);
  assert.equal(res.ok, true, res.reason);
  const rec = res.files['src/sample.ts'];
  const byName = Object.fromEntries(rec.top.map((f) => [f.name, f.complexity]));
  assert.equal(byName.simple, 1);
  assert.equal(byName.branching, 4);
  assert.equal(byName.arrow, 2);
  assert.equal(byName.outer, 1);
  assert.equal(byName.inner, 2);
});

test('a file the project does not claim is parsed on a second pass, not left to the keyword count', (t) => {
  if (!realTypeScript()) {
    t.skip('typescript is not installed for this checkout');
    return;
  }
  const dir = ts7Project({ 'src/loose.ts': 'export function f(a: number) { if (a) { return 1; } return 0; }\n' });
  const res = tsAst(dir, ['src/sample.ts', 'src/loose.ts']);
  assert.equal(res.ok, true, res.reason);
  assert.deepEqual(res.skipped, []);
  assert.equal(res.files['src/loose.ts'].decisions, 1);
  assert.equal(res.files['src/loose.ts'].top[0].complexity, 2);
});

test('files the compiler cannot parse are reported as skipped, not counted silently', (t) => {
  if (!realTypeScript()) {
    t.skip('typescript is not installed for this checkout');
    return;
  }
  const dir = ts7Project();
  const files = [
    { path: 'src/sample.ts', lang: 'TypeScript', complexity: 7, decisions: 6 },
    { path: 'src/gone.ts', lang: 'TypeScript', complexity: 5, decisions: 4 }
  ];
  const res = applyAstComplexity(dir, files);
  assert.equal(res.coverage.ast, 1);
  assert.equal(res.coverage.heuristic, 1);
  assert.equal(res.methods.typescript.ok, true);
  assert.equal(res.methods.typescript.skipped, 1);
  assert.equal(res.methods.typescript.api, 'typescript/unstable/ast');
  assert.equal(files[0].complexityMethod, 'typescript-ast');
  assert.equal(files[1].complexityMethod, 'heuristic');
  assert.equal(files[1].complexity, 5);
});

test('an installed TypeScript with no compiler API reports what it actually exports', () => {
  const dir = tmpdir();
  write(dir, 'package.json', JSON.stringify({ name: 'fixture' }));
  write(
    dir,
    'node_modules/typescript/package.json',
    JSON.stringify({ name: 'typescript', version: '7.0.2', exports: { '.': './lib/version.cjs' } })
  );
  write(dir, 'node_modules/typescript/lib/version.cjs', "module.exports = { version: '7.0.2', versionMajorMinor: '7.0' };\n");
  const loaded = loadTypeScript(dir);
  assert.equal(loaded.ok, false);
  assert.match(loaded.reason, /typescript 7\.0\.2 is installed/);
  assert.match(loaded.reason, /only the version string \(7\.0\.2\)/);
  assert.match(loaded.reason, /typescript\/unstable\/ast is not available/);
  assert.doesNotMatch(loaded.reason, /is not installed/);
});

test('a project without TypeScript says so plainly', () => {
  const dir = tmpdir();
  write(dir, 'package.json', JSON.stringify({ name: 'fixture' }));
  write(dir, 'src/a.ts', 'export const a = 1;\n');
  const loaded = loadTypeScript(dir);
  assert.equal(loaded.ok, false);
  assert.match(loaded.reason, /typescript is not installed in this project/);
});

test('a version-only module is described as such', () => {
  assert.equal(describeTypeScriptModule({ version: '7.0.2', versionMajorMinor: '7.0' }), 'only the version string (7.0.2), no compiler API');
  assert.equal(describeTypeScriptModule(null), 'nothing usable');
});
