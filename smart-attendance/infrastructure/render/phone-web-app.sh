#!/bin/sh
# Lets people add the phone app's browser version (served at /app) to their home
# screen as an app: its own icon and name, opening full screen without browser bars.
# Usage: phone-web-app.sh <exported web folder> <app icon png>
set -eu
dist="$1"
cp "$2" "$dist/apple-touch-icon.png"
cat > "$dist/manifest.webmanifest" <<'JSON'
{
  "name": "KHCOLO Atten",
  "short_name": "KHCOLO Atten",
  "start_url": "/app/",
  "scope": "/app/",
  "display": "standalone",
  "background_color": "#F5F7FB",
  "theme_color": "#2B45F4",
  "icons": [{ "src": "/app/apple-touch-icon.png", "sizes": "1024x1024", "type": "image/png", "purpose": "any" }]
}
JSON
tags='<link rel="apple-touch-icon" href="/app/apple-touch-icon.png"/><link rel="manifest" href="/app/manifest.webmanifest"/><meta name="apple-mobile-web-app-capable" content="yes"/><meta name="mobile-web-app-capable" content="yes"/><meta name="apple-mobile-web-app-title" content="KHCOLO Atten"/><meta name="theme-color" content="#2B45F4"/>'
sed -i "s|</head>|${tags}</head>|" "$dist/index.html"
grep -q 'apple-touch-icon' "$dist/index.html"
