import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pythonAst, tsAst, applyAstComplexity } from '../src/complexity.js';

function tmpdir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'wiserisk-cplx-'));
}

const PY_FIXTURE = `# if this comment counted, the test would fail
def simple(a):
    return a

def branching(a, b):
    label = "if for while"  # keyword lookalikes in strings must not count
    if a:
        return 1
    elif b and a:
        return 2
    for i in range(3):
        if i:
            continue
    return 3

class Thing:
    def method(self, x):
        return [y for y in x if y]

    def with_nested(self, items):
        def inner(v):
            if v:
                if v > 1:
                    return v
            return 0
        return inner(items)
`;

test('python ast counts real branches and ignores keywords in comments and strings', () => {
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, 'sample.py'), PY_FIXTURE);
  const res = pythonAst(dir, ['sample.py']);
  assert.equal(res.ok, true, res.reason);
  const rec = res.files['sample.py'];
  const byName = Object.fromEntries(rec.top.map((f) => [f.name, f.complexity]));
  assert.equal(byName.simple, 1);
  // if, elif, and, for, if = 5 decisions inside branching
  assert.equal(byName.branching, 6);
  // a comprehension with a filter is two decisions
  assert.equal(byName.method, 3);
  // nested function branches stay inside the nested function
  assert.equal(byName.with_nested, 1);
  assert.equal(byName.inner, 3);
  assert.equal(rec.count, 5);
  assert.equal(rec.max, 6);
  // file complexity is branch points across functions, plus one
  assert.equal(rec.decisions, 5 + 2 + 0 + 2);
});

test('python ast reports unreadable files instead of guessing', () => {
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, 'broken.py'), 'def nope(:\n');
  const res = pythonAst(dir, ['broken.py']);
  assert.equal(res.ok, true);
  assert.deepEqual(res.skipped, ['broken.py']);
  assert.equal(res.files['broken.py'], undefined);
});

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

test('typescript ast counts branches per function and keeps nested functions separate', (t) => {
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, 'sample.ts'), TS_FIXTURE);
  // the tool reads the analysed project's own TypeScript, so give the fixture one
  const installed = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'node_modules', 'typescript');
  if (fs.existsSync(installed)) {
    fs.mkdirSync(path.join(dir, 'node_modules'), { recursive: true });
    fs.symlinkSync(installed, path.join(dir, 'node_modules', 'typescript'), 'dir');
  }
  const probe = tsAst(dir, ['sample.ts']);
  if (!probe.ok) {
    t.skip(`typescript not installed for this checkout: ${probe.reason}`);
    return;
  }
  const rec = probe.files['sample.ts'];
  const byName = Object.fromEntries(rec.top.map((f) => [f.name, f.complexity]));
  assert.equal(byName.simple, 1);
  // if, if, && = 3 decisions
  assert.equal(byName.branching, 4);
  // ternary
  assert.equal(byName.arrow, 2);
  // the nested arrow keeps its own branch
  assert.equal(byName.outer, 1);
  assert.equal(byName.inner, 2);
});

test('files without a parser are labelled heuristic, never silently mixed in', () => {
  const dir = tmpdir();
  fs.writeFileSync(path.join(dir, 'a.py'), 'def f(x):\n    return x\n');
  fs.writeFileSync(path.join(dir, 'b.js'), 'function g(x) { if (x) { return 1; } return 0; }\n');
  const files = [
    { path: 'a.py', lang: 'Python', complexity: 9, decisions: 8 },
    { path: 'b.js', lang: 'JavaScript', complexity: 7, decisions: 6 }
  ];
  const res = applyAstComplexity(dir, files);
  assert.equal(files[0].complexityMethod, 'python-ast');
  assert.equal(files[0].complexity, 1);
  assert.equal(files[0].functionCount, 1);
  assert.equal(files[1].complexityMethod, 'heuristic');
  assert.equal(files[1].complexity, 7);
  assert.equal(res.coverage.ast, 1);
  assert.equal(res.coverage.heuristic, 1);
  assert.equal(res.methods.typescript.ok, false);
});
