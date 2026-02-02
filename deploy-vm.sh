#!/bin/bash
# Deploy PM OS to internal GCP VM with blue-green deployments
# Zero-downtime deployments using nginx as a reverse proxy
set -e

PROJECT_ID="fine-pm-em-staff"
ZONE="europe-west1-b"
INSTANCE="pm-os"

echo "=== Deploying PM OS to VM (Blue-Green) ==="

# Build the frontend first
echo "Building frontend..."
npm run build

# Clean up macOS dot files (._* Apple Double files, .DS_Store)
echo "Cleaning up macOS dot files..."
find . -name '._*' -delete 2>/dev/null || true
find . -name '.DS_Store' -delete 2>/dev/null || true

# Create a tarball of the app (including node_modules for internal packages, no macOS xattrs)
# Note: We include node_modules because @spotify-internal packages require npm auth
# Native modules will be rebuilt on the VM
echo "Packaging app..."
tar --exclude='.git' --exclude='._*' --exclude='.DS_Store' --exclude='.env.local' --exclude='workspace-data' --no-xattrs -czf /tmp/pm-os.tar.gz .

# Copy to VM via IAP tunnel (since no external IP)
echo "Copying to VM..."
gcloud compute scp /tmp/pm-os.tar.gz ${INSTANCE}:/tmp/pm-os.tar.gz \
  --project=${PROJECT_ID} \
  --zone=${ZONE} \
  --tunnel-through-iap

# Copy deploy configs
echo "Copying deployment configs..."
gcloud compute scp deploy/nginx-pm-os.conf ${INSTANCE}:/tmp/nginx-pm-os.conf \
  --project=${PROJECT_ID} \
  --zone=${ZONE} \
  --tunnel-through-iap

gcloud compute scp deploy/pm-os-blue.service ${INSTANCE}:/tmp/pm-os-blue.service \
  --project=${PROJECT_ID} \
  --zone=${ZONE} \
  --tunnel-through-iap

gcloud compute scp deploy/pm-os-green.service ${INSTANCE}:/tmp/pm-os-green.service \
  --project=${PROJECT_ID} \
  --zone=${ZONE} \
  --tunnel-through-iap

gcloud compute scp deploy/setup-blue-green.sh ${INSTANCE}:/tmp/setup-blue-green.sh \
  --project=${PROJECT_ID} \
  --zone=${ZONE} \
  --tunnel-through-iap

# Copy gcloud credentials for Claude Code (uses user's credentials for Vertex AI)
echo "Copying gcloud credentials..."
if [ -f ~/.config/gcloud/application_default_credentials.json ]; then
  gcloud compute scp ~/.config/gcloud/application_default_credentials.json ${INSTANCE}:/tmp/adc.json \
    --project=${PROJECT_ID} \
    --zone=${ZONE} \
    --tunnel-through-iap
fi
if [ -f ~/.config/gcloud/credentials.db ]; then
  gcloud compute scp ~/.config/gcloud/credentials.db ${INSTANCE}:/tmp/credentials.db \
    --project=${PROJECT_ID} \
    --zone=${ZONE} \
    --tunnel-through-iap
fi

