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

function loadTypeScript(root) {
  const local = path.join(root, 'node_modules', 'typescript');
  if (!fs.existsSync(local)) {
    return { ok: false, reason: 'typescript is not installed in this project' };
  }
  try {
    const require = createRequire(path.join(root, 'package.json'));
    return { ok: true, ts: require(local) };
  } catch (err) {
    return { ok: false, reason: `typescript could not be loaded: ${String(err.message || err).slice(0, 100)}` };
  }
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
  const ts = loaded.ts;

  const FUNC_KINDS = new Set([
    ts.SyntaxKind.FunctionDeclaration,
    ts.SyntaxKind.MethodDeclaration,
    ts.SyntaxKind.FunctionExpression,
    ts.SyntaxKind.ArrowFunction,
    ts.SyntaxKind.Constructor,
    ts.SyntaxKind.GetAccessor,
    ts.SyntaxKind.SetAccessor,
  ]);
  const BRANCH_KINDS = new Set([
    ts.SyntaxKind.IfStatement,
    ts.SyntaxKind.ConditionalExpression,
    ts.SyntaxKind.ForStatement,
    ts.SyntaxKind.ForInStatement,
    ts.SyntaxKind.ForOfStatement,
    ts.SyntaxKind.WhileStatement,
    ts.SyntaxKind.DoStatement,
    ts.SyntaxKind.CatchClause,
    ts.SyntaxKind.CaseClause,
  ]);

  function decisions(node) {
    let count = 0;
    const visit = (child) => {
      const kind = child.kind;
      if (FUNC_KINDS.has(kind)) return;
      if (BRANCH_KINDS.has(kind)) {
        count += 1;
      } else if (kind === ts.SyntaxKind.BinaryExpression) {
        const op = child.operatorToken && child.operatorToken.kind;
        if (op === ts.SyntaxKind.AmpersandAmpersandToken || op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken) {
          count += 1;
        }
      }
      ts.forEachChild(child, visit);
    };
    ts.forEachChild(node, visit);
    return count;
  }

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
    const funcs = [];
    // No parent pointers: they triple parse time on a large repo. A function that has
    // no name of its own takes the name of the variable or property it is assigned to.
    const visit = (node, inherited) => {
      let next = inherited;
      if (ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node) || ts.isPropertyDeclaration(node)) {
        if (node.name && node.initializer) next = node.name.getText(sf);
      }
      if (FUNC_KINDS.has(node.kind)) {
        const name = node.name && node.name.getText ? node.name.getText(sf) : inherited || '<anonymous>';
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        funcs.push({ name, line, complexity: decisions(node) + 1 });
        ts.forEachChild(node, (child) => visit(child, undefined));
        return;
      }
      ts.forEachChild(node, (child) => visit(child, next));
    };
    visit(sf, undefined);
    funcs.sort((a, b) => b.complexity - a.complexity || a.line - b.line);
    const total = funcs.length ? funcs.reduce((sum, f) => sum + f.complexity, 0) : 1;
    out[rel] = {
      total,
      decisions: funcs.length ? funcs.reduce((sum, f) => sum + f.complexity - 1, 0) : 0,
      max: funcs.length ? funcs[0].complexity : 1,
      count: funcs.length,
      top: funcs.slice(0, 5),
    };
  }
  return { ok: true, files: out, skipped };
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
      typescript: { ok: ts.ok, reason: ts.reason || null, skipped: (ts.skipped || []).length },
    },
  };
}
