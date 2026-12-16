import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PY_SCRIPT = fileURLToPath(new URL('./pycomplex.py', import.meta.url));

const PY_EXT = new Set(['.py', '.pyi']);
const TS_EXT = new Set(['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts']);

export function pythonAst(root, files) {
  const targets = files.filter((f) => PY_EXT.has(path.extname(f)));
  if (!targets.length) return { ok: false, reason: 'no Python files' };
  let stdout;
  try {
    stdout = execFileSync('python3', [PY_SCRIPT], {
      input: JSON.stringify({ root, files: targets }),
      encoding: 'utf8',
      maxBuffer: 512 * 1024 * 1024,
      timeout: 120000,
    });
  } catch (err) {
    if (err.code === 'ENOENT') return { ok: false, reason: 'python3 not on PATH' };
    return { ok: false, reason: `python ast failed: ${String(err.message || err).slice(0, 120)}` };
  }
  try {
    const data = JSON.parse(stdout);
    return { ok: true, files: data.files || {}, skipped: data.skipped || [] };
  } catch {
    return { ok: false, reason: 'python ast returned unreadable output' };
  }
}

function firstLine(text) {
  return String(text || '').split('\n')[0].slice(0, 160);
}

// What a loaded TypeScript module actually offers, in words, so a failure can say what
// went wrong instead of guessing. TypeScript 7's package root exports the version string
// and nothing else: the compiler API moved to typescript/unstable/*.
export function describeTypeScriptModule(mod) {
  if (!mod || typeof mod !== 'object') return 'nothing usable';
  const keys = Object.keys(mod);
  if (!keys.length) return 'nothing usable';
  if (keys.every((k) => /^version/i.test(k))) {
    return `only the version string${mod.version ? ` (${mod.version})` : ''}, no compiler API`;
  }
  return `only ${keys.slice(0, 6).join(', ')}`;
}

// The classic API (TypeScript 5 and 6) is the only one that can parse a file on its own.
export function classifyTypeScript(mod) {
  if (!mod || typeof mod !== 'object') return null;
  if (typeof mod.createSourceFile !== 'function') return null;
  if (!mod.SyntaxKind || typeof mod.forEachChild !== 'function') return null;
  return 'classic';
}

export function loadTypeScript(root) {
  const dir = path.join(root, 'node_modules', 'typescript');
  if (!fs.existsSync(dir)) {
    return { ok: false, reason: 'typescript is not installed in this project (no node_modules/typescript to read)' };
  }
  let version = 'unknown';
  try {
    version = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version || 'unknown';
  } catch {
    /* keep 'unknown' */
  }
  const require = createRequire(path.join(root, 'package.json'));
  const attempts = [];

  // 1. The classic compiler API at the package root: TypeScript 5.x and 6.x.
  try {
    const classic = require('typescript');
    if (classifyTypeScript(classic) === 'classic') {
      return { ok: true, mode: 'classic', version, api: 'typescript', ts: classic };
    }
    attempts.push(`the package root exports ${describeTypeScriptModule(classic)}`);
  } catch (err) {
    attempts.push(`loading the package root failed (${firstLine(err && err.message)})`);
  }

  // 2. TypeScript 7 moved the compiler API to typescript/unstable/*: syntax kinds and
  //    predicates come from unstable/ast, and files are parsed through the program a
  //    sync API snapshot hands back.
  try {
    const ast = require('typescript/unstable/ast');
    const sync = require('typescript/unstable/sync');
    if (ast && ast.SyntaxKind && ast.ScriptKind && sync && typeof sync.API === 'function') {
      return { ok: true, mode: 'ts7', version, api: 'typescript/unstable/ast', ts: ast, sync };
    }
    attempts.push('typescript/unstable/ast loaded but has no SyntaxKind, ScriptKind and parser to use');
  } catch (err) {
    attempts.push(`typescript/unstable/ast is not available (${firstLine(err && err.message)})`);
  }

  return {
    ok: false,
    reason: `typescript ${version} is installed but exposes no compiler API wiserisk can read: ${attempts.join('; ')}`
  };
}

