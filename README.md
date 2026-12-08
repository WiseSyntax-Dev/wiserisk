# wiserisk

A project risk report for any git repository: which files are most likely to break, why, and where to look first.

One command, one report, one JSON file. Deterministic, offline, no LLM, no API keys, no server.

```bash
npx wiserisk .            # writes .wiserisk/report.md and .wiserisk/wiserisk.json
wiserisk . --html --agents --top 30
```

## What it produces

- **Hotspots.** Every file ranked by git churn (how often it changes, how many people touch it) multiplied by complexity. Files that change often and are hard to read are where defects concentrate.
- **Project brief.** Languages, entry points, build and test commands, module layout. Detected from the repo, not written by a model.
- **Structure risks.** Import cycles across files, for JavaScript/TypeScript and Python.
- **Risk signals.** Hotspots with no matching test file, very large files, hotspots that sit in a cycle.
- **Dead-code summary.** Runs knip (JS/TS), vulture (Python) or deadcode (Go) when they are installed in the project. When a tool is missing the report says "not analysed" instead of guessing.
- **AGENTS.md brief** (`--agents`). A short, factual project brief an AI coding agent can read before touching the code.

## Why it is different

Dead-code detection and dependency graphs already have excellent tools (knip, dependency-cruiser, madge, vulture). wiserisk does not re-implement them. It adds the layer they do not provide: churn against complexity, ranked, with a brief on top, in one deterministic report that runs offline.

## Install

```bash
npm i -g wiserisk        # or: npx wiserisk
```

Node 18 or newer. No runtime dependencies.

## Usage

```
wiserisk [path] [options]

  path                  project directory (default: current directory)
  --out <dir>           output directory (default: .wiserisk)
  --json <file>         JSON report path (default: <out>/wiserisk.json)
  --md <file>           Markdown report path (default: <out>/report.md)
  --html                also write <out>/report.html
  --agents              also write <out>/AGENTS.md
  --top <n>             rows shown in the report (default 20)
  --max-commits <n>     how far back to read git history (default 5000)
  --baseline <file>     compare with a previous wiserisk.json
  --no-git              skip git history (complexity only)
  --quiet               only print output paths
```

## Tracking drift in CI

Run it on a schedule and keep the JSON. The next run with `--baseline` reports what got riskier:

```bash
wiserisk . --baseline .wiserisk/baseline.json --json .wiserisk/current.json
```

Same repository plus same history gives the same numbers, so a diff means the code changed, not that the tool did.

## Honest limits

- **Complexity is a decision-point count** (branch keywords and short-circuit operators) per file, not a parser-based cyclomatic number. Use it to rank files against each other, not as an absolute score.
- **Churn** counts commits touching a file inside the analysed window. A renamed file is counted under its current name.
- **The import graph** resolves relative imports in JS/TS and module imports in Python, ignoring `if TYPE_CHECKING:` blocks. Package aliases, path mappings and dynamic requires are not resolved, so a missing edge is not proof of no dependency.
- **Dead code** is delegated to knip, vulture or deadcode. Without them installed, that section says "not analysed".
- **Tests** are detected by file name and folder convention only. "no test file with a matching name" does not mean the code is untested.
- Languages beyond JS/TS, Python and Go get churn and a rough complexity number, but no import graph.

## Licence

MIT.
