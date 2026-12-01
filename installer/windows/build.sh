#!/usr/bin/env bash
# PLAN-011 — build DGSports-Standalone-Setup-<version>.exe on macOS (or Linux).
#
#   installer/windows/build.sh            # build everything → installer/windows/out/
#   installer/windows/build.sh --stage    # stop before makensis (inspect stage/)
#
# Needs: node + npm (front/ and back/ dependencies installed or installable), unzip,
# shasum, curl, and NSIS's makensis (macOS: brew install makensis).
#
# 1. front: vite build with the standalone settings (same-origin API) → stage/app/back/web
# 2. back ("dist-server"): server, scripts, database + production node_modules for Windows x64
#    (argon2 and sharp's win32-x64 binaries checked)
# 3. edge: src + package.json (no dependencies)
# 4. node.exe, ffmpeg.exe/ffprobe.exe, WinSW — pinned, downloaded once to cache/, SHA-256 checked
# 5. makensis installer.nsi → out/DGSports-Standalone-Setup-<version>.exe
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
STAGE="$HERE/stage"
APP="$STAGE/app"
CACHE="$HERE/cache"
OUT="$HERE/out"

NODE_VERSION="22.23.5"
NODE_ZIP="node-v${NODE_VERSION}-win-x64.zip"
NODE_URL="https://nodejs.org/dist/v${NODE_VERSION}/${NODE_ZIP}"
FFMPEG_ZIP="ffmpeg-9.1-essentials_build.zip"
FFMPEG_URL="https://www.gyan.dev/ffmpeg/builds/packages/${FFMPEG_ZIP}"
WINSW_EXE="WinSW-x64.exe"
WINSW_URL="https://github.com/winsw/winsw/releases/download/v2.12.0/${WINSW_EXE}"

STAGE_ONLY=0
[[ "${1:-}" == "--stage" ]] && STAGE_ONLY=1

say() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
die() { printf '\033[31m!! %s\033[0m\n' "$*" >&2; exit 1; }

for tool in node npm unzip shasum curl rsync; do
  command -v "$tool" >/dev/null || die "$tool is missing"
done
if [[ $STAGE_ONLY -eq 0 ]]; then
  command -v makensis >/dev/null || die "makensis is missing (macOS: brew install makensis)"
fi

VERSION="$(node -p "require('$ROOT/back/package.json').version")"
say "DGSports Standalone $VERSION"

# ── downloads (pinned, checked) ─────────────────────────────────────────────
fetch() { # <file> <url>
  local file="$1" url="$2"
  mkdir -p "$CACHE"
  if [[ ! -f "$CACHE/$file" ]]; then
    echo "downloading $file"
    curl -fSL --retry 3 -o "$CACHE/$file.part" "$url"
    mv "$CACHE/$file.part" "$CACHE/$file"
  fi
  local want got
  want="$(awk -v f="$file" '$2 == f { print $1 }' "$HERE/SHA256SUMS")"
  [[ -n "$want" ]] || die "no checksum for $file in SHA256SUMS"
  got="$(shasum -a 256 "$CACHE/$file" | awk '{ print $1 }')"
  if [[ "$got" != "$want" ]]; then
    rm -f "$CACHE/$file"
    die "$file checksum mismatch (got $got) — deleted; run again"
  fi
  echo "ok  $file"
}
say "Runtimes"
fetch "$NODE_ZIP" "$NODE_URL"
fetch "$FFMPEG_ZIP" "$FFMPEG_URL"
fetch "$WINSW_EXE" "$WINSW_URL"

rm -rf "$STAGE"
mkdir -p "$APP"/{node,ffmpeg,back,edge,tools,services}

