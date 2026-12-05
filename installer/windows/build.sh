#!/usr/bin/env bash
# PLAN-011 — build DiGiSports-Cam-Setup-<version>.exe on macOS, Linux or Windows (Git Bash).
#
#   installer/windows/build.sh            # build everything → installer/windows/out/
#   installer/windows/build.sh --stage    # stop before makensis (inspect stage/)
#
# Needs: node + npm (front/ and back/ dependencies installed or installable), curl, and NSIS's
# makensis — macOS: brew install makensis; Windows: install NSIS 3 (https://nsis.sourceforge.io,
# or winget install NSIS.NSIS); it's found in Program Files when it isn't on the PATH.
# On Windows, Git Bash is enough: unzip falls back to PowerShell, shasum to sha256sum.
#
# 1. front: vite build with the standalone settings (same-origin API) → stage/app/back/web
# 2. back ("dist-server"): server, scripts, database + production node_modules for Windows x64
#    (argon2 and sharp's win32-x64 binaries checked)
# 3. edge: src + package.json (no dependencies)
# 4. node.exe, ffmpeg.exe/ffprobe.exe, WinSW — pinned, downloaded once to cache/, SHA-256 checked
# 5. makensis installer.nsi → out/DiGiSports-Cam-Setup-<version>.exe
#
# Code signing (optional): with installer/windows/sign.env (copy sign.env.example) or SIGN_*
# variables, sign.sh signs DGSports.exe, the uninstaller and the setup .exe with jsign, so Windows
# names the publisher instead of "Unknown publisher". Without them the build is unsigned (a
# warning says so); SIGN=off forces that.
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

# A path the native tools understand: Git Bash's /c/dyna-cam → C:/dyna-cam (node.exe and
# makensis.exe don't read MSYS paths); unchanged on macOS / Linux
native() { if command -v cygpath >/dev/null; then cygpath -m "$1"; else printf '%s' "$1"; fi; }

for tool in node npm curl; do
  command -v "$tool" >/dev/null || die "$tool is missing"
done

# SHA-256 of a file: shasum (macOS) or sha256sum (Linux, Git Bash)
if command -v shasum >/dev/null; then
  sha256() { shasum -a 256 "$1" | awk '{ print $1 }'; }
elif command -v sha256sum >/dev/null; then
  sha256() { sha256sum "$1" | awk '{ print $1 }'; }
else
  die "shasum or sha256sum is missing"
fi

# Pull some files out of a zip, flattened, into a folder: unzip, else PowerShell (Windows)
unzip_files() { # <zip> <dest> <member>...
  local zip="$1" dest="$2"
  shift 2
  mkdir -p "$dest"
  if command -v unzip >/dev/null; then
    unzip -q -j -o "$zip" "$@" -d "$dest"
    return
  fi
  command -v powershell.exe >/dev/null || die "unzip is missing"
  local tmp
  tmp="$(mktemp -d)"
  powershell.exe -NoProfile -NonInteractive -Command \
    "Expand-Archive -LiteralPath '$(native "$zip")' -DestinationPath '$(native "$tmp")' -Force" ||
    die "couldn't unzip $zip"
  local member
  for member in "$@"; do
    cp "$tmp/$member" "$dest/" || die "$member isn't in $zip"
  done
  rm -rf "$tmp"
}

# Copy folders without macOS Finder clutter (no rsync on Git Bash)
copy_dirs() { # <dest> <src>...
  local dest="$1"
  shift
  mkdir -p "$dest"
  cp -R "$@" "$dest/"
  find "$dest" -name .DS_Store -delete
}

MAKENSIS=""
if [[ $STAGE_ONLY -eq 0 ]]; then
  if command -v makensis >/dev/null; then
    MAKENSIS="makensis"
  else
    for candidate in "/c/Program Files (x86)/NSIS/makensis.exe" "/c/Program Files/NSIS/makensis.exe"; do
      [[ -x "$candidate" ]] && MAKENSIS="$candidate" && break
    done
  fi
  [[ -n "$MAKENSIS" ]] ||
    die "makensis is missing (macOS: brew install makensis; Windows: install NSIS 3 — winget install NSIS.NSIS)"
