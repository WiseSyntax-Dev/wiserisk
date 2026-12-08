# Changelog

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
