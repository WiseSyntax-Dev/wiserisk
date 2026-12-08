import path from 'node:path';
import { isTestFile } from './scan.js';

export function buildHotspots(scanFiles, churnData) {
  const churnFiles = churnData ? churnData.files : new Map();
  const rows = scanFiles
    .filter((f) => !f.minified)
    .map((f) => {
      const c = churnFiles.get(f.path);
      return {
        path: f.path,
        lang: f.lang,
        lines: f.lines,
        complexity: f.complexity,
        commits: c ? c.commits : 0,
        recentCommits: c ? c.recent : 0,
        authors: c ? c.authors.size : 0,
        firstChange: c ? c.first : null,
        lastChange: c ? c.last : null
      };
    });

  const maxCommits = Math.max(1, ...rows.map((r) => r.commits));
  const maxComplexity = Math.max(1, ...rows.map((r) => r.complexity));

  for (const r of rows) {
    const churnNorm = r.commits / maxCommits;
    const cplxNorm = r.complexity / maxComplexity;
    r.score = Math.round(1000 * Math.sqrt(churnNorm * cplxNorm)) / 10;
    r.hasTests = false;
  }

  const testFiles = new Set(scanFiles.filter((f) => isTestFile(f.path)).map((f) => f.path));
  const testBases = new Set();
  for (const t of testFiles) {
    const base = path.posix.basename(t).replace(/\.(test|spec)\./, '.').replace(/^test_/, '').replace(/_test\./, '.');
    testBases.add(base.replace(/\.[a-z]+$/, ''));
  }
  for (const r of rows) {
    const base = path.posix.basename(r.path).replace(/\.[a-z]+$/, '');
    r.hasTests = testFiles.has(r.path) || testBases.has(base);
  }

  rows.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
  return { rows, maxCommits, maxComplexity };
}

export function riskSignals(hotspots, cycles, top = 20) {
  const signals = [];
  const topRows = hotspots.slice(0, top);
  const cycleOf = new Map();
  cycles.forEach((c, i) => c.forEach((f) => cycleOf.set(f, i)));
  const reportedCycle = new Set();
  for (const r of topRows) {
    if (!r.hasTests && r.commits > 0) {
      signals.push({ kind: 'untested-hotspot', file: r.path, detail: `${r.commits} commits, complexity ${r.complexity}, no test file with a matching name (coverage may still exist elsewhere)` });
    }
    if (r.lines > 800) {
      signals.push({ kind: 'large-file', file: r.path, detail: `${r.lines} non-empty lines` });
    }
    if (cycleOf.has(r.path)) {
      const ci = cycleOf.get(r.path);
      if (!reportedCycle.has(ci)) {
        reportedCycle.add(ci);
        signals.push({ kind: 'hotspot-in-cycle', file: r.path, detail: `sits in a ${cycles[ci].length}-file import cycle that reaches ${cycles[ci].length - 1} other files` });
      }
    }
    if (r.commits === 0) {
      signals.push({ kind: 'no-history', file: r.path, detail: 'no commits found in the analysed history (new or untracked)' });
    }
  }
  return signals;
}

export function compareBaseline(current, baseline) {
  if (!baseline || !Array.isArray(baseline.hotspots)) return null;
  const prev = new Map(baseline.hotspots.map((h) => [h.path, h]));
  const cur = new Map(current.map((h) => [h.path, h]));
  const added = current.filter((h) => !prev.has(h.path)).map((h) => h.path).slice(0, 20);
  const removed = [...prev.keys()].filter((p) => !cur.has(p)).slice(0, 20);
  const risen = [];
  const fallen = [];
  for (const h of current) {
    const p = prev.get(h.path);
    if (!p) continue;
    const d = Math.round((h.score - p.score) * 10) / 10;
    if (d >= 2) risen.push({ path: h.path, from: p.score, to: h.score, delta: d });
    if (d <= -2) fallen.push({ path: h.path, from: p.score, to: h.score, delta: d });
  }
  risen.sort((a, b) => b.delta - a.delta);
  fallen.sort((a, b) => a.delta - b.delta);
  return { baselineGeneratedAt: baseline.generatedAt || null, added, removed, risen: risen.slice(0, 10), fallen: fallen.slice(0, 10) };
}
