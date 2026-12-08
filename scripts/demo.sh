#!/usr/bin/env bash
# Rebuilds every demo artifact from the tool source. Nothing is published and no
# remote is touched: it clones three public repos, runs wiserisk on them, renders
# the screenshots, refreshes the sample reports and the source tarball.
#
#   ./scripts/demo.sh
#
# Override the workspace root with ROOT=/some/dir if you are not using /downloads.
set -euo pipefail

ROOT="${ROOT:-/downloads}"
SRC="$ROOT/wiserisk"
REPOS="$ROOT/repos"
OUT="$ROOT/out"
VERSION="$(node -p "require('$SRC/package.json').version")"

mkdir -p "$REPOS" "$OUT"

clone() {
  if [ -d "$REPOS/$1/.git" ]; then
    echo "have $1"
  else
    echo "clone $1"
    git clone --quiet "$2" "$REPOS/$1"
  fi
}

clone express https://github.com/expressjs/express.git
clone flask   https://github.com/pallets/flask.git
clone got     https://github.com/sindresorhus/got.git

for repo in express flask got; do
  echo "== wiserisk $repo"
  node "$SRC/bin/wiserisk.js" "$REPOS/$repo" --out "$OUT/$repo" --html --quiet
done

# The flask run also produces the AGENTS.md brief, so the sample shows that output too.
node "$SRC/bin/wiserisk.js" "$REPOS/flask" --out "$OUT/flask" --html --agents --quiet

if command -v google-chrome >/dev/null 2>&1; then
  for repo in express flask got; do
    google-chrome --headless=new --disable-gpu --no-sandbox --hide-scrollbars \
      --window-size=1500,3200 --screenshot="$OUT/$repo.png" "file://$OUT/$repo/report.html" >/dev/null 2>&1 || true
  done
else
  echo "google-chrome not found, skipping screenshots"
fi

cp "$OUT/flask/report.md" "$ROOT/wiserisk-sample-flask.md"
cp "$OUT/got/report.md"   "$ROOT/wiserisk-sample-got.md"
tar --exclude='node_modules' -czf "$ROOT/wiserisk-$VERSION.tar.gz" -C "$ROOT" wiserisk

echo
echo "artifacts:"
ls -la "$ROOT/wiserisk-sample-flask.md" "$ROOT/wiserisk-sample-got.md" "$ROOT/wiserisk-$VERSION.tar.gz"
[ -f "$OUT/flask.png" ] && ls -la "$OUT"/*.png
echo "reports: $OUT/{express,flask,got}/report.md"
