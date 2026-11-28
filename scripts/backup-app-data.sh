#!/usr/bin/env bash
# Back up the app's own data from normal (dev) mode, so it can be restored.
#
#   scripts/backup-app-data.sh            -> ~/.agent-controller-backups/<date-time>.tar.gz
#
# Covers everything the app writes for itself (see docs/app-data.md):
#   ~/.agent-controller                                   settings, personalities, overlord, hand-offs
#   ~/Library/Application Support/agent-controller        window state, first-run flags (local storage)
#   ~/.hand/.env and ~/.hand/data                          local server keys, vault, sessions
# Browser caches and the local server's installed binaries are left out (rebuilt on demand).
# Contains secrets (API keys, the vault): the archive is readable by you only.
#
# Restore (with the app closed):  tar -xzpf <archive> -C ~
set -euo pipefail

cd "$HOME"
backups="$HOME/.agent-controller-backups"
mkdir -p "$backups"
chmod 700 "$backups"
archive="$backups/$(date +%Y-%m-%d-%H%M%S).tar.gz"

paths=()
for p in ".agent-controller" "Library/Application Support/agent-controller" ".hand/.env" ".hand/data"; do
    [ -e "$p" ] && paths+=("$p")
done

umask 077
tar -czpf "$archive" \
    --exclude "Library/Application Support/agent-controller/Cache" \
    --exclude "Library/Application Support/agent-controller/Code Cache" \
    --exclude "Library/Application Support/agent-controller/GPUCache" \
    --exclude "Library/Application Support/agent-controller/DawnGraphiteCache" \
    --exclude "Library/Application Support/agent-controller/DawnWebGPUCache" \
    "${paths[@]}"

echo "Backed up to $archive ($(du -h "$archive" | cut -f1))"
tar -tzf "$archive" | awk -F/ '{print $1"/"$2}' | sort -u | sed 's/^/  /'
