#!/bin/bash
# Sync workspace changes from production VM to GHE
# Production → Local → GHE
set -e

PROJECT_ID="fine-pm-em-staff"
ZONE="europe-west1-b"
INSTANCE="pm-os"
LOCAL_WORKSPACE="$HOME/workspace"
REMOTE_WORKSPACE="/opt/workspace"

echo "=== Syncing workspace from production ==="

# Ensure local workspace exists and is a git repo
if [ ! -d "$LOCAL_WORKSPACE/.git" ]; then
    echo "ERROR: Local workspace not found at $LOCAL_WORKSPACE"
    echo "Clone it first: git clone https://ghe.spotify.net/jamals/workspace.git ~/workspace"
    exit 1
fi

# Create a tarball of workspace on VM (excluding .git to preserve local git state)
echo "Packaging workspace on VM..."
gcloud compute ssh ${INSTANCE} \
  --project=${PROJECT_ID} \
  --zone=${ZONE} \
  --tunnel-through-iap \
  --command="cd ${REMOTE_WORKSPACE} && tar --exclude='.git' --exclude='node_modules' --exclude='._*' --exclude='.DS_Store' -czf /tmp/workspace-sync.tar.gz ."

# Copy tarball to local
echo "Downloading workspace..."
gcloud compute scp ${INSTANCE}:/tmp/workspace-sync.tar.gz /tmp/workspace-sync.tar.gz \
  --project=${PROJECT_ID} \
  --zone=${ZONE} \
  --tunnel-through-iap

# Extract to local workspace (preserving local .git)
echo "Extracting to local workspace..."
cd "$LOCAL_WORKSPACE"
tar -xzf /tmp/workspace-sync.tar.gz

# Check for changes
echo ""
echo "=== Changes detected ==="
git status --short

# If there are changes, offer to commit and push
if [ -n "$(git status --porcelain)" ]; then
    echo ""
    read -p "Commit and push these changes? (y/n) " -n 1 -r
    echo
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        git add -A
        git commit -m "Sync from production

Co-Authored-By: Claude Code <noreply@anthropic.com>"
        git push
        echo "Changes pushed to GHE"
    else
        echo "Changes staged but not committed"
    fi
else
    echo "No changes to sync"
fi

# Cleanup
rm -f /tmp/workspace-sync.tar.gz
