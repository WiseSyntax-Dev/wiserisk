# Changelog

## 0.4.0 - 2026-12-16

Projects on TypeScript 7 are read from a syntax tree again, Vite entry points are found, and no list in the report is cut without saying so.

- TypeScript 7 moved the compiler API out of the package root: `typescript` now exports the version string and nothing else, so `require('typescript')` no longer yields `createSourceFile`. wiserisk loads the classic API first and, when it is absent, reads the tree through `typescript/unstable/ast` and the sync API's program. TypeScript 5 and 6 are unaffected.
- Measured on a 222-file TypeScript 7 app (WiseBlueRoute, 440 commits): every file went from the keyword count back to a real cyclomatic count, and the resulting ranking is identical to the same repository read with TypeScript 5.9.3, all 222 files, not just the top of the list.
- The file that made the old fallback obvious, `src/i18n/en.ts`, was ranked #3 with complexity 102 and score 46.6 under the keyword count. It is now 45th with complexity 1 and score 3.9.
- When TypeScript is installed but unusable, the report no longer claims TypeScript is missing. It says what it found: `typescript 7.0.2 is installed but exposes no compiler API wiserisk can read: the package root exports only the version string (7.0.2), no compiler API; typescript/unstable/ast is not available (...)`.
- Entry points: `index.html` script tags, a Vite config's `root` and rollup `input`, and the `.tsx/.jsx/.js` conventional names are read. Structural evidence (a page's script tag, a bundler input, a `package.json` field) is listed before a file name that merely looks like an entry.
- Risk signals are printed in full in the Markdown and HTML report. They were cut at 25 and 10 with nothing said; a report on WiseBlueRoute hid 11 of its 36 signals in the Markdown and 26 in the HTML.
- Every other capped list now says how many items are left in `wiserisk.json`, and the hotspot table says when it is showing a slice of the ranking.
- The JSON gains `complexity.methods.typescript.api` and `.version` so a consumer can see which compiler API produced the numbers.
- 17 new tests (34 in total).

## 0.3.0 - 2026-12-08

The import graph now follows the path aliases projects actually use.

- `compilerOptions.paths` and `baseUrl` from tsconfig.json or jsconfig.json are resolved, including through a relative `extends` chain, with each config anchored to the directory that declares it.
- Each file is resolved against the nearest config above it and then each ancestor, so a monorepo's per-app configs count instead of only the repo root.
- Measured on twentyhq/twenty: 8,583 import edges become 78,226 and 4 cycles become 37, the largest spanning 335 files. The cycles were checked against barrel files: no `index.ts` participates in either of the two largest, and expanding imports through barrels leaves them unchanged.
- formbricks 8,208 -> 8,744 edges, trpc 1,603 -> 2,822, react-hook-form 738 -> 857, excalidraw unchanged. On those four no cycle, risk signal or ranking moved.
- Bundler aliases, package `exports` maps and dynamic requires stay unresolved, and the report still says so.

**If you ran an earlier version on a project that uses tsconfig paths, re-run it.** Those reports were undercounting import cycles: on twenty the graph now has nine times as many edges, and the old report said 4 cycles where the code has 37.

## 0.2.0 - 2026-12-08

Complexity is now read from a syntax tree instead of counted from keywords.

- Python files are parsed with the standard library `ast` module, JavaScript and TypeScript with the project's own TypeScript compiler. Nothing is bundled and there is still no runtime dependency.
- A file's complexity is the number of branch points across its functions, so keyword lookalikes in strings, comments and regexes no longer inflate it.
- New "Most complex functions" section: the ten hardest functions with file, line and complexity.
- Files no parser could read keep the old keyword count and are labelled `heuristic` in the JSON and in the report's limits, instead of being mixed in silently.
- Every report ends with one line naming who produced it (WiseSyntax Dev, wisesyntax.pages.dev, the GitHub org), linked in the HTML report. `--no-signature` removes it.
- Measured on express, flask and got: rankings agree closely with 0.1.0 (Spearman 0.92 to 0.99) where 0.1.0 was right, and it corrects files 0.1.0 over-rated from comments and strings.

## 0.1.0 - 2026-12-08

First release. One command, one report, no dependencies.

- Hotspots: every file ranked by git churn times complexity, with commits, authors, last change and test-file presence.
- Project brief: languages, entry points, build and test commands, layout, test count.
- Import cycles for JavaScript/TypeScript and Python, ignoring `import type` and `if TYPE_CHECKING:` blocks.
- Risk signals: hotspots without a matching test file, files over 800 lines, hotspots inside a cycle.
- Dead-code summary through knip, vulture or deadcode when installed; "not analysed" when not.
- `--baseline` to compare against a previous run and report what got riskier.
- `--html` report page and `--agents` brief for AI coding agents.
- Tested on express (JavaScript), flask (Python) and got (TypeScript).

Known limits are listed in the README and printed in every report. There is no AST-based complexity metric, no path-alias resolution, and no built-in dead-code engine.
