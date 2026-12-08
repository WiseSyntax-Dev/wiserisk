# Changelog

## 0.2.0 - unreleased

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
