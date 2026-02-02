#!/bin/bash
# Watch for workspace changes on production VM and auto-sync to GHE
# Run this in a terminal tab while working
set -e

PROJECT_ID="fine-pm-em-staff"
ZONE="europe-west1-b"
INSTANCE="pm-os"
LOCAL_WORKSPACE="$HOME/workspace"
REMOTE_WORKSPACE="/opt/workspace"
SYNC_INTERVAL=${1:-60}  # Default: check every 60 seconds

echo "=== Workspace Sync Watcher ==="
echo "Syncing from: ${INSTANCE}:${REMOTE_WORKSPACE}"
echo "Syncing to: ${LOCAL_WORKSPACE}"
echo "Check interval: ${SYNC_INTERVAL} seconds"
echo "Press Ctrl+C to stop"
echo ""

# Ensure local workspace exists
if [ ! -d "$LOCAL_WORKSPACE/.git" ]; then
    echo "ERROR: Local workspace not found at $LOCAL_WORKSPACE"
    exit 1
fi

# Track last sync hash
LAST_HASH=""

while true; do
    # Get current state hash from VM
    CURRENT_HASH=$(gcloud compute ssh ${INSTANCE} \
      --project=${PROJECT_ID} \
      --zone=${ZONE} \
      --tunnel-through-iap \
      --command="cd ${REMOTE_WORKSPACE} && find . -type f -not -path './.git/*' -not -name '._*' -not -name '.DS_Store' -exec md5sum {} \; 2>/dev/null | sort | md5sum | cut -d' ' -f1" 2>/dev/null || echo "error")

    if [ "$CURRENT_HASH" = "error" ]; then
        echo "[$(date '+%H:%M:%S')] Connection error, retrying..."
        sleep $SYNC_INTERVAL
        continue
    fi

    if [ "$CURRENT_HASH" != "$LAST_HASH" ] && [ -n "$LAST_HASH" ]; then
        echo "[$(date '+%H:%M:%S')] Changes detected, syncing..."

        # Package and download
        gcloud compute ssh ${INSTANCE} \
          --project=${PROJECT_ID} \
          --zone=${ZONE} \
          --tunnel-through-iap \
          --command="cd ${REMOTE_WORKSPACE} && tar --exclude='.git' --exclude='node_modules' --exclude='._*' --exclude='.DS_Store' -czf /tmp/workspace-sync.tar.gz ." 2>/dev/null

        gcloud compute scp ${INSTANCE}:/tmp/workspace-sync.tar.gz /tmp/workspace-sync.tar.gz \
          --project=${PROJECT_ID} \
          --zone=${ZONE} \
          --tunnel-through-iap 2>/dev/null

        # Extract and commit
        cd "$LOCAL_WORKSPACE"
        tar -xzf /tmp/workspace-sync.tar.gz

        if [ -n "$(git status --porcelain)" ]; then
            git add -A
            git commit -m "Auto-sync from production

Co-Authored-By: Claude Code <noreply@anthropic.com>" 2>/dev/null || true
            git push 2>/dev/null && echo "[$(date '+%H:%M:%S')] Pushed to GHE" || echo "[$(date '+%H:%M:%S')] Push failed"
        fi

        rm -f /tmp/workspace-sync.tar.gz
        LAST_HASH=$CURRENT_HASH
    elif [ -z "$LAST_HASH" ]; then
        echo "[$(date '+%H:%M:%S')] Initial state captured"
        LAST_HASH=$CURRENT_HASH
    else
        echo "[$(date '+%H:%M:%S')] No changes"
    fi

    sleep $SYNC_INTERVAL
done
