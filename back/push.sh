#!/bin/bash

set -e

# CR-054: each deploy goes to its own release folder on the server and `current` is
# switched to it; --rollback switches back. The server half is scripts/release-remote.sh.
MIGRATE=false
NPMINSTALL=false
ROLLBACK=false
ENV_NAME=""
DEPLOY_BRANCH="main"

# Parse all arguments
for arg in "$@"; do
    case "$arg" in
        --dev)
            ENV_NAME="dev"
            ;;
        --prod)
            ENV_NAME="prod"
            ;;
        --migrate)
            MIGRATE=true
            ;;
        --install)
            NPMINSTALL=true
            ;;
        --rollback)
            ROLLBACK=true
            ;;
        *)
            ;;
    esac
done

# Validate environment
if [ -z "$ENV_NAME" ]; then
    echo "Usage: $0 [--dev|--prod] [--install] [--migrate]"
    echo "       $0 [--dev|--prod] --rollback     back to the release before the running one"
    echo "  --install  npm ci even when package-lock.json didn't change (it runs anyway when it did)"
    echo "  --migrate  npm run db:migrate before switching (migrations must be backward compatible)"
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
PORT="$(env_get "PM2_PORT_$SUFFIX")"
if [ -z "$REMOTE_DIR" ] || [ -z "$PORT" ]; then
    echo "❌ No server set for --$ENV_NAME. Set REMOTE_DIR_$SUFFIX and PM2_PORT_$SUFFIX in back/.env."
    exit 1
fi

remote() {
    ssh "$DEPLOY_HOST" "bash -s -- $*" <scripts/release-remote.sh
}
WHO="$(git config user.email)"

if $ROLLBACK; then
    echo "⏪ Rolling back $ENV_NAME ($REMOTE_DIR)..."
    remote rollback "'$REMOTE_DIR'" "'$PORT'" "'$WHO'"
    exit 0
fi

# Pre-flight (PLAN-010): only committed, reviewed, tested code goes out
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

# Commits since the last deploy to this environment (only ones touching back/)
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

echo "🔍 Lint and tests..."
npm run lint
npm test

RELEASE="$(date -u +%Y%m%dT%H%M%SZ)-${COMMIT:0:7}"
echo "🚀 Deploying $COMMIT to: $REMOTE_DIR/releases/$RELEASE"

ssh "$DEPLOY_HOST" "test -d '$REMOTE_DIR'" || {
    echo "❌ $REMOTE_DIR not found on $DEPLOY_HOST."
    exit 1
}
# One-time move from the old layout (code straight in REMOTE_DIR) to release folders
remote init "'$REMOTE_DIR'"

echo "📤 Uploading files..."
# BUG-041: exactly the committed files (rsync into a fresh folder — nothing left over) and
# the lock file npm ci installs from. --link-dest shares unchanged files with the running release.
ssh "$DEPLOY_HOST" "mkdir -p '$REMOTE_DIR/releases/$RELEASE'"
rsync -a --delete --link-dest="$REMOTE_DIR/current/" \
    database scripts server package.json package-lock.json ecosystem.config.cjs \
    "$DEPLOY_HOST:$REMOTE_DIR/releases/$RELEASE/"
ssh "$DEPLOY_HOST" "echo '$COMMIT' > '$REMOTE_DIR/releases/$RELEASE/COMMIT'"

if $MIGRATE; then
    echo "⚠️  --migrate: a rollback later won't undo these migrations."
fi
remote activate "'$REMOTE_DIR'" "'$RELEASE'" "'$PORT'" "$NPMINSTALL" "$MIGRATE" "'$WHO'"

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
    echo "By:          $WHO"
    echo "Release:     $RELEASE"
    echo "Install:     $NPMINSTALL | Migrate: $MIGRATE"
    echo
    echo "Commits since last deploy:"
    echo "$CHANGES"
} > "$LOG_FILE"

echo "✅ Deployment complete! ($COMMIT) — logged to $LOG_FILE"
echo "   Undo with: ./push.sh --$ENV_NAME --rollback"
