#!/usr/bin/env bash
# Back up the app's own data from normal (dev) mode, so it can be restored.
#
#   scripts/backup-app-data.sh            -> ~/.overlord-backups/<date-time>.tar.gz
#
# Covers everything the app writes for itself (see docs/app-data.md):
#   ~/.overlord                                   settings, personalities, overlord, progress, hand-offs
#   ~/Library/Application Support/overlord        window state, first-run flags (local storage)
#   ~/.hand/.env and ~/.hand/data                 the earlier local server's keys and devices
# Browser caches are left out (rebuilt on demand).
# Contains secrets (API keys, device keys): the archive is readable by you only.
#
# Restore (with the app closed):  tar -xzpf <archive> -C ~
set -euo pipefail

cd "$HOME"
backups="$HOME/.overlord-backups"
mkdir -p "$backups"
chmod 700 "$backups"
archive="$backups/$(date +%Y-%m-%d-%H%M%S).tar.gz"

paths=()
for p in ".overlord" "Library/Application Support/overlord" ".hand/.env" ".hand/data"; do
    [ -e "$p" ] && paths+=("$p")
done

umask 077
tar -czpf "$archive" \
    --exclude "Library/Application Support/overlord/Cache" \
    --exclude "Library/Application Support/overlord/Code Cache" \
    --exclude "Library/Application Support/overlord/GPUCache" \
    --exclude "Library/Application Support/overlord/DawnGraphiteCache" \
    --exclude "Library/Application Support/overlord/DawnWebGPUCache" \
    "${paths[@]}"

echo "Backed up to $archive ($(du -h "$archive" | cut -f1))"
tar -tzf "$archive" | awk -F/ '{print $1"/"$2}' | sort -u | sed 's/^/  /'
