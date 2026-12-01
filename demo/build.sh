#!/usr/bin/env bash
# Builds the self-contained browser demo into demo/dist:
#   index.html          landing page (phone + HR admin side by side)
#   admin/              web app built with VITE_DEMO=1 (API answered in the browser)
#   phone/              Expo web export served at /phone, with phone/demo-api.js
# Serve demo/dist from the root of any static host (e.g. `npx serve demo/dist`).
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=demo/dist
rm -rf "$OUT" && mkdir -p "$OUT"

(cd web && npm run build:demo)
cp -r web/dist-demo "$OUT/admin"

(cd mobile && EXPO_BASE_URL=/phone EXPO_PUBLIC_API_URL=/api/v1 npx expo export --platform web --output-dir "../$OUT/phone")
cp web/dist-demo-api/demo-api.js "$OUT/phone/demo-api.js"
python3 - "$OUT/phone/index.html" <<'PY'
import sys
p = sys.argv[1]
s = open(p, encoding='utf-8').read()
boot = ('<script>if (/\\/index\\.html$/.test(location.pathname)) history.replaceState(null, "", '
        'location.pathname.replace(/index\\.html$/, "") + location.search + location.hash);</script>\n'
        '<script src="/phone/demo-api.js"></script>\n')
s = s.replace('<script src="/phone/_expo', boot + '<script src="/phone/_expo', 1)
open(p, 'w', encoding='utf-8').write(s)
PY
# Non-ASCII text (Khmer) as HTML entities, so the page reads right whatever charset it is served with.
python3 - demo/index.html "$OUT/index.html" <<'PY'
import re, sys
src = open(sys.argv[1], encoding='utf-8').read()
parts = re.split(r'(<script>.*?</script>)', src, flags=re.S)
esc = lambda p, f: ''.join(c if ord(c) < 128 else f(c) for c in p)
out = ''.join(esc(p, lambda c: f'\\u{ord(c):04x}') if p.startswith('<script>') else esc(p, lambda c: f'&#x{ord(c):x};') for p in parts)
open(sys.argv[2], 'w', encoding='ascii').write(out)
PY
echo "Demo built in $OUT"
