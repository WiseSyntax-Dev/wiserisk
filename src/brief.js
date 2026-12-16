import fs from 'node:fs';
import path from 'node:path';

function readJson(root, name) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));
  } catch {
    return null;
  }
}

function readFile(root, name) {
  try {
    return fs.readFileSync(path.join(root, name), 'utf8');
  } catch {
    return null;
  }
}

const ENTRY_CANDIDATES = [
  'index.js', 'index.ts', 'index.mjs', 'index.cjs', 'index.jsx', 'index.tsx',
  'main.js', 'main.ts', 'main.mjs', 'main.jsx', 'main.tsx',
  'app.js', 'app.ts', 'app.jsx', 'app.tsx', 'server.js', 'server.ts', 'cli.js', 'cli.ts',
  'src/index.js', 'src/index.ts', 'src/index.mjs', 'src/index.jsx', 'src/index.tsx',
  'src/main.js', 'src/main.ts', 'src/main.jsx', 'src/main.tsx',
  'src/app.js', 'src/app.ts', 'src/app.jsx', 'src/app.tsx',
  'src/server.js', 'src/server.ts', 'src/cli.js', 'src/cli.ts',
  'main.py', 'app.py', 'manage.py', 'wsgi.py', 'asgi.py', '__main__.py',
  'src/main.py', 'src/app.py',
  'main.go', 'cmd/main.go', 'src/main.rs', 'Program.cs'
];

const VITE_CONFIGS = ['vite.config.ts', 'vite.config.js', 'vite.config.mjs', 'vite.config.mts', 'vite.config.cjs', 'vite.config.cts'];

