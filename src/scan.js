import fs from 'node:fs';
import path from 'node:path';
import { LANG_BY_EXT, SKIP_DIRS, SKIP_FILES, CODE_LANGS, isCodeFile, langOf, readText, norm } from './util.js';

// Decision-point patterns per language. This is a cheap approximation of cyclomatic
// complexity, not a parser: it counts branch keywords and short-circuit operators.
const DECISION = {
  JavaScript: [/\bif\b/g, /\bfor\b/g, /\bwhile\b/g, /\bcase\b/g, /\bcatch\b/g, /&&/g, /\|\|/g, /\?\?/g],
  TypeScript: [/\bif\b/g, /\bfor\b/g, /\bwhile\b/g, /\bcase\b/g, /\bcatch\b/g, /&&/g, /\|\|/g, /\?\?/g],
  Python: [/\bif\b/g, /\belif\b/g, /\bfor\b/g, /\bwhile\b/g, /\bexcept\b/g, /\band\b/g, /\bor\b/g],
  Go: [/\bif\b/g, /\bfor\b/g, /\bcase\b/g, /\bselect\b/g, /&&/g, /\|\|/g],
  Rust: [/\bif\b/g, /\bmatch\b/g, /\bwhile\b/g, /\bfor\b/g, /&&/g, /\|\|/g],
  Java: [/\bif\b/g, /\bfor\b/g, /\bwhile\b/g, /\bcase\b/g, /\bcatch\b/g, /&&/g, /\|\|/g],
  Kotlin: [/\bif\b/g, /\bfor\b/g, /\bwhile\b/g, /\bwhen\b/g, /\bcatch\b/g, /&&/g, /\|\|/g],
  PHP: [/\bif\b/g, /\bfor\b/g, /\bforeach\b/g, /\bwhile\b/g, /\bcase\b/g, /\bcatch\b/g, /&&/g, /\|\|/g],
  Ruby: [/\bif\b/g, /\bunless\b/g, /\bwhile\b/g, /\bwhen\b/g, /\brescue\b/g, /&&/g, /\|\|/g],
  'C#': [/\bif\b/g, /\bfor\b/g, /\bforeach\b/g, /\bwhile\b/g, /\bcase\b/g, /\bcatch\b/g, /&&/g, /\|\|/g],
  C: [/\bif\b/g, /\bfor\b/g, /\bwhile\b/g, /\bcase\b/g, /&&/g, /\|\|/g],
  'C++': [/\bif\b/g, /\bfor\b/g, /\bwhile\b/g, /\bcase\b/g, /\bcatch\b/g, /&&/g, /\|\|/g]
};
const GENERIC = [/\b(if|for|while|case|catch|switch|except|elif|when)\b/g];

function decisionCount(text, lang) {
  const pats = DECISION[lang] || GENERIC;
  let n = 0;
  for (const re of pats) {
    const m = text.match(re);
    if (m) n += m.length;
  }
  return n;
}

export function walkDir(root) {
  const out = [];
  const stack = [''];
  while (stack.length) {
    const rel = stack.pop();
    const abs = rel ? path.join(root, rel) : root;
    let entries;
    try {
      entries = fs.readdirSync(abs, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const childRel = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) continue;
        stack.push(childRel);
      } else if (e.isFile()) {
        if (SKIP_FILES.has(e.name)) continue;
        out.push(childRel);
      }
    }
  }
  return out.sort();
}

export function scan(root, relFiles) {
  const files = [];
  const languages = new Map();
  const skipped = { binaryOrLarge: 0, lockOrSkip: 0 };

  for (const rel of relFiles) {
    const ext = path.extname(rel).toLowerCase();
    if (SKIP_FILES.has(path.basename(rel))) { skipped.lockOrSkip++; continue; }
    const lang = langOf(rel);
    if (!lang || !CODE_LANGS.has(lang)) continue;
    const abs = path.join(root, rel);
    const text = readText(abs);
    if (text === null) { skipped.binaryOrLarge++; continue; }
    const lines = text.split('\n');
    const nonEmpty = lines.filter((l) => l.trim().length > 0).length;
    const longest = lines.reduce((a, l) => Math.max(a, l.length), 0);
    const decisions = decisionCount(text, lang);
    const minified = longest > 2000 && nonEmpty < 30;
    files.push({
      path: rel,
      lang,
      lines: nonEmpty,
      bytes: Buffer.byteLength(text, 'utf8'),
      decisions,
      complexity: 1 + decisions,
      minified
    });
    const L = languages.get(lang) || { lang, files: 0, lines: 0 };
    L.files++;
    L.lines += nonEmpty;
    languages.set(lang, L);
  }

  files.sort((a, b) => a.path.localeCompare(b.path));
  const langList = [...languages.values()].sort((a, b) => b.lines - a.lines || a.lang.localeCompare(b.lang));
  return {
    files,
    languages: langList,
    totals: {
      codeFiles: files.length,
      codeLines: files.reduce((a, f) => a + f.lines, 0),
      decisions: files.reduce((a, f) => a + f.decisions, 0)
    },
    skipped
  };
}

export function isTestFile(rel) {
  const base = path.basename(rel).toLowerCase();
  const dir = rel.toLowerCase();
  return (
    /(^|[/\\])(__tests__|tests?|specs?)([/\\]|$)/.test(dir) ||
    /\.(test|spec)\.[a-z]+$/.test(base) ||
    /^test_.*\.py$/.test(base) ||
    /_test\.(py|go)$/.test(base) ||
    /^.*_spec\.rb$/.test(base)
  );
}
