#!/bin/bash
# Push local workspace to production VM
# Local → Production
set -e

PROJECT_ID="fine-pm-em-staff"
ZONE="europe-west1-b"
INSTANCE="pm-os"
LOCAL_WORKSPACE="$HOME/workspace"
REMOTE_WORKSPACE="/opt/workspace"

echo "=== Pushing workspace to production ==="

# Ensure local workspace exists
if [ ! -d "$LOCAL_WORKSPACE" ]; then
    echo "ERROR: Local workspace not found at $LOCAL_WORKSPACE"
    exit 1
fi

# Package (exclude .git, node_modules, macOS files)
echo "Packaging local workspace..."
cd "$LOCAL_WORKSPACE"
tar --exclude='.git' --exclude='node_modules' --exclude='._*' --exclude='.DS_Store' --no-xattrs -czf /tmp/workspace-to-prod.tar.gz .

# Copy to VM
echo "Copying to VM..."
gcloud compute scp /tmp/workspace-to-prod.tar.gz ${INSTANCE}:/tmp/workspace-to-prod.tar.gz \
  --project=${PROJECT_ID} \
  --zone=${ZONE} \
  --tunnel-through-iap

# Extract on VM
echo "Extracting on VM..."
gcloud compute ssh ${INSTANCE} \
  --project=${PROJECT_ID} \
  --zone=${ZONE} \
  --tunnel-through-iap \
  --command="
    cd ${REMOTE_WORKSPACE}
    sudo -u pm-os tar -xzf /tmp/workspace-to-prod.tar.gz
    sudo find ${REMOTE_WORKSPACE} -name '._*' -delete 2>/dev/null || true
    sudo find ${REMOTE_WORKSPACE} -name '.DS_Store' -delete 2>/dev/null || true
    rm /tmp/workspace-to-prod.tar.gz
    echo 'Workspace updated successfully'
  "

# Cleanup
rm -f /tmp/workspace-to-prod.tar.gz

echo ""
echo "=== Done ==="
echo "Production workspace is now in sync with local"
