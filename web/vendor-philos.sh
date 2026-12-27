#!/usr/bin/env bash
# Philos's styles, exactly as the app serves them (2026-12-27): the app's compiled stylesheet (globals, n.css, the
# stages, philos.css, ...) and the font files it names, copied into static/ so the Blood frontend's Philos is drawn by
# the same rules. Run with the app's dev server up (npm run dev in apps/web, port 3141) whenever the app's styles change.
set -euo pipefail
APP="${APP:-http://localhost:3141}"
HERE="$(cd "$(dirname "$0")" && pwd)/static"
page="$(curl -s "$APP/")"
css="$(printf '%s' "$page" | grep -o '/_next/static/chunks/[^"]*\.css' | head -1)"
[ -n "$css" ] || { echo "no stylesheet found at $APP" >&2; exit 1; }
curl -s "$APP$css" -o "$HERE/philos-app.css.tmp"
# the fonts: every woff2 the sheet names, flattened into static/ (the server serves plain names only)
for f in $(grep -o 'url("../media/[^"]*\.woff2")' "$HERE/philos-app.css.tmp" | sed 's/url("..\/media\///; s/")//' | sort -u); do
  [ -f "$HERE/$f" ] || curl -s "$APP/_next/static/media/$f" -o "$HERE/$f"
done
# woff2 only: the woff and ttf fallbacks are dropped; the source-map comment too
python - "$HERE/philos-app.css.tmp" "$HERE/philos-app.css" <<'PY'
import re, sys
s = open(sys.argv[1], encoding="utf-8").read()
s = re.sub(r'url\("\.\./media/([^"]*\.woff2)"\)', r'url("/static/\1")', s)
s = re.sub(r', *url\("\.\./media/[^"]*\.(woff|ttf)"\) format\("(woff|truetype)"\)', '', s)
s = re.sub(r'/\*# sourceMappingURL=[^*]*\*/', '', s)
open(sys.argv[2], "w", encoding="utf-8").write(s)
PY
rm -f "$HERE/philos-app.css.tmp"
echo "philos-app.css: $(wc -c < "$HERE/philos-app.css") bytes, $(ls "$HERE"/*.woff2 | wc -l) font files"
