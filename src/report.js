import { fmt, day } from './util.js';

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// A list is never cut without saying so: every capped section prints how many items are
// left in wiserisk.json. The risk list itself is never capped, because a silently hidden
// risk signal is worse than a long list.
function moreNote(shown, total, noun) {
  const rest = total - shown;
  if (rest <= 0) return null;
  return `${rest} more ${noun} in wiserisk.json`;
}

export function renderMarkdown(d) {
  const L = [];
  const p = d.project;
  L.push(`# Risk report: ${p.name}`);
  L.push('');
  L.push(`Generated ${d.generatedAt} by ${d.tool.name} v${d.tool.version} (deterministic, no AI, offline).`);
  if (p.head) L.push(`History analysed: ${fmt(d.summary.commitsAnalysed)} commits, HEAD ${p.head.sha.slice(0, 8)} on ${day(p.head.ts)}.`);
  L.push('');
  L.push('## What this says in one line');
  L.push('');
  const top = d.hotspots.slice(0, 3);
  if (top.length) {
    L.push(`The riskiest places to touch are ${top.map((h) => '`' + h.path + '`').join(', ')}, ranked by how often they change multiplied by how complex they are.`);
  } else {
    L.push('No hotspots found.');
  }
  L.push('');
  L.push('## Numbers');
  L.push('');
  L.push('| Metric | Value |');
  L.push('| --- | --- |');
  L.push(`| Code files analysed | ${fmt(d.summary.codeFiles)} |`);
  L.push(`| Code lines | ${fmt(d.summary.codeLines)} |`);
  L.push(`| Languages | ${d.languages.map((l) => l.lang).slice(0, 6).join(', ') || '-'} |`);
  L.push(`| Commits analysed | ${fmt(d.summary.commitsAnalysed)} |`);
  L.push(`| Import edges (internal) | ${fmt(d.graph.edges)} |`);
  L.push(`| Import cycles | ${d.cycles.length} |`);
  L.push(`| Test files | ${fmt(d.brief.tests.files)} |`);
  L.push('');
  L.push('## Project brief');
  L.push('');
  if (d.brief.description) L.push(`${d.brief.description}`);
  L.push('');
  L.push('**Languages**');
  L.push('');
  L.push('| Language | Files | Lines |');
  L.push('| --- | ---: | ---: |');
  for (const l of d.languages.slice(0, 10)) L.push(`| ${l.lang} | ${fmt(l.files)} | ${fmt(l.lines)} |`);
  const langNote = moreNote(10, d.languages.length, 'languages');
  if (langNote) L.push('', `_${langNote}._`);
  L.push('');
  L.push('**Entry points**');
  L.push('');
  if (d.brief.entryPoints.length) {
    for (const e of d.brief.entryPoints) L.push(e.file === '-' ? `- ${e.why}` : `- \`${e.file}\` - ${e.why}`);
  } else {
    L.push('- none detected');
  }
  L.push('');
  L.push('**Build and test commands**');
  L.push('');
  if (d.brief.commands.length) {
    for (const c of d.brief.commands) L.push(`- \`${c.command}\` (${c.name}, from ${c.source})`);
  } else {
    L.push('- none detected');
  }
  L.push('');
  L.push('**Layout**');
  L.push('');
  L.push('| Path | Files | Lines |');
  L.push('| --- | ---: | ---: |');
  for (const l of d.brief.layout) L.push(`| \`${l.dir}\` | ${l.files} | ${fmt(l.lines)} |`);
  L.push('');
  L.push(`## Top hotspots`);
  L.push('');
  L.push('Score = git churn x complexity, normalised to 100. High score means the file changes often and is hard to follow: the two things that predict breakage.');
  L.push('');
  L.push('| # | File | Score | Commits | Recent | Authors | Complexity | Lines | Tests | Last change |');
  L.push('| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: | --- |');
  d.hotspots.slice(0, d.topN).forEach((h, i) => {
    L.push(`| ${i + 1} | \`${h.path}\` | ${h.score} | ${h.commits} | ${h.recentCommits} | ${h.authors} | ${h.complexity} | ${fmt(h.lines)} | ${h.hasTests ? 'yes' : 'no'} | ${day(h.lastChange)} |`);
  });
  L.push('');
  if (d.hotspots.length > d.topN) {
    L.push(`_Showing the top ${d.topN} of ${d.hotspots.length} files. Raise \`--top\` to see more; every file is ranked in wiserisk.json._`);
    L.push('');
  }
  if (d.complexity && d.complexity.functions.length) {
    L.push('### Most complex functions');
    L.push('');
    L.push('| Function | File | Line | Complexity |');
    L.push('| --- | --- | ---: | ---: |');
    for (const f of d.complexity.functions) L.push(`| \`${f.name}\` | \`${f.path}\` | ${f.line} | ${f.complexity} |`);
    L.push('');
  }
  if (d.risks.length) {
    L.push('## Risk signals');
    L.push('');
    for (const r of d.risks) L.push(`- **${r.kind}** - \`${r.file}\`: ${r.detail}`);
    L.push('');
  }
  L.push('## Import cycles');
  L.push('');
  if (d.cycles.length) {
    for (const c of d.cycles.slice(0, 10)) L.push(`- ${c.map((f) => '`' + f + '`').join(' -> ')}`);
    const cycleNote = moreNote(10, d.cycles.length, 'import cycles');
    if (cycleNote) L.push('', `_${cycleNote}._`);
  } else {
    L.push(d.graph.supported ? 'None found in the files analysed.' : `Not analysed: ${d.graph.note}`);
  }
  L.push('');
  L.push('## Dead code');
  L.push('');
  if (!d.deadcode.length) {
    L.push('Not analysed: no supported language detected.');
  } else {
    for (const r of d.deadcode) {
      if (!r.available) {
        L.push(`- **${r.tool}** (${r.language}): not analysed. ${r.note}`);
      } else if (r.failed) {
        L.push(`- **${r.tool}** (${r.language}): ran but failed. ${r.note}`);
      } else if (r.tool === 'knip') {
        const s = r.summary;
        L.push(`- **knip** (JavaScript / TypeScript): ${s.unusedFiles} unused files, ${s.unusedExports} unused exports, ${s.unusedTypes} unused types, ${s.unusedDependencies} unused dependencies, ${s.unlistedDependencies} unlisted.`);
        if (r.unusedFileList && r.unusedFileList.length) {
          L.push(`  - unused files: ${r.unusedFileList.slice(0, 10).map((f) => '`' + f + '`').join(', ')}`);
          const knipFiles = moreNote(10, r.unusedFileList.length, 'unused files');
          if (knipFiles) L.push(`  - _${knipFiles}_`);
        }
        for (const it of r.items.slice(0, 8)) L.push(`  - \`${it.file}\`: ${it.unusedExports} unused exports, ${it.unusedTypes} unused types`);
        const knipItems = moreNote(8, r.items.length, 'files with unused exports');
        if (knipItems) L.push(`  - _${knipItems}_`);
      } else if (r.tool === 'vulture') {
        L.push(`- **vulture** (Python): ${r.summary.findings} findings at 80% confidence.`);
        for (const it of r.items.slice(0, 8)) L.push(`  - \`${it.file}:${it.line}\` ${it.kind}`);
        const vultureItems = moreNote(8, r.items.length, 'findings');
        if (vultureItems) L.push(`  - _${vultureItems}_`);
      } else {
        L.push(`- **${r.tool}** (${r.language}): ${r.summary.findings} findings.`);
        for (const it of r.items.slice(0, 8)) L.push(`  - \`${it.raw}\``);
        const rawItems = moreNote(8, r.items.length, 'findings');
        if (rawItems) L.push(`  - _${rawItems}_`);
      }
    }
  }
  L.push('');
  if (d.comparison) {
    L.push('## Compared with the baseline');
    L.push('');
    L.push(`Baseline: ${d.comparison.baselineGeneratedAt || 'unknown date'}`);
    L.push('');
    if (d.comparison.added.length) L.push(`- New in hotspots: ${d.comparison.added.map((f) => '`' + f + '`').join(', ')}`);
    if (d.comparison.removed.length) L.push(`- Dropped out: ${d.comparison.removed.map((f) => '`' + f + '`').join(', ')}`);
    for (const r of d.comparison.risen) L.push(`- Got riskier: \`${r.path}\` ${r.from} -> ${r.to} (+${r.delta})`);
    for (const r of d.comparison.fallen) L.push(`- Improved: \`${r.path}\` ${r.from} -> ${r.to} (${r.delta})`);
    if (!d.comparison.added.length && !d.comparison.removed.length && !d.comparison.risen.length && !d.comparison.fallen.length) L.push('- No meaningful change.');
    L.push('');
  }
  L.push('## How to read this, and what it does not do');
  L.push('');
  for (const l of d.limitations) L.push(`- ${l}`);
  L.push('');
  if (d.producedBy) {
    L.push(`Generated by wiserisk, a ${d.producedBy.name} tool - ${d.producedBy.site} - ${d.producedBy.org}`);
    L.push('');
  }
  return L.join('\n');
}

