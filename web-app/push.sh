#!/bin/bash

set -e

# CR-054: each deploy is its own release folder on the server; `current` points at it and
# `dist` (nginx's root) at current/dist, so --rollback is one switch back.
LOCAL_DIST="./dist"
DEPLOY_BRANCH="main"
ENV_NAME=""
ROLLBACK=false

for arg in "$@"; do
    case "$arg" in
        --dev) ENV_NAME="dev" ;;
        --prod) ENV_NAME="prod" ;;
        --rollback) ROLLBACK=true ;;
        *) ;;
    esac
done
if [ -z "$ENV_NAME" ]; then
    echo "Usage: $0 [--dev|--prod] [--rollback]"
    exit 1
fi

cd "$(dirname "${BASH_SOURCE[0]}")"

# Deploy targets live in .env (REMOTE_DIR_DEV, REMOTE_DIR_PROD, ...), not in this file
env_get() {
    grep -E "^$1=" .env 2>/dev/null | tail -1 | cut -d= -f2- | sed -e 's/^["'\'']//' -e 's/["'\'']$//'
}
SUFFIX="$(echo "$ENV_NAME" | tr '[:lower:]' '[:upper:]')"
DEPLOY_HOST="$(env_get DEPLOY_HOST)"
DEPLOY_HOST="${DEPLOY_HOST:-office}"
REMOTE_DIR="$(env_get "REMOTE_DIR_$SUFFIX")"
if [ -z "$REMOTE_DIR" ]; then
    echo "❌ No server set for --$ENV_NAME. Set REMOTE_DIR_$SUFFIX in web-app/.env."
    exit 1
fi

WHO="$(git config user.email)"

# The server half: release folders, the current/previous/dist links, rollback, pruning
remote() {
    ssh "$DEPLOY_HOST" "bash -s -- $*" <<'REMOTE'
set -euo pipefail
ACTION="$1"; REMOTE_DIR="$2"; KEEP_RELEASES=5
cd "$REMOTE_DIR"
die() { echo "❌ $*" >&2; exit 1; }
switch_link() { ln -sfn "$2" "$1.tmp"; mv -Tf "$1.tmp" "$1"; }
release_of() { [ -L "$1" ] && basename "$(readlink "$1")" || true; }
record() {
    printf '%s %s %s %s\n' "$(cat "releases/$1/COMMIT" 2>/dev/null || echo "${1##*-}")" \
        "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$2" "$1" >DEPLOYED
    cat DEPLOYED >>deploy-history.log
}
case "$ACTION" in
    activate)
        RELEASE="$3"; WHO="$4"
        [ -f "releases/$RELEASE/dist/index.html" ] || die "Release $RELEASE wasn't uploaded."
        BEFORE="$(release_of current)"
        if [ -d dist ] && [ ! -L dist ]; then
            # One-time move from the old layout: the old site becomes the previous release
            mkdir -p releases/00000000T000000Z-legacy
            mv dist releases/00000000T000000Z-legacy/dist
            # BUG-041: source maps the old deploys left on the server
            find releases/00000000T000000Z-legacy/dist -name '*.map' -type f -delete
            BEFORE="00000000T000000Z-legacy"
        fi
        [ -n "$BEFORE" ] && switch_link previous "releases/$BEFORE"
        switch_link current "releases/$RELEASE"
        switch_link dist current/dist
        record "$RELEASE" "$WHO"
        KEEP_A="$(release_of current)"; KEEP_B="$(release_of previous)"
        for old in $(ls -1 releases | sort | head -n -"$KEEP_RELEASES"); do
            { [ "$old" = "$KEEP_A" ] || [ "$old" = "$KEEP_B" ]; } && continue
            rm -rf "releases/$old"
        done
        echo "✅ Serving $RELEASE"
        ;;
    rollback)
        WHO="$3"
        NOW="$(release_of current)"
        [ -n "$NOW" ] || die "No current release — nothing to roll back."
        # What was served before this one, else the newest release older than it
        TARGET="$(release_of previous)"
        if [ -z "$TARGET" ] || [ "$TARGET" = "$NOW" ] || [ ! -d "releases/$TARGET" ]; then
            TARGET="$(ls -1 releases | sort | awk -v now="$NOW" '$0 < now' | tail -1)"
        fi
        [ -n "$TARGET" ] || die "No release older than $NOW to go back to."
        BEFORE_TARGET="$(ls -1 releases | sort | awk -v t="$TARGET" -v now="$NOW" '$0 < t && $0 != now' | tail -1)"
        switch_link current "releases/$TARGET"
        if [ -n "$BEFORE_TARGET" ]; then switch_link previous "releases/$BEFORE_TARGET"; else rm -f previous; fi
        switch_link dist current/dist
        record "$TARGET" "$WHO (rollback from $NOW)"
        echo "✅ Serving $TARGET (was $NOW)"
        ;;
    *) die "Unknown action: $ACTION" ;;