// An HTML page names its real entry in a script tag. Vite, Parcel and plain pages all do
// this, so reading it is cheaper and truer than guessing from file names.
function htmlModuleScripts(root, htmlRel, fileSet) {
  const html = readFile(root, htmlRel);
  if (!html) return [];
  const found = [];
  const re = /<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;
  let m;
  while ((m = re.exec(html))) {
    const raw = m[1].trim();
    if (!raw || /^(https?:)?\/\//i.test(raw) || /^data:/i.test(raw)) continue;
    const rel = raw.startsWith('/')
      ? raw.replace(/^\/+/, '')
      : path.posix.normalize(path.posix.join(path.posix.dirname(htmlRel), raw));
    if (fileSet.has(rel)) found.push(rel);
  }
  return found;
}

export function buildBrief(root, relFiles, scanResult) {
  const fileSet = new Set(relFiles);
  const pkg = readJson(root, 'package.json');
  const pyproject = readFile(root, 'pyproject.toml');
  const setupPy = readFile(root, 'setup.py');
  const dockerfile = readFile(root, 'Dockerfile') || readFile(root, 'dockerfile');
  const procfile = readFile(root, 'Procfile');
  const makefile = readFile(root, 'Makefile');
  const goMod = readFile(root, 'go.mod');
  const cargo = readFile(root, 'Cargo.toml');
  const composer = readJson(root, 'composer.json');

  const entryPoints = [];
  const addEntry = (file, why, declared = false) => {
    if (!file) return;
    const clean = String(file).replace(/^\.\//, '');
    if (entryPoints.some((e) => e.file === clean)) return;
    if (!fileSet.has(clean)) {
      if (!declared) return;
      entryPoints.push({ file: clean, why: why + ' (declared, not a source file in this repo)' });
      return;
    }
    entryPoints.push({ file: clean, why });
  };

  if (pkg) {
    if (typeof pkg.bin === 'string') addEntry(pkg.bin, 'package.json bin', true);
    else if (pkg.bin) for (const k of Object.keys(pkg.bin).sort()) addEntry(pkg.bin[k], `package.json bin.${k}`, true);
    addEntry(pkg.main, 'package.json main', true);
    addEntry(pkg.module, 'package.json module', true);
    if (pkg.exports && typeof pkg.exports === 'object') {
      for (const k of Object.keys(pkg.exports).sort().slice(0, 5)) {
        const v = pkg.exports[k];
        if (typeof v === 'string') addEntry(v, `package.json exports["${k}"]`, true);
        else if (v && typeof v === 'object') {
          for (const cond of Object.keys(v).sort()) if (typeof v[cond] === 'string') addEntry(v[cond], `package.json exports["${k}"].${cond}`, true);
        }
      }
    }
  }

  // Vite and every other bundler that starts from a page: the script tag is the entry.
  const htmlPages = relFiles.filter((rel) => {
    const base = path.posix.basename(rel);
    if (base !== 'index.html') return false;
    return !rel.startsWith('public/') && !rel.startsWith('dist/') && !rel.startsWith('build/');
  });
  const addHtmlPage = (htmlRel) => {
    for (const script of htmlModuleScripts(root, htmlRel, fileSet)) {
      addEntry(script, `script in ${htmlRel}`);
    }
  };
  for (const page of htmlPages) addHtmlPage(page);

  // vite.config carries where the page lives (root) and any explicit rollup inputs.
  const vite = VITE_CONFIGS.map((name) => ({ name, text: readFile(root, name) })).find((v) => v.text !== null);
  if (vite) {
    const rootMatch = vite.text.match(/(?:^|[\s,{])root\s*:\s*['"]([^'"]+)['"]/m);
    const viteRoot = rootMatch ? rootMatch[1].replace(/^\.?\/+/, '').replace(/\/+$/, '') : '';
    if (viteRoot) addHtmlPage(path.posix.join(viteRoot, 'index.html'));
    // Rollup inputs are relative to the vite root, but a hand-written config sometimes
    // names them from the project root, so both are tried before a path is dropped.
    const resolveFromVite = (raw) => {
      if (raw.startsWith('/')) return [raw.replace(/^\/+/, '')];
      const clean = raw.replace(/^\.\//, '');
      const out = [];
      if (viteRoot) out.push(path.posix.normalize(path.posix.join(viteRoot, clean)));
      out.push(path.posix.normalize(clean));
      return [...new Set(out)];
    };
    const inputBlock = vite.text.match(/\binput\s*:\s*(\{[\s\S]*?\}|\[[\s\S]*?\]|['"][^'"]+['"])/);
    if (inputBlock) {
      for (const m of inputBlock[1].matchAll(/['"]([^'"]+)['"]/g)) {
        const raw = m[1];
        const candidates = resolveFromVite(raw);
        const hit = candidates.find((rel) => fileSet.has(rel));
        if (!hit) continue;
        if (/\.html?$/i.test(hit)) addHtmlPage(hit);
        else addEntry(hit, `rollup input in ${vite.name}`);
      }
    }
    entryPoints.push({ file: '-', why: `vite config: ${vite.name}${viteRoot ? ` (root: ${viteRoot})` : ''}` });
  }
  // A file name that only looks like an entry comes last: structural evidence (a page's
  // script tag, a bundler input, a package.json field) names the real entry first.
  for (const c of ENTRY_CANDIDATES) if (fileSet.has(c)) addEntry(c, 'conventional entry file name');
  if (dockerfile) {
    for (const line of dockerfile.split('\n')) {
      const m = line.match(/^\s*(CMD|ENTRYPOINT)\s+(.*)$/i);
      if (m) entryPoints.push({ file: '-', why: `Dockerfile ${m[1].toUpperCase()}: ${m[2].trim().slice(0, 120)}` });
    }
  }
  if (procfile) {
    for (const line of procfile.split('\n')) {
      const m = line.match(/^([\w-]+):\s*(.+)$/);
      if (m) entryPoints.push({ file: '-', why: `Procfile ${m[1]}: ${m[2].trim().slice(0, 120)}` });
    }
  }
  if (pyproject) {
    const scripts = pyproject.match(/\[project\.scripts\]([\s\S]*?)(?:\n\[|$)/);
    if (scripts) {
      for (const line of scripts[1].split('\n')) {
        const m = line.match(/^\s*([\w.-]+)\s*=\s*["']([^"']+)["']/);
        if (m) entryPoints.push({ file: '-', why: `pyproject [project.scripts] ${m[1]} = ${m[2]}` });
      }
    }
  }
  if (setupPy) {
    const m = setupPy.match(/entry_points\s*=\s*\{([\s\S]*?)\}/);
    if (m) entryPoints.push({ file: '-', why: 'setup.py entry_points detected' });
  }
  if (goMod) {
    const mod = goMod.match(/^module\s+(\S+)/m);
    if (mod) entryPoints.push({ file: '-', why: `go module ${mod[1]}` });
  }

  const commands = [];
  const addCmd = (name, command, source) => {
    if (commands.some((c) => c.name === name)) return;
    commands.push({ name, command, source });
  };
  if (pkg && pkg.scripts) {
    const want = ['build', 'test', 'lint', 'typecheck', 'check', 'dev', 'start', 'format'];
    for (const k of want) if (pkg.scripts[k]) addCmd(k, (pkg.scripts[k].length > 90 ? pkg.scripts[k].slice(0, 87) + '...' : pkg.scripts[k]), `package.json scripts.${k}`);
  }
  if (makefile) {
    const targets = new Set();
    for (const line of makefile.split('\n')) {
      const m = line.match(/^([a-zA-Z][\w-]*):(?!=)/);
      if (m) targets.add(m[1]);
    }
    for (const k of ['test', 'build', 'lint', 'check', 'install', 'dev']) if (targets.has(k)) addCmd(k, `make ${k}`, 'Makefile');
  }
  if (pyproject) {
    if (/\[tool\.pytest/.test(pyproject) || /\[tool\.poetry\]/.test(pyproject)) addCmd('test', 'pytest', 'pyproject.toml');
    if (/\[tool\.ruff/.test(pyproject)) addCmd('lint', 'ruff check .', 'pyproject.toml');
    if (/\[tool\.mypy/.test(pyproject)) addCmd('typecheck', 'mypy .', 'pyproject.toml');
    if (/\[tool\.uv/.test(pyproject)) addCmd('install', 'uv sync', 'pyproject.toml');
  }
  if (fileSet.has('tox.ini')) addCmd('test', 'tox', 'tox.ini');
  if (fileSet.has('requirements.txt')) addCmd('install', 'pip install -r requirements.txt', 'requirements.txt');
  if (fileSet.has('setup.py') || fileSet.has('setup.cfg')) addCmd('install', 'pip install -e .', 'setup.py');
  if (goMod) addCmd('test', 'go test ./...', 'go.mod');
  if (cargo) addCmd('test', 'cargo test', 'Cargo.toml');
  if (composer && composer.scripts) {
    for (const k of ['test', 'lint', 'build']) if (composer.scripts[k]) addCmd(k, 'composer run-script ' + k, 'composer.json');
  }

  const dirs = new Map();
  for (const f of scanResult.files) {
    const parts = f.path.split('/');
    const key = parts.length > 1 ? parts[0] + '/' : '(root)';
    const d = dirs.get(key) || { dir: key, files: 0, lines: 0, langs: new Set() };
    d.files++;
    d.lines += f.lines;
    d.langs.add(f.lang);
    dirs.set(key, d);
  }
  const layout = [...dirs.values()]
    .map((d) => ({ dir: d.dir, files: d.files, lines: d.lines, langs: [...d.langs].sort() }))
    .sort((a, b) => b.lines - a.lines || a.dir.localeCompare(b.dir));

  const testFiles = scanResult.files.filter((f) => /(^|\/)(__tests__|tests?|spec)\//.test(f.path) || /\.(test|spec)\.[a-z]+$/.test(f.path) || /^test_.*\.py$/.test(f.path) || /_test\.(py|go)$/.test(f.path));
  const testFrameworks = [];
  const allDeps = { ...(pkg && pkg.dependencies), ...(pkg && pkg.devDependencies) };
  if (allDeps.jest) testFrameworks.push('jest');
  if (allDeps.vitest) testFrameworks.push('vitest');
  if (allDeps.mocha) testFrameworks.push('mocha');
  if (allDeps['@playwright/test']) testFrameworks.push('playwright');
  if (fileSet.has('pytest.ini') || (pyproject && /\[tool\.pytest/.test(pyproject)) || (fileSet.has('tox.ini'))) testFrameworks.push('pytest');
  if (goMod) testFrameworks.push('go test');
  if (cargo) testFrameworks.push('cargo test');

  return {
    name: (pkg && pkg.name) || (goMod && (goMod.match(/^module\s+(\S+)/m) || [])[1]) || path.basename(root),
    description: (pkg && pkg.description) || '',
    version: (pkg && pkg.version) || null,
    entryPoints,
    commands,
    layout: layout.slice(0, 12),
    tests: { files: testFiles.length, lines: testFiles.reduce((a, f) => a + f.lines, 0), frameworks: [...new Set(testFrameworks)].sort() }
  };
}
