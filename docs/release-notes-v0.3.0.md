The import graph now follows path aliases, which is where most modern projects put their imports.

## What changed

- `compilerOptions.paths` and `baseUrl` from tsconfig.json or jsconfig.json are resolved, including through a relative `extends` chain. Each config stays anchored to the directory that declares it, the way TypeScript resolves it.
- Each file is resolved against the nearest config above it, then each ancestor, so a monorepo's per-app and per-package configs count instead of only the repo root.
- Bundler aliases (webpack, babel), package `exports` maps and dynamic requires are still not resolved, and the report says so.

## What it changes in practice

On twentyhq/twenty, a repo whose server package imports everything as `src/engine/...`, the graph goes from 8,583 import edges to 78,226, and the cycle count from 4 to 37. The largest cycle spans 335 files.

That was checked for the obvious artefact: no `index.ts` participates in either of the two largest cycles, and rebuilding the graph with every import through a barrel expanded to its real targets leaves both cycles exactly as they were. They are real dependencies between entity classes that point at each other.

On the other repos measured: formbricks 8,208 to 8,744 edges, trpc 1,603 to 2,822, react-hook-form 738 to 857, excalidraw unchanged (it has only `baseUrl: "."`). On those four no cycle, risk signal or hotspot ranking moved.

## What it does not change

Speed is the same as 0.2.0: this is a graph change, not a parse of more files. Projects with no tsconfig paths behave exactly as before.
