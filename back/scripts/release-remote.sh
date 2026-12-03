#!/bin/bash
# CR-054: the server half of back/push.sh. push.sh pipes this file to the server
# (`ssh host "bash -s -- <action> …" < scripts/release-remote.sh`); it is never run
# from the repo.
#
# Layout under REMOTE_DIR:
#   releases/<UTC time>-<commit>/   one folder per deploy (code + its own node_modules)
#   shared/                         .env, auth-keys/, public/ (uploads), logs/, storage/
#   current  → releases/…           what pm2 runs (cwd REMOTE_DIR/current)
#   previous → releases/…           the release before it
#   DEPLOYED, deploy-history.log    what is running, and since when
#
# Actions:
#   init                         one-time move from the old layout (code straight in REMOTE_DIR)
#   activate <release> <port> <install> <migrate> <who>
#   rollback <port> <who>

set -euo pipefail

ACTION="$1"
shift
REMOTE_DIR="$1"
shift
KEEP_RELEASES=5
SHARED_ITEMS=(.env auth-keys public logs storage)

cd "$REMOTE_DIR"

die() {
    echo "❌ $*" >&2
    exit 1
}

# Point a symlink at a target atomically (a reader never sees it missing)
switch_link() {
    ln -sfn "$2" "$1.tmp"
    mv -Tf "$1.tmp" "$1"
}

# Releases a rollback may go to, oldest first: not a failed deploy, dependencies installed
usable_releases() {
    local r
    for r in $(ls -1 releases | sort); do
        { [ -f "releases/$r/FAILED" ] || [ ! -d "releases/$r/node_modules" ]; } && continue
        echo "$r"
    done
}

release_of() {
    [ -L "$1" ] && basename "$(readlink "$1")" || true
}

# --- pm2 -----------------------------------------------------------------------

# "<name>\t<cwd>" of the pm2 process whose name contains the port (push.sh's old rule)
pm2_process() {
    sudo pm2 jlist 2>/dev/null | node -e '
        let raw = "";
        process.stdin.on("data", (c) => (raw += c)).on("end", () => {
            const port = process.argv[1];
            const apps = JSON.parse(raw || "[]").filter((a) => a.name.includes(port));
            if (apps.length > 1) {
                console.error(`More than one pm2 process has ${port} in its name: ${apps.map((a) => a.name).join(", ")}`);
                process.exit(1);
            }
            if (apps[0]) console.log(`${apps[0].name}\t${apps[0].pm2_env.pm_cwd}`);
        });
    ' "$1"
}

# pm2 must keep the path through the `current` link, not the release it points at now (a
# plain `cd current` gives the real folder, and every reload would restart that same release)
pm2_start() {
    (cd "$REMOTE_DIR/current" &&
        sudo env PM2_NAME="$1" PM2_CWD="$REMOTE_DIR/current" pm2 start "$REMOTE_DIR/current/ecosystem.config.cjs")
}

# Start or reload the API from REMOTE_DIR/current
pm2_run_current() {
    local port="$1" found name cwd
    found="$(pm2_process "$port")" || die "Can't tell which pm2 process to reload."
    name="${found%%$'\t'*}"
    cwd="${found#*$'\t'}"
    if [ -z "$found" ]; then
        name="$port:api-dgsports"
        echo "▶️  Starting $name under pm2 (first start from current/)"
        pm2_start "$name"
        sudo pm2 save
    elif [ "$cwd" != "$REMOTE_DIR/current" ]; then
        # The old layout ran from REMOTE_DIR itself: re-create the process once
        echo "🔁 Moving $name to current/ (was $cwd) — a few seconds offline, once"
        sudo pm2 delete "$name"
        pm2_start "$name"
        sudo pm2 save
    else
        echo "♻️  Reloading $name"
        sudo pm2 reload "$name"
    fi
}

# The API answers /health with its database up, within ~40 s
healthy() {
    local port="$1" i
    for i in $(seq 1 20); do
        if curl -fsk --max-time 3 "https://127.0.0.1:$port/health" >/dev/null 2>&1 ||
            curl -fs --max-time 3 "http://127.0.0.1:$port/health" >/dev/null 2>&1; then
            return 0
        fi
        sleep 2
    done
    return 1
}

