import { execFileSync } from 'node:child_process';
import path from 'node:path';

export function git(root, args, opts = {}) {
  return execFileSync('git', ['-C', root, ...args], {
    encoding: 'utf8',
    maxBuffer: 512 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
    ...opts
  });
}

export function isRepo(root) {
  try {
    return git(root, ['rev-parse', '--is-inside-work-tree']).trim() === 'true';
  } catch {
    return false;
  }
}

export function repoRoot(p) {
  return path.resolve(git(p, ['rev-parse', '--show-toplevel']).trim());
}

export function trackedFiles(root) {
  const out = git(root, ['ls-files', '-z']);
  return out.split('\0').filter(Boolean);
}

export function headInfo(root) {
  try {
    const out = git(root, ['log', '-1', '--format=%H%x09%at%x09%s']).trim();
    const [sha, ts, subject] = out.split('\t');
    return { sha, ts: Number(ts), subject };
  } catch {
    return null;
  }
}

// Per-file churn over the commit history: commits, distinct authors, first/last touch.
export function churn(root, { maxCommits = 5000 } = {}) {
  const head = headInfo(root);
  const out = git(root, [
    'log',
    `--max-count=${maxCommits}`,
    '--pretty=format:@@%at\t%an',
    '--name-only',
    '--no-merges'
  ]);
  const files = new Map();
  let commits = 0;
  let cur = null;
  for (const raw of out.split('\n')) {
    if (raw.startsWith('@@')) {
      const [ts, an] = raw.slice(2).split('\t');
      cur = { ts: Number(ts), an: an || 'unknown' };
      commits++;
      continue;
    }
    const f = raw.trim();
    if (!f || !cur) continue;
    let e = files.get(f);
    if (!e) {
      e = { commits: 0, authors: new Set(), first: cur.ts, last: cur.ts, recent: 0 };
      files.set(f, e);
    }
    e.commits++;
    e.authors.add(cur.an);
    if (cur.ts < e.first) e.first = cur.ts;
    if (cur.ts > e.last) e.last = cur.ts;
    if (head && cur.ts > head.ts - 365 * 86400) e.recent++;
  }
  return { commits, head, files, maxCommits };
}
