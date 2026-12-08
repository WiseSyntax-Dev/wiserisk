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
  'index.js', 'index.ts', 'index.mjs', 'main.js', 'main.ts', 'app.js', 'server.js', 'cli.js',
  'src/index.js', 'src/index.ts', 'src/main.js', 'src/main.ts', 'src/cli.js',
  'main.py', 'app.py', 'manage.py', 'wsgi.py', 'asgi.py', '__main__.py',
  'src/main.py', 'src/app.py',
  'main.go', 'cmd/main.go', 'src/main.rs', 'Program.cs'
];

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
