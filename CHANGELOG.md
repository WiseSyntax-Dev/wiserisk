# Changelog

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