# Deploy on VM with blue-green strategy
echo "Installing on VM..."
gcloud compute ssh ${INSTANCE} \
  --project=${PROJECT_ID} \
  --zone=${ZONE} \
  --tunnel-through-iap \
  --command='
    set -e

    # Check if blue-green is set up
    if [ ! -f /etc/nginx/sites-enabled/pm-os ]; then
        echo "First-time setup: initializing blue-green deployment infrastructure..."
        chmod +x /tmp/setup-blue-green.sh
        /tmp/setup-blue-green.sh
    fi

    # Determine which slot is currently active by checking nginx config
    ACTIVE_PORT=$(grep -oP "server 127.0.0.1:\K\d+" /etc/nginx/sites-enabled/pm-os | head -1)

    if [ "$ACTIVE_PORT" = "8080" ]; then
        ACTIVE_SLOT="blue"
        DEPLOY_SLOT="green"
        DEPLOY_PORT=8081
        DEPLOY_DIR="/opt/pm-os-green"
        DEPLOY_SERVICE="pm-os-green"
        OLD_SERVICE="pm-os-blue"
    else
        ACTIVE_SLOT="green"
        DEPLOY_SLOT="blue"
        DEPLOY_PORT=8080
        DEPLOY_DIR="/opt/pm-os-blue"
        DEPLOY_SERVICE="pm-os-blue"
        OLD_SERVICE="pm-os-green"
    fi

    echo "Active slot: $ACTIVE_SLOT (port $ACTIVE_PORT)"
    echo "Deploying to: $DEPLOY_SLOT (port $DEPLOY_PORT)"

    # Install Node.js if not present
    if ! command -v node &> /dev/null; then
        curl -fsSL https://deb.nodesource.com/setup_22.x | sudo bash -
        sudo apt-get install -y nodejs git
    fi

    # Ensure pm-os user exists
    if ! id -u pm-os &>/dev/null; then
        sudo useradd --system --create-home --shell /bin/bash pm-os
    fi
    SERVICE_USER="pm-os"
    SERVICE_HOME="/home/pm-os"

    # Stop the target slot if running (it shouldnt be serving traffic)
    echo "Stopping $DEPLOY_SLOT slot..."
    sudo systemctl stop $DEPLOY_SERVICE 2>/dev/null || true

    # Deploy to the inactive slot
    echo "Deploying to $DEPLOY_DIR..."
    sudo rm -rf $DEPLOY_DIR
    sudo mkdir -p $DEPLOY_DIR
    sudo tar -xzf /tmp/pm-os.tar.gz -C $DEPLOY_DIR
    sudo chown -R ${SERVICE_USER}:${SERVICE_USER} $DEPLOY_DIR

    # Rebuild native modules for Linux (node_modules included in tarball)
    # node-pty requires platform-specific binaries that must be compiled on Linux
    echo "Rebuilding native modules..."
    cd $DEPLOY_DIR
    sudo -u ${SERVICE_USER} npm rebuild node-pty

    # Ensure workspace directory exists
    sudo mkdir -p /opt/workspace
    sudo chown -R ${SERVICE_USER}:${SERVICE_USER} /opt/workspace

    # Clean up macOS dot files from workspace
    sudo find /opt/workspace -name "._*" -delete 2>/dev/null || true
    sudo find /opt/workspace -name ".DS_Store" -delete 2>/dev/null || true

    # Install/update Claude Code if needed
    if ! command -v claude &> /dev/null; then
        echo "Installing Claude Code..."
        sudo npm install -g @anthropic-ai/claude-code
    fi

    # Configure Claude Code settings (always ensure correct config)
    CLAUDE_DIR="${SERVICE_HOME}/.claude"
    echo "Configuring Claude Code for Spotify trial..."
    sudo mkdir -p "$CLAUDE_DIR"
    sudo tee "$CLAUDE_DIR/settings.json" > /dev/null << CLAUDE_EOF
{
  "model": "claude-opus-4-5@20251101",
  "env": {
    "CLAUDE_CODE_USE_VERTEX": "1",
    "CLOUD_ML_REGION": "global",
    "VERTEX_REGION_CLAUDE_3_5_HAIKU": "europe-west1",
    "ANTHROPIC_VERTEX_PROJECT_ID": "spotify-claude-code-trial"
  }
}
CLAUDE_EOF
    sudo chown -R ${SERVICE_USER}:${SERVICE_USER} "$CLAUDE_DIR"

    # Install gcloud credentials for Claude Code
    GCLOUD_DIR="${SERVICE_HOME}/.config/gcloud"
    sudo mkdir -p "$GCLOUD_DIR"
    if [ -f /tmp/adc.json ]; then
        echo "Installing gcloud credentials..."
        sudo cp /tmp/adc.json "$GCLOUD_DIR/application_default_credentials.json"
        sudo chmod 600 "$GCLOUD_DIR/application_default_credentials.json"
        sudo rm -f /tmp/adc.json
    fi
    if [ -f /tmp/credentials.db ]; then
        sudo cp /tmp/credentials.db "$GCLOUD_DIR/credentials.db"
        sudo chmod 600 "$GCLOUD_DIR/credentials.db"
        sudo rm -f /tmp/credentials.db
    fi
    sudo chown -R ${SERVICE_USER}:${SERVICE_USER} "$GCLOUD_DIR"

    # Also copy credentials to root for terminal access
    sudo mkdir -p /root/.config/gcloud
    sudo cp "$GCLOUD_DIR/application_default_credentials.json" /root/.config/gcloud/ 2>/dev/null || true
    sudo cp "$GCLOUD_DIR/credentials.db" /root/.config/gcloud/ 2>/dev/null || true
    sudo chown root:root /root/.config/gcloud/application_default_credentials.json 2>/dev/null || true
    sudo chown root:root /root/.config/gcloud/credentials.db 2>/dev/null || true
    sudo chmod 600 /root/.config/gcloud/application_default_credentials.json 2>/dev/null || true
    sudo chmod 600 /root/.config/gcloud/credentials.db 2>/dev/null || true

    # Configure MCP servers (always ensure they are set up)
    echo "Configuring MCP servers..."
    sudo -u ${SERVICE_USER} claude mcp add --transport http google-drive-mcp https://mcp-gateway.spotify.net/google-drive-mcp 2>/dev/null || true
    sudo -u ${SERVICE_USER} claude mcp add --transport http ghe-mcp https://ghe-mcp.spotify.net/mcp 2>/dev/null || true
    sudo -u ${SERVICE_USER} claude mcp add --transport http atlassian-mcp https://mcp-gateway.spotify.net/atlassian-mcp 2>/dev/null || true
    sudo -u ${SERVICE_USER} claude mcp add --transport http bigquery-mcp https://mcp-gateway.spotify.net/bigquery-mcp 2>/dev/null || true
    sudo -u ${SERVICE_USER} claude mcp add --transport http aika-search-mcp https://mcp-gateway.spotify.net/aika-search-mcp 2>/dev/null || true

    # Copy Claude plugins
    if [ -d $DEPLOY_DIR/.claude/plugins ]; then
        echo "Installing Claude plugins..."
        sudo cp -r $DEPLOY_DIR/.claude/plugins ${CLAUDE_DIR}/
        sudo cp -f $DEPLOY_DIR/.claude/settings.local.json ${CLAUDE_DIR}/ 2>/dev/null || true
        sudo chown -R ${SERVICE_USER}:${SERVICE_USER} ${CLAUDE_DIR}
    fi

    # Ensure systemd services are installed
    sudo cp /tmp/pm-os-blue.service /etc/systemd/system/
    sudo cp /tmp/pm-os-green.service /etc/systemd/system/
    sudo systemctl daemon-reload

    # Start the new slot
    echo "Starting $DEPLOY_SLOT slot..."
    sudo systemctl start $DEPLOY_SERVICE

    # Health check the new instance
    echo "Running health check on port $DEPLOY_PORT..."
    HEALTH_OK=false
    for i in {1..30}; do
        if curl -sf http://127.0.0.1:$DEPLOY_PORT/api/health > /dev/null 2>&1; then
            echo "Health check passed!"
            HEALTH_OK=true
            break
        fi
        echo "Waiting for health check... ($i/30)"
        sleep 1
    done

    if [ "$HEALTH_OK" = false ]; then
        echo "ERROR: Health check failed after 30 seconds!"
        echo "Checking service logs..."
        sudo journalctl -u $DEPLOY_SERVICE --no-pager -n 50
        exit 1
    fi

    # Switch nginx to point to the new slot
    echo "Switching traffic to $DEPLOY_SLOT slot..."
    sudo sed -i "s/server 127.0.0.1:[0-9]*/server 127.0.0.1:$DEPLOY_PORT/" /etc/nginx/sites-enabled/pm-os

    # Validate nginx config before reload
    sudo nginx -t

    # Reload nginx (graceful, no dropped connections)
    sudo nginx -s reload

    echo ""
    echo "=== Deployment Complete ==="
    echo "Active slot: $DEPLOY_SLOT (port $DEPLOY_PORT)"
    echo "Standby slot: $ACTIVE_SLOT (port $ACTIVE_PORT)"

    # Optionally stop the old slot to free resources
    # Uncomment the next line if you want to stop the old slot after switchover
    # echo "Stopping old slot..." && sudo systemctl stop $OLD_SERVICE

    # Keep the old slot running as a hot standby for instant rollback
    echo "Old slot ($ACTIVE_SLOT) kept running as hot standby for rollback"

    # Show status
    echo ""
    echo "Service status:"
    systemctl is-active pm-os-blue && echo "  pm-os-blue: running on port 8080" || echo "  pm-os-blue: stopped"
    systemctl is-active pm-os-green && echo "  pm-os-green: running on port 8081" || echo "  pm-os-green: stopped"
    systemctl is-active nginx && echo "  nginx: running" || echo "  nginx: stopped"
  '

# Get internal IP
INTERNAL_IP=$(gcloud compute instances describe ${INSTANCE} \
  --project=${PROJECT_ID} \
  --zone=${ZONE} \
  --format='get(networkInterfaces[0].networkIP)')

echo ""
echo "=== Deployment complete ==="
echo "Access via VPN: http://${INTERNAL_IP}"
echo "Access via DNS: http://pm-os.spotify.net"
