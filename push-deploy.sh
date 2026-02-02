#!/bin/bash
# Push to git and deploy to VM
# Usage: ./push-deploy.sh [commit message]

set -e

# Commit if there are changes and a message was provided
if [ -n "$1" ]; then
    git add -A
    git commit -m "$1

Co-Authored-By: Claude Code <noreply@anthropic.com>" || echo "Nothing to commit"
fi

# Push to remote
echo "=== Pushing to remote ==="
git push

# Deploy
echo ""
echo "=== Deploying to VM ==="
./deploy-vm.sh