# ── front → back/web ────────────────────────────────────────────────────────
say "Website (front/)"
(
  cd "$ROOT/front"
  [[ -d node_modules ]] || npm ci
  # Vite: variables already in the environment beat front/.env (a developer's local settings)
  VITE_API_URL="" VITE_SOCKET_URL="" VITE_PLAYER_APP_URL="" VITE_APP_NAME="DGSports" \
    VITE_STORE_KEY="dgsports" VITE_APP_ENV="production" VITE_SENTRY_DSN="" \
    npx vite build --outDir "$APP/back/web" --emptyOutDir
)
[[ -f "$APP/back/web/index.html" ]] || die "the website build has no index.html"
# Source maps would publish the website's source to anyone on the venue network
find "$APP/back/web" -name "*.map" -delete

# ── back ("dist-server") ────────────────────────────────────────────────────
say "API (back/) for Windows x64"
rsync -a --exclude '.DS_Store' "$ROOT/back/server" "$ROOT/back/scripts" "$ROOT/back/database" "$APP/back/"
cp "$ROOT/back/package.json" "$ROOT/back/package-lock.json" "$ROOT/back/.env.example" "$APP/back/"
(
  cd "$APP/back"
  # Windows binaries for argon2 / sharp; their install scripts are for the build machine — skip
  npm ci --omit=dev --os=win32 --cpu=x64 --ignore-scripts --no-audit --no-fund
)
[[ -d "$APP/back/node_modules/argon2/prebuilds/win32-x64" ]] || die "argon2 has no win32-x64 prebuild"
[[ -d "$APP/back/node_modules/@img/sharp-win32-x64" ]] || die "@img/sharp-win32-x64 is missing"
NEED="$(node -p "require('$ROOT/back/package.json').engines.node")"
node -e "
  const [want, have] = [process.argv[1].replace(/[^0-9.]/g, ''), process.argv[2]].map((v) => v.split('.').map(Number));
  const ok = have[0] > want[0] || (have[0] === want[0] && (have[1] > want[1] || (have[1] === want[1] && (have[2] || 0) >= (want[2] || 0))));
  if (!ok) { console.error('node ' + process.argv[2] + ' is older than back/ needs (' + process.argv[1] + ')'); process.exit(1); }
" "$NEED" "$NODE_VERSION"

# ── edge ────────────────────────────────────────────────────────────────────
say "Recorder box (edge/)"
rsync -a --exclude '.DS_Store' "$ROOT/edge/src" "$APP/edge/"
cp "$ROOT/edge/package.json" "$ROOT/edge/.env.example" "$APP/edge/"

# ── runtimes, tools, services ───────────────────────────────────────────────
say "node.exe, ffmpeg, services"
unzip -q -j -o "$CACHE/$NODE_ZIP" "node-v${NODE_VERSION}-win-x64/node.exe" "node-v${NODE_VERSION}-win-x64/LICENSE" -d "$APP/node"
FF_DIR="${FFMPEG_ZIP%.zip}"
unzip -q -j -o "$CACHE/$FFMPEG_ZIP" "$FF_DIR/bin/ffmpeg.exe" "$FF_DIR/bin/ffprobe.exe" "$FF_DIR/LICENSE" -d "$APP/ffmpeg"
cp "$HERE/configure.mjs" "$APP/tools/"
for svc in DGSports-API DGSports-Recorder; do
  cp "$CACHE/$WINSW_EXE" "$APP/services/$svc.exe"
  cp "$HERE/winsw/$svc.xml" "$APP/services/$svc.xml"
done
cp "$HERE/LICENSE.txt" "$STAGE/LICENSE.txt"

du -sh "$APP"/* | sed 's|'"$APP"'/|  |'

if [[ $STAGE_ONLY -eq 1 ]]; then
  say "Staged in $STAGE (makensis skipped)"
  exit 0
fi

# ── installer ───────────────────────────────────────────────────────────────
say "Installer"
mkdir -p "$OUT"
EXE="$OUT/DGSports-Standalone-Setup-$VERSION.exe"
makensis -V2 -DVERSION="$VERSION" -DSTAGE="$STAGE" -DOUTFILE="$EXE" "$HERE/installer.nsi"
ls -lh "$EXE"
shasum -a 256 "$EXE"
say "Done: $EXE"
