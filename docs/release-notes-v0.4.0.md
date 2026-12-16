# wiserisk 0.4.0

Projects on TypeScript 7 are read from a syntax tree again.

## What changed

- TypeScript 7 moved its compiler API out of the package root. `require('typescript')` now returns a version string and nothing else, so the classic `createSourceFile` path that wiserisk used found no compiler and fell back to counting keywords. wiserisk now loads the classic API when it exists (TypeScript 5 and 6) and otherwise reads the tree through `typescript/unstable/ast` with the sync API's program.
- An installed but unusable TypeScript is now described accurately instead of being reported as missing.
- Vite projects get their entry points: `index.html` script tags, `root` and rollup `input` from `vite.config.*`, plus the `.tsx`/`.jsx`/`.js` conventional names.
- Risk signals are no longer cut at 25 (Markdown) and 10 (HTML) without notice. Every capped list now reports how many items are left in the JSON.

## What it changes in practice

On WiseBlueRoute, a 222-file TypeScript 7 application with 440 commits, the keyword fallback had ranked `src/i18n/en.ts` third with complexity 102 and score 46.6. Read from the syntax tree it is complexity 1 and score 3.9, 45th. Every file changed method, and the ranking now matches the same repository read with TypeScript 5.9.3 exactly: same order, same scores, same complexities, all 222 files.

The same run showed 36 risk signals. The Markdown report printed 25 of them and the HTML printed 10, with nothing to say the rest existed.

## What it does not change

TypeScript 5 and 6 projects produce the same numbers as 0.3.0. The import graph, the scoring formula and the CLI are untouched.