esac
REMOTE
}

if $ROLLBACK; then
    echo "⏪ Rolling back $ENV_NAME ($REMOTE_DIR)..."
    remote rollback "'$REMOTE_DIR'" "'$WHO'"
    exit 0
fi

# Pre-flight (PLAN-010): only committed, reviewed code goes out
BRANCH="$(git rev-parse --abbrev-ref HEAD)"
if [ "$BRANCH" != "$DEPLOY_BRANCH" ]; then
    echo "❌ On branch '$BRANCH'. Deploy only from '$DEPLOY_BRANCH'."
    exit 1
fi
if [ -n "$(git status --porcelain -- . ':!deploy-logs')" ]; then
    echo "❌ Uncommitted changes. Commit or stash them first:"
    git status --short -- . ':!deploy-logs'
    exit 1
fi
COMMIT="$(git rev-parse HEAD)"

# Commits since the last deploy to this environment (only ones touching front/)
LAST="$(ssh "$DEPLOY_HOST" "cat $REMOTE_DIR/DEPLOYED 2>/dev/null" | awk '{print $1}')"
if [ -n "$LAST" ] && git cat-file -e "$LAST^{commit}" 2>/dev/null; then
    CHANGES="$(git log --format='  %h %ad %s' --date=short "$LAST..$COMMIT" -- .)"
    [ -n "$CHANGES" ] || CHANGES="  (no changes since last deploy)"
elif [ -n "$LAST" ]; then
    CHANGES="  (last deployed commit $LAST not found locally)"
else
    CHANGES="  (first recorded deploy)"
fi
echo "📝 Changes since last $ENV_NAME deploy (${LAST:0:7}):"
echo "$CHANGES"

echo "🔍 Lint..."
npm run lint

echo "🏗️ Building project..."
npm run build

# Ensure the build output exists
if [ ! -d "$LOCAL_DIST" ]; then
    echo "❌ Build failed: '$LOCAL_DIST' not found."
    exit 1
fi

# BUG-041: the maps are built "hidden" for error reports; they must never be served
find "$LOCAL_DIST" -name '*.map' -type f -delete

RELEASE="$(date -u +%Y%m%dT%H%M%SZ)-${COMMIT:0:7}"
echo "📤 Deploying $COMMIT to: $REMOTE_DIR/releases/$RELEASE"

ssh "$DEPLOY_HOST" "test -d '$REMOTE_DIR' && mkdir -p '$REMOTE_DIR/releases/$RELEASE'" || {
    echo "❌ $REMOTE_DIR not found on $DEPLOY_HOST."
    exit 1
}
# A fresh folder per release; --link-dest shares unchanged files with the one being served
rsync -a --delete --link-dest="$REMOTE_DIR/current/dist/" \
    "$LOCAL_DIST/" "$DEPLOY_HOST:$REMOTE_DIR/releases/$RELEASE/dist/"
ssh "$DEPLOY_HOST" "echo '$COMMIT' > '$REMOTE_DIR/releases/$RELEASE/COMMIT'"
remote activate "'$REMOTE_DIR'" "'$RELEASE'" "'$WHO'"

# Local deploy log: one file per successful deploy, e.g. "dev-10-30-2026-1032PM.log"
mkdir -p deploy-logs
LOG_FILE="deploy-logs/$ENV_NAME-$(date '+%m-%d-%Y-%I%M%p').log"
n=2
while [ -e "$LOG_FILE" ]; do
    LOG_FILE="deploy-logs/$ENV_NAME-$(date '+%m-%d-%Y-%I%M%p')-$n.log"
    n=$((n + 1))
done
{
    echo "Environment: $ENV_NAME"
    echo "Date:        $(date '+%Y-%m-%d %H:%M:%S %z')"
    echo "Commit:      $COMMIT"
    echo "Previous:    ${LAST:-none}"
    echo "Release:     $RELEASE"
    echo "By:          $WHO"
    echo
    echo "Commits since last deploy:"
    echo "$CHANGES"
} > "$LOG_FILE"

echo "✅ Deployment complete! ($COMMIT) — logged to $LOG_FILE"
echo "   Undo with: ./push.sh --$ENV_NAME --rollback"
