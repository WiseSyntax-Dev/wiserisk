import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

function which(name) {
  const home = process.env.HOME || '';
  const extra = [path.join(home, '.local', 'bin'), path.join(home, '.cargo', 'bin'), path.join(home, 'go', 'bin'), '/usr/local/bin'];
  const dirs = [...(process.env.PATH || '').split(path.delimiter), ...extra];
  for (const d of dirs) {
    if (!d) continue;
    const p = path.join(d, name);
    try {
      const st = fs.statSync(p);
      if (st.isFile() && st.mode & 0o111) return p;
    } catch {}
  }
  return null;
}

function localBin(root, name) {
  const p = path.join(root, 'node_modules', '.bin', name);
  if (fs.existsSync(p)) return p;
  return which(name);
}

function run(bin, args, cwd) {
  const r = spawnSync(bin, args, { cwd, encoding: 'utf8', timeout: 180000, maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '', error: r.error };
}

function knipResult(root) {
  const bin = localBin(root, 'knip');
  if (!bin) {
    return {
      tool: 'knip',
      available: false,
      language: 'JavaScript / TypeScript',
      note: 'knip not found. Install it in the project (npm i -D knip) and re-run, or skip: dead code is reported as not analysed.'
    };
  }
  const r = run(bin, ['--reporter', 'json', '--no-progress'], root);
  const raw = r.stdout.trim();
  let data = null;
  try {
    const start = raw.indexOf('{');
    if (start >= 0) data = JSON.parse(raw.slice(start));
  } catch {
    data = null;
  }
  if (!data) {
    return {
      tool: 'knip',
      available: true,
      language: 'JavaScript / TypeScript',
      failed: true,
      note: (r.stderr || raw || 'knip produced no parsable JSON').split('\n')[0].slice(0, 200)
    };
  }
  const issues = data.issues || [];
  let exports = 0;
  let types = 0;
  let deps = 0;
  let unlisted = 0;
  const items = [];
  const unusedFileList = new Set((data.files || []).map((f) => (typeof f === 'string' ? f : f.name)));
  for (const it of issues) {
    for (const f of it.files || []) unusedFileList.add(typeof f === 'string' ? f : f.name);
    const e = (it.exports || []).length;
    const t = (it.types || []).length;
    const d = (it.dependencies || []).length + (it.devDependencies || []).length + (it.binaries || []).length;
    const u = (it.unlisted || []).length;
    exports += e;
    types += t;
    deps += d;
    unlisted += u;
    if (e + t + d + u > 0) {
      items.push({ file: it.file, unusedExports: e, unusedTypes: t, unusedDeps: d, unlisted: u });
    }
  }
  const unusedFiles = unusedFileList.size;
  return {
    tool: 'knip',
    available: true,
    language: 'JavaScript / TypeScript',
    summary: { unusedFiles, unusedExports: exports, unusedTypes: types, unusedDependencies: deps, unlistedDependencies: unlisted },
    items: items.sort((a, b) => (b.unusedExports + b.unusedTypes) - (a.unusedExports + a.unusedTypes) || a.file.localeCompare(b.file)).slice(0, 20),
    unusedFileList: [...unusedFileList].sort().slice(0, 20)
  };
}

function vultureResult(root, relFiles) {
  const bin = which('vulture');
  if (!bin) {
    return {
      tool: 'vulture',
      available: false,
      language: 'Python',
      note: 'vulture not found. Install it (pip install vulture) and re-run, or skip: dead code is reported as not analysed.'
    };
  }
  const targets = relFiles.filter((f) => f.endsWith('.py')).slice(0, 4000);
  if (!targets.length) return { tool: 'vulture', available: true, language: 'Python', summary: { findings: 0 }, items: [] };
  const r = run(bin, [...targets, '--min-confidence', '80'], root);
  const lines = (r.stdout || '').split('\n').filter(Boolean);
  const items = [];
  for (const line of lines) {
    const m = line.match(/^(.*?):(\d+):\s*(.*?)\s*\((\d+)% confidence\)$/);
    if (!m) continue;
    items.push({ file: m[1], line: Number(m[2]), kind: m[3], confidence: Number(m[4]) });
  }
  const byKind = {};
  for (const it of items) {
    const k = it.kind.replace(/'[^']*'/g, "'...'");
    byKind[k] = (byKind[k] || 0) + 1;
  }
  return {
    tool: 'vulture',
    available: true,
    language: 'Python',
    summary: { findings: items.length, byKind },
    items: items.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line).slice(0, 30)
  };
}

function goDeadcode(root) {
  const bin = which('deadcode');
  if (!bin) {
    return {
      tool: 'deadcode',
      available: false,
      language: 'Go',
      note: 'deadcode not found. Install it (go install golang.org/x/tools/cmd/deadcode@latest) and re-run.'
    };
  }
  const r = run(bin, ['./...'], root);
  const lines = (r.stdout || '').split('\n').filter(Boolean);
  return {
    tool: 'deadcode',
    available: true,
    language: 'Go',
    summary: { findings: lines.length },
    items: lines.slice(0, 30).map((l) => ({ raw: l }))
  };
}

export function deadCode(root, relFiles, languages) {
  const hasJs = languages.some((l) => l.lang === 'JavaScript' || l.lang === 'TypeScript');
  const hasPy = languages.some((l) => l.lang === 'Python');
  const hasGo = languages.some((l) => l.lang === 'Go');
  const out = [];
  if (hasJs) out.push(knipResult(root));
  if (hasPy) out.push(vultureResult(root, relFiles));
  if (hasGo) out.push(goDeadcode(root));
  return out;
}