function rulesFor(SK) {
  return {
    functions: new Set([
      SK.FunctionDeclaration,
      SK.MethodDeclaration,
      SK.FunctionExpression,
      SK.ArrowFunction,
      SK.Constructor,
      SK.GetAccessor,
      SK.SetAccessor
    ]),
    branches: new Set([
      SK.IfStatement,
      SK.ConditionalExpression,
      SK.ForStatement,
      SK.ForInStatement,
      SK.ForOfStatement,
      SK.WhileStatement,
      SK.DoStatement,
      SK.CatchClause,
      SK.CaseClause
    ]),
    binary: SK.BinaryExpression,
    shortCircuit: new Set([SK.AmpersandAmpersandToken, SK.BarBarToken, SK.QuestionQuestionToken]),
    namedDeclarations: new Set([SK.VariableDeclaration, SK.PropertyAssignment, SK.PropertyDeclaration])
  };
}

// The same walk for both APIs. ctx.forEachChild takes a node and a visitor, so the
// classic function form and TypeScript 7's node method form both fit behind it.
function analyzeSourceFile(ctx, sf) {
  const { SK, rules, forEachChild } = ctx;

  function decisions(node) {
    let count = 0;
    const visit = (child) => {
      const kind = child.kind;
      if (rules.functions.has(kind)) return;
      if (rules.branches.has(kind)) {
        count += 1;
      } else if (kind === rules.binary) {
        const op = child.operatorToken && child.operatorToken.kind;
        if (rules.shortCircuit.has(op)) count += 1;
      }
      forEachChild(child, visit);
    };
    forEachChild(node, visit);
    return count;
  }

  const funcs = [];
  // No parent pointers: they triple parse time on a large repo. A function that has
  // no name of its own takes the name of the variable or property it is assigned to.
  const visit = (node, inherited) => {
    let next = inherited;
    if (rules.namedDeclarations.has(node.kind)) {
      if (node.name && node.initializer) next = node.name.getText(sf);
    }
    if (rules.functions.has(node.kind)) {
      const name = node.name && node.name.getText ? node.name.getText(sf) : inherited || '<anonymous>';
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      funcs.push({ name, line, complexity: decisions(node) + 1 });
      forEachChild(node, (child) => visit(child, undefined));
      return;
    }
    forEachChild(node, (child) => visit(child, next));
  };
  visit(sf, undefined);
  funcs.sort((a, b) => b.complexity - a.complexity || a.line - b.line);
  const total = funcs.length ? funcs.reduce((sum, f) => sum + f.complexity, 0) : 1;
  return {
    total,
    decisions: funcs.length ? funcs.reduce((sum, f) => sum + f.complexity - 1, 0) : 0,
    max: funcs.length ? funcs[0].complexity : 1,
    count: funcs.length,
    top: funcs.slice(0, 5)
  };
}

function parseWithClassic(root, targets, loaded) {
  const ts = loaded.ts;
  const ctx = { SK: ts.SyntaxKind, rules: rulesFor(ts.SyntaxKind), forEachChild: (node, cb) => ts.forEachChild(node, cb) };
  const out = {};
  const skipped = [];
  for (const rel of targets) {
    let text;
    try {
      text = fs.readFileSync(path.join(root, rel), 'utf8');
    } catch {
      skipped.push(rel);
      continue;
    }
    const sf = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, false, scriptKind(ts, path.extname(rel)));
    if (sf.parseDiagnostics && sf.parseDiagnostics.length && !sf.statements.length) {
      skipped.push(rel);
      continue;
    }
    out[rel] = analyzeSourceFile(ctx, sf);
  }
  return { out, skipped };
}

