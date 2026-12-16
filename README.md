# wiserisk

**Find the files most likely to break, before they do.**

wiserisk reads a git repository and ranks every file by the two things that predict defects: how often it changes, and how hard it is to follow. One command, one report. Deterministic, offline, no LLM, no API keys, no account.

| [pallets/flask](https://github.com/pallets/flask) | [expressjs/express](https://github.com/expressjs/express) |
| --- | --- |
| ![wiserisk 0.3.0 report for pallets/flask](docs/screenshot.png) | ![wiserisk 0.3.0 report for expressjs/express](docs/express.png) |

The same report, run on two public repositories: flask in Python, express in JavaScript. These are reports wiserisk produced about those projects, not about this one, and every number in them comes from wiserisk 0.3.0.

## What it answers

- Where do I start in a codebase I did not write?
- Which files deserve care when I change them?
- What does this project do, and how do you run its tests?
- Is the structure tangled? (import cycles)
- What is dead? (through knip, vulture or deadcode, when they are installed)

It is not a linter, a security scanner or an AI assistant. It produces a report you can read in two minutes and act on the same day.

## Quick start

Node 18 or newer. No dependencies.

```bash
npx wiserisk .
```

That writes `.wiserisk/report.md` and `.wiserisk/wiserisk.json`.

```bash
npx wiserisk . --html --agents --top 30
```

`--html` adds a styled report page, `--agents` adds a short `AGENTS.md` brief an AI coding agent can read before touching the code.

## Example

Real output on [pallets/flask](https://github.com/pallets/flask), 3,832 commits, from wiserisk 0.3.0:

```
$ npx wiserisk .
wiserisk 0.3.0 - flask (/path/to/flask)
80 code files, 14.1k lines, 3832 commits, 1 import cycles
top hotspots:
  1. src/flask/app.py  score 100  (140 commits, complexity 129)
  2. src/flask/cli.py  score 69.4  (68 commits, complexity 128)
  3. tests/test_basic.py  score 45.3  (137 commits, complexity 27)
  most complex function: register in src/flask/sansio/blueprints.py:273 (23)
```

![wiserisk scrolling through a real report](docs/demo.gif)

## How the ranking works

```
score = sqrt(churn_norm x complexity_norm) x 100
```

- **churn** - commits touching the file, distinct authors, recency.
- **complexity** - branch points per file, read from a real syntax tree: the Python `ast` module for Python, the project's own TypeScript compiler for JavaScript and TypeScript (TypeScript 5 and 6 through the classic API, TypeScript 7 through `typescript/unstable/ast`). A file scores the total across its functions, so splitting one hard function into five easy ones lowers the number the way it should. Keyword lookalikes in strings, comments and regexes do not count.

Both are normalised against the repository's own maximum. A score of 100 means "the worst file here on both axes". Scores compare files inside one repository, never across repositories.

## What you get

| Output | What is in it |
| --- | --- |
| `report.md` | The report: brief, hotspots, risk signals, cycles, dead code |
| `wiserisk.json` | The same data, for scripts, diffs and `--baseline` |
| `report.html` | A styled page, with `--html` |
| `AGENTS.md` | A short factual brief for AI coding agents, with `--agents` |

The report has six parts:

1. **Project brief** - languages, entry points, build and test commands, module layout, test file count. Read from the repository, not written by a model. Entry points come from what the project declares: `package.json` fields, the script tag in an `index.html`, a Vite config's `root` and rollup `input`, a Dockerfile or Procfile command, and only then a conventional file name.
2. **Hotspots** - every file ranked by churn times complexity, with commits, authors, last change, and whether a test file with a matching name exists.
3. **Most complex functions** - the ten hardest functions in the project with file and line, so a hotspot row leads somewhere you can open and read.
4. **Risk signals** - hotspots with no matching test file, files over 800 lines, hotspots inside an import cycle.
5. **Import cycles** - strongly connected components in the import graph, for JavaScript/TypeScript and Python. `import type` and `if TYPE_CHECKING:` imports are ignored, because they vanish at runtime.
6. **Dead code** - a summary from knip (JS/TS), vulture (Python) or deadcode (Go). When the tool is not installed, the report says *not analysed* instead of guessing.

## Options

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
  --no-signature        leave the producer line off the report
  --quiet               only print the output paths
```

Every report ends with one quiet line saying who produced it: `Generated by wiserisk, a WiseSyntax Dev tool` with the site and the GitHub org. It is about the tool, never about the project being analysed, and `--no-signature` removes it from the markdown, the HTML and the JSON.

Exit code is 0 when the report was written, 1 on error.

## Tracking drift

Same repository plus same history gives the same numbers, so a diff means the code changed, not that the tool did. Keep the JSON and compare:

```bash
wiserisk . --baseline .wiserisk/baseline.json --json .wiserisk/current.json
```

The report then gains a "Compared with the baseline" section: files that got riskier, files that improved, files that entered or left the hotspot list.

In CI, the one setting that matters is a full clone. A shallow checkout flattens every churn score:

```yaml
- uses: actions/checkout@v4
  with:
    fetch-depth: 0
```

## Languages

| Language | Churn | Complexity | Import graph | Dead code |
| --- | --- | --- | --- | --- |
| JavaScript / TypeScript | yes | yes | yes (relative imports, including TS `.js` to `.ts`) | knip |
| Python | yes | yes | yes (module imports, `TYPE_CHECKING` ignored) | vulture |
| Go | yes | yes | no | deadcode |
| Everything else | yes | rough, language-agnostic | no | no |

Anything not covered is reported as not analysed. The tool does not guess.

## Limits

- **Complexity needs a parser.** Python is read with the standard library, JavaScript and TypeScript with the project's own installed TypeScript. TypeScript 5 and 6 are read through the classic compiler API; TypeScript 7 moved that API to `typescript/unstable/*`, so wiserisk loads the classic one when it is there and otherwise reads the tree through `typescript/unstable/ast`. On a 222-file TypeScript 7 project both routes produce the same ranking, file for file.
- **A fallback is named, never silent.** When TypeScript is installed but cannot be used, its JS/TS files fall back to a keyword count and the report says why, in the compiler's own terms: `typescript 7.0.2 is installed but exposes no compiler API wiserisk can read: the package root exports only the version string (7.0.2); typescript/unstable/ast is not available (...)`. Use complexity to rank files against each other, not as an absolute score.
- **Nothing in the report is cut silently.** Risk signals are listed in full in both the Markdown and the HTML report. The sections that are capped (cycles, languages, commands, dead-code findings, the hotspot table) say how many items are left in `wiserisk.json`.
- **Churn counts commits touching a file** inside the analysed window. A renamed file is counted under its current name. The default window is the last 5,000 commits.
- **The import graph** resolves relative imports in JS/TS, `paths` and `baseUrl` aliases from the nearest `tsconfig.json` or `jsconfig.json` above each file, including through `extends`, and module imports in Python. Bundler aliases (webpack, babel), package `exports` maps and dynamic requires are not resolved, so a missing edge is not proof of no dependency.
- **Dead code depends on external tools** being installed in the project. Without them that section says not analysed.
- **Tests are detected by file name and folder convention.** "no test file with a matching name" does not mean the code is untested.
- **Python cycles can be intentional.** Frameworks often break import cycles with lazy imports at runtime; a cycle in the report is a fact about the import statements, not automatically a bug.

## Why not just use knip or dependency-cruiser?

Use them too. They are excellent at what they do, and wiserisk calls knip rather than reimplementing it. What they do not produce is the churn-times-complexity ranking with a brief on top, in one deterministic report, offline. That is the gap this fills.

## Development

```bash
git clone https://github.com/WiseSyntax-Dev/wiserisk
cd wiserisk
npm test        # 34 tests, node:test, no dependencies
node bin/wiserisk.js . --html
```

`scripts/demo.sh` regenerates every demo artifact from scratch: it clones three public repositories, runs the tool on them, renders the screenshots and rebuilds the source tarball.

## Licence

MIT. See [LICENSE](LICENSE).