record() {
    local release="$1" who="$2" commit
    commit="$(cat "releases/$release/COMMIT" 2>/dev/null || echo "${release##*-}")"
    printf '%s %s %s %s\n' "$commit" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$who" "$release" >DEPLOYED
    cat DEPLOYED >>deploy-history.log
}

prune() {
    local keep_current keep_previous old
    keep_current="$(release_of current)"
    keep_previous="$(release_of previous)"
    # Release names sort by time; keep the newest KEEP_RELEASES and whatever is linked
    for old in $(ls -1 releases | sort | head -n -"$KEEP_RELEASES"); do
        [ "$old" = "$keep_current" ] || [ "$old" = "$keep_previous" ] && continue
        echo "🧹 Removing old release $old"
        rm -rf "releases/$old"
    done
}

# --- actions -------------------------------------------------------------------

init() {
    [ -d shared ] && [ -d releases ] && return 0
    [ -f .env ] || die "$REMOTE_DIR/.env not found — is this the API folder?"
    echo "📦 One-time move to release folders: .env, auth-keys, public, logs, storage → shared/"
    mkdir -p releases shared
    for item in "${SHARED_ITEMS[@]}"; do
        if [ -e "$item" ] && [ ! -L "$item" ]; then
            # The running API (pm2 runs as root) still finds them through the link left behind
            sudo mv "$item" "shared/$item"
            ln -s "shared/$item" "$item"
        elif [ ! -e "shared/$item" ] && [ "$item" != ".env" ]; then
            mkdir -p "shared/$item"
        fi
    done
    mkdir -p shared/public/uploads
    # The deploy user runs npm and migrations; pm2 (root) reads everything anyway
    sudo chown -R "$(id -un)" shared/.env shared/auth-keys
    chmod 600 shared/.env
}

activate() {
    local release="$1" port="$2" install="$3" migrate="$4" who="$5"
    local dir="releases/$release" before before_previous
    [ -d "$dir" ] || die "Release $release wasn't uploaded."
    [ -f shared/.env ] || die "shared/.env missing — run the deploy once with the old layout's .env in $REMOTE_DIR, or put it in shared/."

    for item in "${SHARED_ITEMS[@]}"; do
        ln -sfn "../../shared/$item" "$dir/$item"
    done

    before="$(release_of current)"
    before_previous="$(release_of previous)"
    if [ "$install" != "true" ] && [ -n "$before" ] && [ -d "releases/$before/node_modules" ] &&
        cmp -s "releases/$before/package-lock.json" "$dir/package-lock.json"; then
        echo "📦 Same package-lock.json as $before — reusing its node_modules"
        cp -al "releases/$before/node_modules" "$dir/node_modules"
    else
        echo "📦 npm ci --omit=dev (exact versions from package-lock.json)"
        (cd "$dir" && npm ci --omit=dev --no-audit --no-fund)
    fi

    if [ "$migrate" = "true" ]; then
        echo "🗄️  Running database migrations (rollback won't undo them — they must be backward compatible)"
        (cd "$dir" && npm run db:migrate)
    fi

    [ -n "$before" ] && switch_link previous "releases/$before"
    switch_link current "$dir"
    pm2_run_current "$port"

    if ! healthy "$port"; then
        echo "❌ The new release doesn't answer /health." >&2
        if [ -n "$before" ]; then
            echo "⏪ Switching back to $before" >&2
            touch "$dir/FAILED" # never a rollback target
            switch_link current "releases/$before"
            if [ -n "$before_previous" ]; then
                switch_link previous "releases/$before_previous"
            else
                rm -f previous
            fi
            pm2_run_current "$port"
            healthy "$port" && echo "✅ $before is running again." >&2
        fi
        die "Deploy of $release failed — see: sudo pm2 logs (current is $(release_of current))"
    fi

    record "$release" "$who"
    prune
    echo "✅ Running $release"
}

rollback() {
    local port="$1" who="$2" now target before_target
    now="$(release_of current)"
    [ -n "$now" ] || die "No current release — nothing to roll back."
    # What ran before this one, else the newest working release older than it
    target="$(release_of previous)"
    if [ -z "$target" ] || [ "$target" = "$now" ] || ! usable_releases | grep -qx "$target"; then
        target="$(usable_releases | awk -v now="$now" '$0 < now' | tail -1)"
    fi
    [ -n "$target" ] || die "No working release older than $now to go back to."
    before_target="$(usable_releases | awk -v t="$target" -v now="$now" '$0 < t && $0 != now' | tail -1)"

    echo "⏪ $now → $target"
    echo "   Database migrations are NOT undone — the older code runs on the migrated database."
    switch_link current "releases/$target"
    if [ -n "$before_target" ]; then switch_link previous "releases/$before_target"; else rm -f previous; fi
    pm2_run_current "$port"
    healthy "$port" || die "$target doesn't answer /health either — see: sudo pm2 logs"
    record "$target" "$who (rollback from $now)"
    # The rolled-back release stays on disk; the next deploy's prune removes it in time
    echo "✅ Running $target"
}

case "$ACTION" in
    init) init ;;
    activate) init && activate "$@" ;;
    rollback) rollback "$@" ;;
    *) die "Unknown action: $ACTION" ;;
esac
