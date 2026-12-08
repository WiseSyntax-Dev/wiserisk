import fs from 'node:fs';
import path from 'node:path';

export const SKIP_DIRS = new Set([
  'node_modules', '.git', 'vendor', 'dist', 'build', 'out', '.next', '.nuxt', '.svelte-kit',
  'target', '__pycache__', '.venv', 'venv', 'env', '.tox', '.mypy_cache', '.pytest_cache',
  'coverage', '.cache', 'bower_components', 'Pods', '.gradle', '.idea', '.vscode', '.eggs',
  'site-packages', 'third_party', 'bundle', '.bundle', '.terraform', 'tmp'
]);

export const SKIP_FILES = new Set([
  'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lockb', 'composer.lock',
  'Cargo.lock', 'poetry.lock', 'Gemfile.lock', 'go.sum', 'Pipfile.lock', 'uv.lock'
]);

export const LANG_BY_EXT = {
  '.js': 'JavaScript', '.mjs': 'JavaScript', '.cjs': 'JavaScript', '.jsx': 'JavaScript',
  '.ts': 'TypeScript', '.tsx': 'TypeScript', '.mts': 'TypeScript', '.cts': 'TypeScript',
  '.py': 'Python', '.pyi': 'Python',
  '.go': 'Go', '.rs': 'Rust', '.java': 'Java', '.kt': 'Kotlin', '.swift': 'Swift',
  '.php': 'PHP', '.rb': 'Ruby', '.cs': 'C#', '.c': 'C', '.h': 'C', '.cc': 'C++',
  '.cpp': 'C++', '.hpp': 'C++', '.m': 'Objective-C', '.scala': 'Scala', '.dart': 'Dart',
  '.vue': 'Vue', '.svelte': 'Svelte', '.ex': 'Elixir', '.exs': 'Elixir', '.lua': 'Lua',
  '.sql': 'SQL', '.sh': 'Shell', '.bash': 'Shell', '.zsh': 'Shell', '.ps1': 'PowerShell',
  '.md': 'Markdown', '.mdx': 'Markdown', '.json': 'JSON', '.yml': 'YAML', '.yaml': 'YAML',
  '.toml': 'TOML', '.ini': 'INI', '.css': 'CSS', '.scss': 'CSS', '.sass': 'CSS',
  '.less': 'CSS', '.html': 'HTML', '.htm': 'HTML', '.xml': 'XML', '.proto': 'Protobuf'
};

export const CODE_LANGS = new Set([
  'JavaScript', 'TypeScript', 'Python', 'Go', 'Rust', 'Java', 'Kotlin', 'Swift', 'PHP',
  'Ruby', 'C#', 'C', 'C++', 'Objective-C', 'Scala', 'Dart', 'Vue', 'Svelte', 'Elixir', 'Lua'
]);

export function langOf(file) {
  return LANG_BY_EXT[path.extname(file).toLowerCase()] || null;
}

export function isCodeFile(file) {
  const l = langOf(file);
  return !!l && CODE_LANGS.has(l);
}

export function readText(absPath, maxBytes = 900000) {
  try {
    const st = fs.statSync(absPath);
    if (!st.isFile() || st.size === 0 || st.size > maxBytes) return null;
    const buf = fs.readFileSync(absPath);
    if (buf.includes(0)) return null;
    return buf.toString('utf8');
  } catch {
    return null;
  }
}

export function fmt(n) {
  if (n === null || n === undefined || Number.isNaN(n)) return '-';
  if (Math.abs(n) >= 1000000) return (n / 1000000).toFixed(1) + 'M';
  if (Math.abs(n) >= 10000) return (n / 1000).toFixed(1) + 'k';
  return String(Math.round(n * 100) / 100);
}

export function pct(x) {
  return (Math.round(x * 1000) / 10).toFixed(1) + '%';
}

export function day(ts) {
  if (!ts) return '-';
  return new Date(ts * 1000).toISOString().slice(0, 10);
}

export function norm(p) {
  return p.split(path.sep).join('/');
}

export function uniq(arr) {
  return [...new Set(arr)];
}

export function inSkipDir(relPath) {
  const parts = relPath.split('/');
  return parts.slice(0, -1).some((p) => SKIP_DIRS.has(p));
}