export function renderHtml(d) {
  const h = [];
  const p = d.project;
  h.push('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">');
  h.push(`<title>wiserisk - ${esc(p.name)}</title><style>
  :root{--ink:#111418;--muted:#5b6572;--line:#e3e7ec;--bg:#fbfbfa;--card:#fff;--accent:#0f5c4d;--warn:#a3371f}
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
  .wrap{max-width:1080px;margin:0 auto;padding:40px 28px 64px}
  header{border-bottom:1px solid var(--line);padding-bottom:18px;margin-bottom:26px}
  .kicker{font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}
  h1{font-size:30px;margin:6px 0 6px;letter-spacing:-.02em}
  .sub{color:var(--muted);font-size:13px}
  .lead{font-size:17px;margin:22px 0 30px;max-width:820px}
  h2{font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin:34px 0 12px;font-weight:600}
  .cards{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
  .card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px 16px}
  .card b{display:block;font-size:22px;letter-spacing:-.01em}
  .card span{font-size:12px;color:var(--muted)}
  table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--line);border-radius:10px;overflow:hidden;font-size:13.5px}
  th{text-align:left;font-weight:600;color:var(--muted);font-size:11.5px;letter-spacing:.06em;text-transform:uppercase;padding:10px 12px;border-bottom:1px solid var(--line);background:#f6f7f6}
  td{padding:9px 12px;border-bottom:1px solid #eef0f2;vertical-align:top}
  tr:last-child td{border-bottom:none}
  td.num,th.num{text-align:right;font-variant-numeric:tabular-nums}
  code{font:12.5px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;background:#f2f4f3;padding:1px 5px;border-radius:4px}
  .score{font-weight:600}
  .bar{height:5px;background:#eef1ef;border-radius:3px;margin-top:5px;overflow:hidden}
  .bar i{display:block;height:100%;background:var(--accent)}
  .no{color:var(--warn);font-weight:600}
  ul{margin:8px 0 0;padding-left:20px}
  li{margin:4px 0}
  .two{display:grid;grid-template-columns:1fr 1.35fr;gap:26px}
  .two>div{min-width:0}
  .two table{table-layout:fixed}
  .two table td:first-child,.two table th:first-child{width:62%}
  td,th{overflow-wrap:anywhere}
  code.cmd{display:block;background:none;padding:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .note{font-size:12.5px;color:var(--muted)}
  .tag{display:inline-block;font-size:11px;padding:1px 7px;border-radius:20px;background:#eef3f1;color:var(--accent);margin-right:6px}
  footer{margin-top:40px;border-top:1px solid var(--line);padding-top:14px;font-size:12px;color:var(--muted)}
  .sig{margin-top:14px;padding-top:10px;border-top:1px solid #eef0f2;color:var(--muted)}
  .sig a{color:var(--muted);text-decoration:none;border-bottom:1px solid #dfe4e1}
  .sig a:hover{color:var(--accent);border-bottom-color:var(--accent)}
  </style></head><body><div class="wrap">`);
  h.push(`<header><div class="kicker">wiserisk v${esc(d.tool.version)} &middot; project risk report</div><h1>${esc(p.name)}</h1>`);
  h.push(`<div class="sub">Generated ${esc(d.generatedAt)} &middot; ${esc(d.summary.codeFiles)} code files &middot; ${esc(fmt(d.summary.codeLines))} lines &middot; ${esc(fmt(d.summary.commitsAnalysed))} commits${p.head ? ' &middot; HEAD ' + esc(p.head.sha.slice(0, 8)) : ''}</div></header>`);

  const top = d.hotspots.slice(0, 3);
  if (top.length) {
    h.push(`<p class="lead">The riskiest places to touch are ${top.map((t) => '<code>' + esc(t.path) + '</code>').join(', ')}, ranked by how often they change multiplied by how complex they are.</p>`);
  }
  h.push('<h2>Numbers</h2><div class="cards">');
  h.push(`<div class="card"><b>${esc(fmt(d.summary.codeFiles))}</b><span>code files</span></div>`);
  h.push(`<div class="card"><b>${esc(fmt(d.summary.codeLines))}</b><span>lines of code</span></div>`);
  h.push(`<div class="card"><b>${esc(String(d.cycles.length))}</b><span>import cycle${d.cycles.length === 1 ? '' : 's'}</span></div>`);
  h.push(`<div class="card"><b>${esc(fmt(d.brief.tests.files))}</b><span>test files</span></div>`);
  h.push('</div>');

  h.push('<h2>Top hotspots</h2><table><thead><tr><th class="num">#</th><th>File</th><th class="num">Score</th><th class="num">Commits</th><th class="num">Authors</th><th class="num">Complexity</th><th class="num">Lines</th><th>Tests</th><th>Last change</th></tr></thead><tbody>');
  const maxScore = Math.max(1, ...d.hotspots.slice(0, d.topN).map((x) => x.score));
  d.hotspots.slice(0, d.topN).forEach((x, i) => {
    h.push(`<tr><td class="num">${i + 1}</td><td><code>${esc(x.path)}</code><div class="bar"><i style="width:${Math.round((x.score / maxScore) * 100)}%"></i></div></td>`);
    h.push(`<td class="num score">${x.score}</td><td class="num">${x.commits}</td><td class="num">${x.authors}</td><td class="num">${x.complexity}</td><td class="num">${esc(fmt(x.lines))}</td><td>${x.hasTests ? 'yes' : '<span class="no">no</span>'}</td><td>${esc(day(x.lastChange))}</td></tr>`);
  });
  h.push('</tbody></table>');
  if (d.hotspots.length > d.topN) {
    h.push(`<p class="note">Showing the top ${d.topN} of ${d.hotspots.length} files. Raise <code>--top</code> to see more; every file is ranked in wiserisk.json.</p>`);
  }

  if (d.complexity && d.complexity.functions.length) {
    h.push('<h2>Most complex functions</h2><table><thead><tr><th>Function</th><th>File</th><th class="num">Line</th><th class="num">Complexity</th></tr></thead><tbody>');
    for (const f of d.complexity.functions) {
      h.push(`<tr><td><code>${esc(f.name)}</code></td><td><code>${esc(f.path)}</code></td><td class="num">${f.line}</td><td class="num">${f.complexity}</td></tr>`);
    }
    h.push('</tbody></table>');
  }

  h.push('<h2>Entry points</h2>');
  if (d.brief.entryPoints.length) {
    h.push('<ul>');
    for (const e of d.brief.entryPoints) h.push(`<li>${e.file === '-' ? esc(e.why) : '<code>' + esc(e.file) + '</code> - ' + esc(e.why)}</li>`);
    h.push('</ul>');
  } else h.push('<p class="note">none detected</p>');

  h.push('<div class="two">');
  h.push('<div><h2>Languages</h2><table><thead><tr><th>Language</th><th class="num">Files</th><th class="num">Lines</th></tr></thead><tbody>');
  for (const l of d.languages.slice(0, 8)) h.push(`<tr><td>${esc(l.lang)}</td><td class="num">${esc(fmt(l.files))}</td><td class="num">${esc(fmt(l.lines))}</td></tr>`);
  h.push('</tbody></table>');
  const langNote = moreNote(8, d.languages.length, 'languages');
  if (langNote) h.push(`<p class="note">${esc(langNote)}</p>`);
  h.push('</div>');
  h.push('<div><h2>Build and test commands</h2><table><thead><tr><th>Command</th><th>Source</th></tr></thead><tbody>');
  for (const c of d.brief.commands.slice(0, 8)) { const cmd = c.command.length > 58 ? c.command.slice(0, 57) + '\u2026' : c.command; h.push(`<tr><td><code class="cmd">${esc(cmd)}</code></td><td class="note">${esc(c.source)}</td></tr>`); }
  if (!d.brief.commands.length) h.push('<tr><td colspan="2" class="note">none detected</td></tr>');
  h.push('</tbody></table>');
  const cmdNote = moreNote(8, d.brief.commands.length, 'commands');
  if (cmdNote) h.push(`<p class="note">${esc(cmdNote)}</p>`);
  h.push('</div></div>');

  h.push('<h2>Risk signals</h2>');
  if (d.risks.length) {
    h.push('<ul>');
    for (const r of d.risks) h.push(`<li><span class="tag">${esc(r.kind)}</span><code>${esc(r.file)}</code> - ${esc(r.detail)}</li>`);
    h.push('</ul>');
  } else h.push('<p class="note">none</p>');

  h.push('<h2>Import cycles</h2>');
  if (d.cycles.length) {
    h.push('<ul>');
    for (const c of d.cycles.slice(0, 6)) h.push(`<li>${c.map((f) => '<code>' + esc(f) + '</code>').join(' &rarr; ')}</li>`);
    h.push('</ul>');
    const cycleNote = moreNote(6, d.cycles.length, 'import cycles');
    if (cycleNote) h.push(`<p class="note">${esc(cycleNote)}</p>`);
  } else h.push(`<p class="note">${d.graph.supported ? 'None found in the files analysed.' : esc('Not analysed: ' + d.graph.note)}</p>`);

  h.push('<h2>Dead code</h2><ul>');
  for (const r of d.deadcode) {
    if (!r.available) h.push(`<li><b>${esc(r.tool)}</b> (${esc(r.language)}): not analysed. <span class="note">${esc(r.note)}</span></li>`);
    else if (r.failed) h.push(`<li><b>${esc(r.tool)}</b> (${esc(r.language)}): failed. <span class="note">${esc(r.note)}</span></li>`);
    else if (r.tool === 'knip') {
      h.push(`<li><b>knip</b>: ${r.summary.unusedFiles} unused files, ${r.summary.unusedExports} unused exports, ${r.summary.unusedTypes} unused types, ${r.summary.unusedDependencies} unused deps`);
      if (r.unusedFileList && r.unusedFileList.length) {
        h.push(` <span class="note">(${r.unusedFileList.slice(0, 6).map(esc).join(', ')})</span>`);
        const knipNote = moreNote(6, r.unusedFileList.length, 'unused files');
        if (knipNote) h.push(` <span class="note">${esc(knipNote)}</span>`);
      }
      h.push('</li>');
    }
    else if (r.tool === 'vulture') h.push(`<li><b>vulture</b>: ${r.summary.findings} findings at 80% confidence</li>`);
    else h.push(`<li><b>${esc(r.tool)}</b>: ${r.summary.findings} findings</li>`);
  }
  if (!d.deadcode.length) h.push('<li>not analysed: no supported language detected</li>');
  h.push('</ul>');

  h.push('<footer>');
  for (const l of d.limitations) h.push(`<div>${esc(l)}</div>`);
  if (d.producedBy) {
    const pb = d.producedBy;
    const bare = (u) => esc(String(u).replace(/^https?:\/\//, ''));
    h.push(`<div class="sig">Generated by wiserisk, a <b>${esc(pb.name)}</b> tool &middot; <a href="${esc(pb.site)}">${bare(pb.site)}</a> &middot; <a href="${esc(pb.org)}">${bare(pb.org)}</a></div>`);
  }
  h.push('</footer></div></body></html>');
  return h.join('\n');
}