fi

# ── code signing (sign.sh) ──────────────────────────────────────────────────
# On when SIGN_STORETYPE is set (environment or sign.env), unless SIGN=off (either place).
sign_setting() { # <key>: the environment's value, else sign.env's
  local key="$1"
  if [[ -n "${!key:-}" ]]; then printf '%s' "${!key}"; return; fi
  [[ -f "$HERE/sign.env" ]] || return 0
  local line value=""
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%$'\r'}"
    [[ "$line" =~ ^[[:space:]]*${key}=(.*)$ ]] || continue
    value="${BASH_REMATCH[1]}"
    # "quoted" / 'quoted' values are taken whole; otherwise a trailing " # comment" goes
    if [[ "$value" =~ ^\"([^\"]*)\"([[:space:]]+#.*)?[[:space:]]*$ || "$value" =~ ^\'([^\']*)\'([[:space:]]+#.*)?[[:space:]]*$ ]]; then
      value="${BASH_REMATCH[1]}"
    elif [[ "$value" =~ ^[[:space:]]*#.*$ ]]; then
      value=""
    elif [[ "$value" =~ ^(.*[^[:space:]])[[:space:]]+#.*$ ]]; then
      value="${BASH_REMATCH[1]}"
    fi
  done < "$HERE/sign.env"
  printf '%s' "$value"
}
SIGNING=0
if [[ $STAGE_ONLY -eq 0 && "$(sign_setting SIGN)" != "off" && -n "$(sign_setting SIGN_STORETYPE)" ]]; then
  SIGNING=1
  "$HERE/sign.sh" --check || die "code signing is set up but can't run — fix sign.env, or build unsigned with SIGN=off"
fi

VERSION="$(node -p "require('$(native "$ROOT")/back/package.json').version")"
say "DiGiSports Cam $VERSION"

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
  got="$(sha256 "$CACHE/$file")"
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
  # Install when missing or stale (a pull changed package-lock.json since the last install)
  if [[ ! -f node_modules/.package-lock.json || package-lock.json -nt node_modules/.package-lock.json ]]; then
    npm ci
  fi
  # Vite: variables already in the environment beat front/.env (a developer's local settings)
  VITE_API_URL="" VITE_SOCKET_URL="" VITE_PLAYER_APP_URL="" VITE_APP_NAME="DiGiSports Cam" \
    VITE_STORE_KEY="dgsports" VITE_APP_ENV="production" VITE_SENTRY_DSN="" \
    npx vite build --outDir "$(native "$APP/back/web")" --emptyOutDir
)
[[ -f "$APP/back/web/index.html" ]] || die "the website build has no index.html"
# Source maps would publish the website's source to anyone on the venue network
find "$APP/back/web" -name "*.map" -delete

# ── back ("dist-server") ────────────────────────────────────────────────────
say "API (back/) for Windows x64"
copy_dirs "$APP/back" "$ROOT/back/server" "$ROOT/back/scripts" "$ROOT/back/database"
# CR-053: .env.example.standalone is the template configure.mjs writes .env.standalone from
cp "$ROOT/back/package.json" "$ROOT/back/package-lock.json" "$ROOT/back/.env.example" \
  "$ROOT/back/.env.example.standalone" "$APP/back/"
(
  cd "$APP/back"
  # Windows binaries for argon2 / sharp; their install scripts are for the build machine — skip
  npm ci --omit=dev --os=win32 --cpu=x64 --ignore-scripts --no-audit --no-fund
)
[[ -d "$APP/back/node_modules/argon2/prebuilds/win32-x64" ]] || die "argon2 has no win32-x64 prebuild"
[[ -d "$APP/back/node_modules/@img/sharp-win32-x64" ]] || die "@img/sharp-win32-x64 is missing"
NEED="$(node -p "require('$(native "$ROOT")/back/package.json').engines.node")"
node -e "
  const [want, have] = [process.argv[1].replace(/[^0-9.]/g, ''), process.argv[2]].map((v) => v.split('.').map(Number));
  const ok = have[0] > want[0] || (have[0] === want[0] && (have[1] > want[1] || (have[1] === want[1] && (have[2] || 0) >= (want[2] || 0))));
  if (!ok) { console.error('node ' + process.argv[2] + ' is older than back/ needs (' + process.argv[1] + ')'); process.exit(1); }
" "$NEED" "$NODE_VERSION"

# ── edge ────────────────────────────────────────────────────────────────────
say "Recorder box (edge/)"
copy_dirs "$APP/edge" "$ROOT/edge/src"
cp "$ROOT/edge/package.json" "$ROOT/edge/.env.example" "$ROOT/edge/.env.example.standalone" "$APP/edge/"

# ── runtimes, tools, services ───────────────────────────────────────────────
say "node.exe, ffmpeg, services"
unzip_files "$CACHE/$NODE_ZIP" "$APP/node" "node-v${NODE_VERSION}-win-x64/node.exe" "node-v${NODE_VERSION}-win-x64/LICENSE"
FF_DIR="${FFMPEG_ZIP%.zip}"
unzip_files "$CACHE/$FFMPEG_ZIP" "$APP/ffmpeg" "$FF_DIR/bin/ffmpeg.exe" "$FF_DIR/bin/ffprobe.exe" "$FF_DIR/LICENSE"
cp "$HERE/configure.mjs" "$HERE/update-ip.mjs" "$HERE/launch.mjs" "$APP/tools/"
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

# ── launcher → app\DGSports.exe (the desktop / Start menu shortcut) ─────────
say "Launcher"
ICON="$APP/back/web/brand/app.ico" # CR-063: the app's icon, from the website build
[[ -f "$ICON" ]] || die "the website build has no brand/app.ico (front/scripts/brand-icons.mjs)"
MSYS2_ARG_CONV_EXCL="*" "$MAKENSIS" -V2 -DVERSION="$VERSION" -DOUTFILE="$(native "$APP/DGSports.exe")" \
  -DICON="$(native "$ICON")" "$(native "$HERE/launcher.nsi")"
[[ $SIGNING -eq 1 ]] && "$HERE/sign.sh" "$APP/DGSports.exe"

# ── installer ───────────────────────────────────────────────────────────────
say "Installer"
mkdir -p "$OUT"
EXE="$OUT/DiGiSports-Cam-Setup-$VERSION.exe"
# Signing: makensis runs sign.sh on the uninstaller before packing it (!uninstfinalize)
SIGN_DEFINE=()
[[ $SIGNING -eq 1 ]] && SIGN_DEFINE=(-DSIGN_SH="$(native "$HERE/sign.sh")")
# MSYS must not rewrite the /D... style arguments: they're given as native paths already
MSYS2_ARG_CONV_EXCL="*" "$MAKENSIS" -V2 -DVERSION="$VERSION" -DSTAGE="$(native "$STAGE")" \
  -DOUTFILE="$(native "$EXE")" "${SIGN_DEFINE[@]+"${SIGN_DEFINE[@]}"}" "$(native "$HERE/installer.nsi")"
[[ $SIGNING -eq 1 ]] && "$HERE/sign.sh" "$EXE"
ls -lh "$EXE"
echo "sha256 $(sha256 "$EXE")"
if [[ $SIGNING -eq 1 ]]; then
  say "Done (signed): $EXE"
else
  say "Done: $EXE"
  printf '\033[33m!! UNSIGNED — Windows will say "Unknown publisher". To sign: cp installer/windows/sign.env.example installer/windows/sign.env and fill it in (README → Code signing).\033[0m\n'
fi