function parseWithTs7(root, targets, loaded) {
  const ast = loaded.ts;
  const ctx = { SK: ast.SyntaxKind, rules: rulesFor(ast.SyntaxKind), forEachChild: (node, cb) => node.forEachChild(cb) };
  const out = {};
  const skipped = [];
  const api = new loaded.sync.API();

  const sourceFileFor = (snapshot, absPath) => {
    let project = null;
    try {
      project = snapshot.getDefaultProjectForFile(absPath);
    } catch {
      project = null;
    }
    const program = project && project.program;
    if (!program || typeof program.getSourceFile !== 'function') return null;
    return program.getSourceFile(absPath) || null;
  };

  const pass = (rels) => {
    const missing = [];
    let snapshot = null;
    try {
      snapshot = api.updateSnapshot({ openFiles: rels.map((rel) => path.join(root, rel)) });
      for (const rel of rels) {
        const sf = sourceFileFor(snapshot, path.join(root, rel));
        if (!sf) {
          missing.push(rel);
          continue;
        }
        out[rel] = analyzeSourceFile(ctx, sf);
      }
    } finally {
      if (snapshot && typeof snapshot.dispose === 'function') {
        try {
          snapshot.dispose();
        } catch {
          /* the snapshot is going away either way */
        }
      }
    }
    return missing;
  };

  // Files a tsconfig claims get parsed by the project's own program. Anything the
  // configs leave out (loose scripts, files in no project) gets a second pass so it
  // is still read from a tree instead of falling back to a keyword count.
  const missing = pass(targets);
  const stillMissing = missing.length ? pass(missing) : [];
  for (const rel of stillMissing) skipped.push(rel);
  try {
    api.close();
  } catch {
    /* closing is best effort */
  }
  return { out, skipped };
}

function scriptKind(ts, ext) {
  if (ext === '.tsx') return ts.ScriptKind.TSX;
  if (ext === '.jsx') return ts.ScriptKind.JSX;
  if (ext === '.ts' || ext === '.mts' || ext === '.cts') return ts.ScriptKind.TS;
  return ts.ScriptKind.JS;
}

export function tsAst(root, files) {
  const targets = files.filter((f) => TS_EXT.has(path.extname(f)));
  if (!targets.length) return { ok: false, reason: 'no JavaScript or TypeScript files' };
  const loaded = loadTypeScript(root);
  if (!loaded.ok) return loaded;

  let parsed;
  try {
    parsed = loaded.mode === 'ts7' ? parseWithTs7(root, targets, loaded) : parseWithClassic(root, targets, loaded);
  } catch (err) {
    return {
      ok: false,
      reason: `typescript ${loaded.version} (${loaded.api}) could not parse the project: ${firstLine(err && err.message)}`
    };
  }
  return { ok: true, files: parsed.out, skipped: parsed.skipped, mode: loaded.mode, api: loaded.api, version: loaded.version };
}

// Replace the token-count estimate with real per-function numbers wherever a parser
// could read the file, and label every file with the method that produced its number.
export function applyAstComplexity(root, files) {
  const rel = files.map((f) => f.path);
  const py = pythonAst(root, rel);
  const ts = tsAst(root, rel);
  let ast = 0;
  let heuristic = 0;
  for (const file of files) {
    let rec = null;
    let method = null;
    if (file.lang === 'Python' && py.ok && py.files[file.path]) {
      rec = py.files[file.path];
      method = 'python-ast';
    } else if ((file.lang === 'JavaScript' || file.lang === 'TypeScript') && ts.ok && ts.files[file.path]) {
      rec = ts.files[file.path];
      method = 'typescript-ast';
    }
    if (rec) {
      file.complexity = (rec.decisions || 0) + 1;
      file.decisions = rec.decisions || 0;
      file.functionCount = rec.count;
      file.maxFunctionComplexity = rec.max;
      file.topFunctions = rec.top;
      file.complexityMethod = method;
      ast += 1;
    } else {
      file.complexityMethod = 'heuristic';
      heuristic += 1;
    }
  }
  return {
    coverage: { ast, heuristic },
    methods: {
      python: { ok: py.ok, reason: py.reason || null, skipped: (py.skipped || []).length },
      typescript: {
        ok: ts.ok,
        reason: ts.reason || null,
        skipped: (ts.skipped || []).length,
        api: ts.api || null,
        version: ts.version || null
      }
    }
  };
}
