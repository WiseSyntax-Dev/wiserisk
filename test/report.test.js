import test from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown, renderHtml } from '../src/report.js';

function hotspot(i) {
  return {
    path: `src/file${i}.ts`,
    lang: 'TypeScript',
    lines: 100 + i,
    complexity: 10 + i,
    commits: 20,
    recentCommits: 3,
    authors: 2,
    firstChange: 1700000000,
    lastChange: 1700000000,
    score: 50 - i / 10,
    hasTests: false
  };
}

function reportData(overrides = {}) {
  return {
    tool: { name: 'wiserisk', version: '0.4.0' },
    generatedAt: '2026-12-16 12:00:00Z',
    project: { root: '/tmp/project', name: 'fixture', head: { sha: 'abcdef1234567890', ts: 1700000000, subject: 'init' } },
    summary: { codeFiles: 50, codeLines: 5000, commitsAnalysed: 100, skippedBinaryOrLarge: 0 },
    languages: [{ lang: 'TypeScript', files: 50, lines: 5000 }],
    brief: {
      name: 'fixture',
      description: '',
      entryPoints: [],
      commands: [],
      layout: [{ dir: 'src/', files: 50, lines: 5000, langs: ['TypeScript'] }],
      tests: { files: 0, lines: 0, frameworks: [] }
    },
    graph: { nodes: 50, edges: 10, supported: true, note: null },
    cycles: [],
    complexity: { coverage: { ast: 50, heuristic: 0 }, methods: {}, functions: [] },
    deadcode: [],
    hotspots: [],
    risks: [],
    topN: 20,
    producedBy: { name: 'WiseSyntax Dev', site: 'https://wisesyntax.pages.dev', org: 'https://github.com/WiseSyntax-Dev' },
    gitNote: null,
    limitations: ['Numbers come from git history.'],
    ...overrides
  };
}

test('every risk signal reaches both reports, not the first 25 or 10', () => {
  const risks = Array.from({ length: 36 }, (_, i) => ({
    kind: i % 2 ? 'untested-hotspot' : 'large-file',
    file: `src/risky${i}.ts`,
    detail: `detail ${i}`
  }));
  const data = reportData({ risks });
  const md = renderMarkdown(data);
  const html = renderHtml(data);
  const mdRisks = md.split('\n').filter((line) => /^- \*\*(untested-hotspot|large-file)\*\* - /.test(line));
  assert.equal(mdRisks.length, 36);
  assert.match(md, /src\/risky35\.ts/);
  assert.equal((html.match(/<span class="tag">/g) || []).length, 36);
  assert.match(html, /src\/risky35\.ts/);
  assert.doesNotMatch(md, /more risk signals/);
});

test('entry points are listed in full', () => {
  const entryPoints = Array.from({ length: 12 }, (_, i) => ({ file: `src/entry${i}.ts`, why: 'conventional entry file name' }));
  const data = reportData({ brief: { ...reportData().brief, entryPoints } });
  const md = renderMarkdown(data);
  const html = renderHtml(data);
  for (let i = 0; i < 12; i++) {
    assert.ok(md.includes(`src/entry${i}.ts`), `markdown is missing entry${i}`);
    assert.ok(html.includes(`src/entry${i}.ts`), `html is missing entry${i}`);
  }
});

test('a capped list says how many more there are', () => {
  const cycles = Array.from({ length: 12 }, (_, i) => [`src/a${i}.ts`, `src/b${i}.ts`]);
  const data = reportData({ cycles });
  const md = renderMarkdown(data);
  const html = renderHtml(data);
  assert.match(md, /2 more import cycles in wiserisk\.json/);
  assert.match(html, /6 more import cycles in wiserisk\.json/);
});

test('the hotspot table says when it is showing a slice', () => {
  const data = reportData({ hotspots: Array.from({ length: 50 }, (_, i) => hotspot(i)), topN: 20 });
  const md = renderMarkdown(data);
  const html = renderHtml(data);
  assert.match(md, /Showing the top 20 of 50 files/);
  assert.match(html, /Showing the top 20 of 50 files/);
});

test('a short list prints no note about missing items', () => {
  const data = reportData({ hotspots: [hotspot(0), hotspot(1)], topN: 20, cycles: [['a.ts', 'b.ts']] });
  const md = renderMarkdown(data);
  assert.doesNotMatch(md, /Showing the top/);
  assert.doesNotMatch(md, /more import cycles/);
});

test('languages beyond the table are counted, not dropped', () => {
  const languages = Array.from({ length: 12 }, (_, i) => ({ lang: `Lang${i}`, files: 1, lines: 10 }));
  const md = renderMarkdown(reportData({ languages }));
  const html = renderHtml(reportData({ languages }));
  assert.match(md, /2 more languages in wiserisk\.json/);
  assert.match(html, /4 more languages in wiserisk\.json/);
});
