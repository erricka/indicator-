#!/usr/bin/env bash
# Builds the self-contained browser demo into demo/dist:
#   index.html          landing page (phone + HR admin side by side)
#   admin/              web app built with VITE_DEMO=1 (API answered in the browser)
#   phone/              Expo web export with phone/demo-api.js; works from any folder
# Serve demo/dist from any static host or sub-folder (e.g. `npx serve demo/dist`).
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=demo/dist
rm -rf "$OUT" && mkdir -p "$OUT"

(cd web && npm run build:demo)
cp -r web/dist-demo "$OUT/admin"

# The phone app is exported with a placeholder base path that the page fills in
# at runtime from the folder it was loaded from, so it works on any static host,
# in any sub-folder, with no server rewrites.
(cd mobile && EXPO_DEMO=1 EXPO_BASE_URL=/__KHATT_BASE__ EXPO_PUBLIC_API_URL=/api/v1 npx expo export --platform web --output-dir "../$OUT/phone")
cp web/dist-demo-api/demo-api.js "$OUT/phone/demo-api.js"
python3 - "$OUT/phone" <<'PY'
import glob, os, re, sys
root = sys.argv[1]
P = '__KHATT_BASE__'
for js in glob.glob(os.path.join(root, '_expo/static/js/web/*.js')):
    s = open(js, encoding='utf-8').read()
    n = s.count(P)
    s = s.replace('\\"/' + P + '\\"', '\\"\\"')         # inside the embedded app manifest (a JSON string)
    s = s.replace('"/' + P + '/', 'globalThis.__KB__+"/')   # asset and chunk URLs
    s = s.replace('"/' + P + '"', 'globalThis.__KB__')      # the router's base path
    assert P not in s, f'unhandled base-path placeholder in {js}'
    if n:
        print(f'{os.path.basename(js)}: {n} base paths made relative')
    open(js, 'w', encoding='utf-8').write(s)

html = os.path.join(root, 'index.html')
s = open(html, encoding='utf-8').read()
s = s.replace('"/' + P + '/', '"./')
boot = ('<script>(function () {'
        ' var path = location.pathname.replace(/index\\.html$/, "");'
        ' globalThis.__KB__ = path.replace(/\\/$/, "");'
        ' if (path !== location.pathname) history.replaceState(null, "", path + location.search + location.hash);'
        ' })();</script>\n'
        '<script src="./demo-api.js"></script>\n')
s = s.replace('<script src="./_expo', boot + '<script src="./_expo', 1)
assert P not in s and 'demo-api.js' in s
open(html, 'w', encoding='utf-8').write(s)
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
