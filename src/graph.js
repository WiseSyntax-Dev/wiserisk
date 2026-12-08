import fs from 'node:fs';
import path from 'node:path';
import { readText, isCodeFile, langOf } from './util.js';

const JS_EXTS = new Set(['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.mts', '.cts']);
const JS_TRY = ['.js', '.ts', '.tsx', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.json'];

const RE_IMPORT = /(?:^|[\s;{(])import\s+(?:[^'"();]*?\s+from\s+)?['"]([^'"]+)['"]/g;
const RE_EXPORT_FROM = /(?:^|[\s;])export\s+(?:\*|\{[^}]*\})\s+from\s*['"]([^'"]+)['"]/g;
const RE_REQUIRE = /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g;
const RE_DYNAMIC = /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g;
const RE_PY_FROM = /^[ \t]*from[ \t]+(\.*[\w.]*)[ \t]+import[ \t]+([^\n#]+)/gm;
const RE_PY_IMPORT = /^[ \t]*import[ \t]+([\w.]+(?:[ \t]*,[ \t]*[\w.]+)*)/gm;

function resolveJs(fromRel, spec, fileSet) {
  if (!spec.startsWith('.') && !spec.startsWith('/')) return null;
  const baseDir = path.posix.dirname(fromRel);
  const joined = spec.startsWith('/') ? spec.slice(1) : path.posix.normalize(path.posix.join(baseDir, spec));
  const candidates = [joined, ...JS_TRY.map((e) => joined + e), ...JS_TRY.map((e) => joined + '/index' + e)];
  // TypeScript ESM style: `import './x.js'` resolves to ./x.ts
  const m = joined.match(/\.(js|mjs|cjs|jsx)$/);
  if (m) {
    const stem = joined.slice(0, -m[0].length);
    for (const e of ['.ts', '.tsx', '.mts', '.cts']) candidates.push(stem + e);
  }
  for (const c of candidates) {
    if (fileSet.has(c)) return c;
  }
  return null;
}

function readJsonLoose(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  text = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// tsconfig.json / jsconfig.json `compilerOptions.paths` and `baseUrl`, following a
// relative `extends` chain. Other bundler aliases (webpack, babel) are out of scope.
export function loadAliases(dir, root = dir) {
  let entry = null;
  for (const name of ['tsconfig.json', 'jsconfig.json']) {
    const candidate = path.join(dir, name);
    if (fs.existsSync(candidate)) {
      entry = candidate;
      break;
    }
  }
  if (!entry) return { baseUrl: '', paths: [] };
  const chain = [];
  const seen = new Set();
  let current = entry;
  while (current && chain.length < 5 && !seen.has(current)) {
    seen.add(current);
    const json = readJsonLoose(current);
    if (!json) break;
    chain.unshift({ json, dir: path.dirname(current) });
    if (typeof json.extends !== 'string' || !json.extends.startsWith('.')) break;
    current = path.resolve(path.dirname(current), json.extends.endsWith('.json') ? json.extends : json.extends + '.json');
  }
  // A config inherits baseUrl and paths from what it extends, but each value stays
  // anchored to the file that declared it, which is what TypeScript does.
  let baseUrlValue = null;
  let baseUrlDir = null;
  let pathsValue = null;
  let pathsDir = null;
  for (const { json, dir: fileDir } of chain) {
    const co = json.compilerOptions || {};
    if (co.baseUrl !== undefined) {
      baseUrlValue = String(co.baseUrl);
      baseUrlDir = fileDir;
    }
    if (co.paths && typeof co.paths === 'object') {
      pathsValue = co.paths;
      pathsDir = fileDir;
    }
  }
  const relOf = (d) => {
    const rel = path.relative(root, d).split(path.sep).join('/');
    return rel === '' ? '.' : rel;
  };
  const baseUrl = baseUrlValue !== null
    ? path.posix.normalize(path.posix.join(relOf(baseUrlDir), baseUrlValue)).replace(/\/$/, '')
    : '';
  const anchor = baseUrl || (pathsDir ? relOf(pathsDir) : '');
  const paths = [];
  for (const [pattern, targets] of Object.entries(pathsValue || {})) {
    for (const target of [].concat(targets)) {
      if (typeof target === 'string') paths.push({ pattern, target, baseUrl: anchor });
    }
  }
  return { baseUrl, paths };
}

function tryFile(joined, fileSet) {
  const candidates = [joined, ...JS_TRY.map((e) => joined + e), ...JS_TRY.map((e) => joined + '/index' + e)];
  for (const c of candidates) {
    if (fileSet.has(c)) return c;
  }
  return null;
}

export function resolveAlias(spec, aliases, fileSet) {
  if (Array.isArray(aliases)) {
    for (const one of aliases) {
      const hit = resolveAlias(spec, one, fileSet);
      if (hit) return hit;
    }
    return null;
  }
  for (const a of aliases.paths) {
    let rest = null;
    if (a.pattern.includes('*')) {
      const [pre, post] = a.pattern.split('*');
      if (!spec.startsWith(pre) || !spec.endsWith(post) || spec.length < pre.length + post.length) continue;
      rest = spec.slice(pre.length, spec.length - post.length);
    } else if (spec === a.pattern) {
      rest = '';
    } else {
      continue;
    }
    const joined = path.posix.normalize(path.posix.join(a.baseUrl, a.target.replace('*', rest)));
    const hit = tryFile(joined, fileSet);
    if (hit) return hit;
  }
  if (aliases.baseUrl) {
    const hit = tryFile(path.posix.normalize(path.posix.join(aliases.baseUrl, spec)), fileSet);
    if (hit) return hit;
  }
  return null;
}

function pyModuleIndex(pyFiles) {
  // Map dotted module paths (relative to repo root) to files.
  const idx = new Map();
  for (const f of pyFiles) {
    const noExt = f.replace(/\.pyi?$/, '');
    const parts = noExt.split('/');
    if (parts[parts.length - 1] === '__init__') parts.pop();
    idx.set(parts.join('.'), f);
  }
  return idx;
}

function pyBaseDir(fromRel, dots) {
  let dir = path.posix.dirname(fromRel);
  let up = dots - 1;
  while (up-- > 0) dir = path.posix.dirname(dir);
  return dir;
}

function resolvePyName(dir, name, fileSet) {
  const t = path.posix.join(dir, name.replace(/\./g, '/'));
  for (const c of [t + '.py', t + '/__init__.py']) if (fileSet.has(c)) return c;
  return null;
}

function resolvePy(fromRel, spec, isFrom, idx, fileSet) {
  const baseDir = path.posix.dirname(fromRel);
  if (spec.startsWith('.')) {
    const m = spec.match(/^(\.+)(.*)$/);
    let dir = baseDir;
    let up = m[1].length - 1;
    while (up-- > 0) dir = path.posix.dirname(dir);
    const rest = m[2].replace(/\./g, '/');
    const target = rest ? path.posix.join(dir, rest) : dir;
    for (const c of [target + '.py', target + '/__init__.py', target]) if (fileSet.has(c)) return c;
    return null;
  }
  const mod = spec.replace(/\./g, '/');
  const direct = [mod + '.py', mod + '/__init__.py'];
  for (const c of direct) if (fileSet.has(c)) return c;
  // package-relative: try every ancestor prefix
  const parts = mod.split('/');
  for (let i = 1; i < parts.length; i++) {
    const suffix = parts.slice(i).join('/');
    for (const c of [suffix + '.py', suffix + '/__init__.py']) if (fileSet.has(c)) return c;
  }
  return idx.get(spec) || null;
}

// Drop `if TYPE_CHECKING:` blocks: those imports only exist for type checkers and
// would otherwise create cycles that never happen at runtime.
function stripTypeChecking(text) {
  const lines = text.split('\n');
  const out = [];
  let skipping = false;
  let baseIndent = 0;
  for (const line of lines) {
    if (!skipping) {
      const m = line.match(/^(\s*)if\s+(?:typing\.)?TYPE_CHECKING\s*:/);
      if (m) {
        skipping = true;
        baseIndent = m[1].length;
        continue;
      }
      out.push(line);
      continue;
    }
    const indent = line.match(/^(\s*)/)[1].length;
    if (line.trim() === '' || indent > baseIndent) continue;
    skipping = false;
    out.push(line);
  }
  return out.join('\n');
}

// Drop `import type` / `export type ... from` statements: they vanish at runtime,
// so counting them would invent cycles that never execute.
function stripTsTypeImports(text) {
  return text.replace(/(^|\n)[ \t]*(?:import|export)\s+type\s+[^;]*?from\s*['"][^'"]+['"]\s*;?/g, '$1');
}

export function buildGraph(root, relFiles) {
  const fileSet = new Set(relFiles);
  const pyFiles = relFiles.filter((f) => f.endsWith('.py') || f.endsWith('.pyi'));
  const idx = pyModuleIndex(pyFiles);
  const configCache = new Map();
  const configAt = (dir) => {
    if (configCache.has(dir)) return configCache.get(dir);
    const abs = path.join(root, dir === '.' ? '' : dir);
    const has = fs.existsSync(path.join(abs, 'tsconfig.json')) || fs.existsSync(path.join(abs, 'jsconfig.json'));
    const found = has ? loadAliases(abs, root) : null;
    configCache.set(dir, found);
    return found;
  };
  const aliasesFor = (rel) => {
    const chain = [];
    let dir = path.posix.dirname(rel);
    for (let depth = 0; depth < 16; depth += 1) {
      const found = configAt(dir);
      if (found) chain.push(found);
      if (dir === '.' || dir === '') break;
      dir = path.posix.dirname(dir);
    }
    return chain;
  };
  const edges = [];

  for (const rel of relFiles) {
    const ext = path.extname(rel).toLowerCase();
    const isJs = JS_EXTS.has(ext);
    const isPy = ext === '.py' || ext === '.pyi';
    if (!isJs && !isPy) continue;
    let text = readText(path.join(root, rel), 400000);
    if (!text) continue;
    if (isPy) text = stripTypeChecking(text);
    if (isJs && /\.(ts|tsx|mts|cts)$/.test(rel)) text = stripTsTypeImports(text);
    const targets = new Set();
    if (isJs) {
      for (const re of [RE_IMPORT, RE_EXPORT_FROM, RE_REQUIRE, RE_DYNAMIC]) {
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(text))) {
          const t = resolveJs(rel, m[1], fileSet) || resolveAlias(m[1], aliasesFor(rel), fileSet);
          if (t && t !== rel) targets.add(t);
        }
      }
    } else {
      RE_PY_FROM.lastIndex = 0;
      let m;
      while ((m = RE_PY_FROM.exec(text))) {
        const spec = m[1];
        const names = m[2]
          .replace(/[()]/g, '')
          .split(',')
          .map((x) => x.trim().split(/\s+as\s+/)[0].trim())
          .filter((n) => n && n !== '*');
        const dots = (spec.match(/^\.+/) || [''])[0].length;
        if (dots > 0 && dots === spec.length) {
          // from . import cli  ->  the submodule, not the package __init__
          const dir = pyBaseDir(rel, dots);
          for (const n of names) {
            const t = resolvePyName(dir, n, fileSet);
            if (t && t !== rel) targets.add(t);
          }
          continue;
        }
        const t = resolvePy(rel, spec, true, idx, fileSet);
        if (t && t !== rel) targets.add(t);
        if (dots > 0 && t && t.endsWith('__init__.py')) {
          const dir = path.posix.dirname(t);
          for (const n of names) {
            const sub = resolvePyName(dir, n, fileSet);
            if (sub && sub !== rel) targets.add(sub);
          }
        }
      }
      RE_PY_IMPORT.lastIndex = 0;
      while ((m = RE_PY_IMPORT.exec(text))) {
        for (const part of m[1].split(',')) {
          const t = resolvePy(rel, part.trim(), false, idx, fileSet);
          if (t && t !== rel) targets.add(t);
        }
      }
    }
    for (const t of [...targets].sort()) edges.push([rel, t]);
  }
  return edges;
}

// Tarjan strongly connected components; returns components of size > 1.
export function findCycles(nodes, edges) {
  const adj = new Map(nodes.map((n) => [n, []]));
  for (const [a, b] of edges) {
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a).push(b);
  }
  let index = 0;
  const idx = new Map();
  const low = new Map();
  const onStack = new Set();
  const stack = [];
  const out = [];

  const strong = (v) => {
    idx.set(v, index);
    low.set(v, index);
    index++;
    stack.push(v);
    onStack.add(v);
    for (const w of adj.get(v) || []) {
      if (!idx.has(w)) {
        strong(w);
        low.set(v, Math.min(low.get(v), low.get(w)));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v), idx.get(w)));
      }
    }
    if (low.get(v) === idx.get(v)) {
      const comp = [];
      let w;
      do {
        w = stack.pop();
        onStack.delete(w);
        comp.push(w);
      } while (w !== v);
      if (comp.length > 1) out.push(comp.sort());
    }
  };

  for (const n of [...adj.keys()].sort()) if (!idx.has(n)) strong(n);
  return out.sort((a, b) => b.length - a.length || a[0].localeCompare(b[0]));
}

export function graphStats(nodes, edges) {
  const incoming = new Map();
  const outgoing = new Map();
  for (const [a, b] of edges) {
    outgoing.set(a, (outgoing.get(a) || 0) + 1);
    incoming.set(b, (incoming.get(b) || 0) + 1);
  }
  return { nodes: nodes.length, edges: edges.length, incoming, outgoing };
}
