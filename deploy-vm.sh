#!/bin/bash
# Deploy PM OS to internal GCP VM
set -e

PROJECT_ID="fine-pm-em-staff"
ZONE="europe-west1-b"
INSTANCE="pm-os"

echo "=== Deploying PM OS to VM ==="

# Build the frontend first
echo "Building frontend..."
npm run build

# Clean up macOS dot files (._* Apple Double files, .DS_Store)
echo "Cleaning up macOS dot files..."
find . -name '._*' -delete 2>/dev/null || true
find . -name '.DS_Store' -delete 2>/dev/null || true

# Create a tarball of the app (excluding node_modules, no macOS xattrs)
echo "Packaging app..."
tar --exclude='node_modules' --exclude='.git' --exclude='._*' --exclude='.DS_Store' --no-xattrs -czf /tmp/pm-os.tar.gz .

# Copy to VM via IAP tunnel (since no external IP)
echo "Copying to VM..."
gcloud compute scp /tmp/pm-os.tar.gz ${INSTANCE}:/tmp/pm-os.tar.gz \
  --project=${PROJECT_ID} \
  --zone=${ZONE} \
  --tunnel-through-iap

# Deploy on VM
echo "Installing on VM..."
gcloud compute ssh ${INSTANCE} \
  --project=${PROJECT_ID} \
  --zone=${ZONE} \
  --tunnel-through-iap \
  --command='
    set -e

    # Stop existing service if running
    sudo systemctl stop pm-os 2>/dev/null || true

    # Extract app
    sudo rm -rf /opt/pm-os
    sudo mkdir -p /opt/pm-os
    sudo tar -xzf /tmp/pm-os.tar.gz -C /opt/pm-os

    # Install Node.js if not present
    if ! command -v node &> /dev/null; then
      curl -fsSL https://deb.nodesource.com/setup_22.x | sudo bash -
      sudo apt-get install -y nodejs git
    fi

    # Create dedicated service user if not exists
    echo "Setting up service user..."
    if ! id -u pm-os &>/dev/null; then
      sudo useradd --system --create-home --shell /bin/bash pm-os
    fi
    SERVICE_USER="pm-os"
    SERVICE_HOME="/home/pm-os"

    # Set ownership of app directory
    sudo chown -R ${SERVICE_USER}:${SERVICE_USER} /opt/pm-os

    # Install dependencies as service user
    cd /opt/pm-os
    sudo -u ${SERVICE_USER} npm install --legacy-peer-deps

    # Fix node-pty permissions
    sudo chmod +x /opt/pm-os/node_modules/node-pty/prebuilds/linux-x64/spawn-helper 2>/dev/null || true

    # Create and set ownership of workspace directory
    sudo mkdir -p /opt/workspace
    sudo chown -R ${SERVICE_USER}:${SERVICE_USER} /opt/workspace

    # Clean up macOS dot files from workspace (._* Apple Double files, .DS_Store)
    echo "Cleaning up workspace dot files..."
    sudo find /opt/workspace -name "._*" -delete 2>/dev/null || true
    sudo find /opt/workspace -name ".DS_Store" -delete 2>/dev/null || true

    # Install Claude Code if not present
    echo "Setting up Claude Code..."
    if ! command -v claude &> /dev/null; then
      sudo npm install -g @anthropic-ai/claude-code
    fi

    # Configure Claude Code settings for Vertex AI (for service user)
    CLAUDE_DIR="${SERVICE_HOME}/.claude"
    sudo mkdir -p "$CLAUDE_DIR"
    sudo tee "$CLAUDE_DIR/settings.json" > /dev/null << CLAUDE_EOF
{
  "model": "claude-sonnet-4-5-20250514",
  "env": {
    "CLAUDE_CODE_USE_VERTEX": "1",
    "CLOUD_ML_REGION": "global",
    "VERTEX_REGION_CLAUDE_3_5_HAIKU": "europe-west1",
    "ANTHROPIC_VERTEX_PROJECT_ID": "spotify-claude-code-trial"
  }
}
CLAUDE_EOF
    sudo chown -R ${SERVICE_USER}:${SERVICE_USER} "$CLAUDE_DIR"
    echo "Claude Code configured for Vertex AI"

    # Add MCP servers (as service user)
    echo "Configuring MCP servers..."
    sudo -u ${SERVICE_USER} claude mcp add --transport http google-drive-mcp https://mcp-gateway.spotify.net/google-drive-mcp 2>/dev/null || true
    sudo -u ${SERVICE_USER} claude mcp add --transport http ghe-mcp https://ghe-mcp.spotify.net/mcp 2>/dev/null || true
    sudo -u ${SERVICE_USER} claude mcp add --transport http atlassian-mcp https://mcp-gateway.spotify.net/atlassian-mcp 2>/dev/null || true
    sudo -u ${SERVICE_USER} claude mcp add --transport http bigquery-mcp https://mcp-gateway.spotify.net/bigquery-mcp 2>/dev/null || true
    sudo -u ${SERVICE_USER} claude mcp add --transport http aika-search-mcp https://mcp-gateway.spotify.net/aika-search-mcp 2>/dev/null || true

    # Copy Claude plugins to service user home directory
    if [ -d /opt/pm-os/.claude/plugins ]; then
      echo "Installing Claude plugins..."
      sudo cp -r /opt/pm-os/.claude/plugins ${CLAUDE_DIR}/
      sudo cp -f /opt/pm-os/.claude/settings.local.json ${CLAUDE_DIR}/ 2>/dev/null || true
      sudo chown -R ${SERVICE_USER}:${SERVICE_USER} ${CLAUDE_DIR}
      echo "Plugins installed: $(sudo ls ${CLAUDE_DIR}/plugins/)"
    fi

    # Allow service user to bind to port 80 (requires setcap)
    sudo setcap cap_net_bind_service=+ep /usr/bin/node

    # Create systemd service
    sudo tee /etc/systemd/system/pm-os.service > /dev/null << EOF
[Unit]
Description=PM OS
After=network.target

[Service]
Type=simple
User=pm-os
Group=pm-os
WorkingDirectory=/opt/pm-os
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=10
Environment=NODE_ENV=production
Environment=PORT=80
Environment=GCP_PROJECT=fine-pm-em-staff
Environment=WORKSPACE_ROOT=/opt/workspace
Environment=HOME=/home/pm-os
# Update these URLs once behind perimeter
Environment=FRONTEND_URL=https://pm-os.spotify.net
Environment=BACKEND_URL=https://pm-os.spotify.net
Environment=GOOGLE_REDIRECT_URI=https://pm-os.spotify.net/api/auth/google/callback
Environment=SLACK_REDIRECT_URI=https://pm-os.spotify.net/api/auth/slack/callback

# Security hardening
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=read-only
ReadWritePaths=/opt/pm-os /opt/workspace /home/pm-os

[Install]
WantedBy=multi-user.target
EOF

    # Start service
    sudo systemctl daemon-reload
    sudo systemctl enable pm-os
    sudo systemctl start pm-os

    echo "Service started!"
    sleep 2
    sudo systemctl status pm-os --no-pager
  '

# Get internal IP
INTERNAL_IP=$(gcloud compute instances describe ${INSTANCE} \
  --project=${PROJECT_ID} \
  --zone=${ZONE} \
  --format='get(networkInterfaces[0].networkIP)')

echo ""
echo "=== Deployment complete ==="
echo "Access via VPN: http://${INTERNAL_IP}"
