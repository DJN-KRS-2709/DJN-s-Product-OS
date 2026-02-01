#!/bin/bash
# One-time setup for blue-green deployments on PM OS VM
# Run this once to migrate from single-instance to blue-green deployment
set -e

echo "=== Setting up Blue-Green Deployment Infrastructure ==="

# Install nginx if not present
if ! command -v nginx &> /dev/null; then
    echo "Installing nginx..."
    sudo apt-get update
    sudo apt-get install -y nginx
fi

# Stop and disable old pm-os service
echo "Stopping old pm-os service..."
sudo systemctl stop pm-os 2>/dev/null || true
sudo systemctl disable pm-os 2>/dev/null || true

# Create app directories for both slots
echo "Creating app directories..."
sudo mkdir -p /opt/pm-os-blue
sudo mkdir -p /opt/pm-os-green

# Migrate existing app to blue slot if it exists
if [ -d /opt/pm-os ] && [ -f /opt/pm-os/server.js ]; then
    echo "Migrating existing app to blue slot..."
    sudo cp -r /opt/pm-os/* /opt/pm-os-blue/
    # Rebuild native modules for Linux
    cd /opt/pm-os-blue
    sudo -u pm-os npm rebuild node-pty
fi

# Ensure pm-os user exists
if ! id -u pm-os &>/dev/null; then
    echo "Creating pm-os service user..."
    sudo useradd --system --create-home --shell /bin/bash pm-os
fi

# Set ownership
sudo chown -R pm-os:pm-os /opt/pm-os-blue
sudo chown -R pm-os:pm-os /opt/pm-os-green
sudo chown -R pm-os:pm-os /opt/workspace 2>/dev/null || true

# Install systemd services
echo "Installing systemd services..."
sudo cp /tmp/pm-os-blue.service /etc/systemd/system/
sudo cp /tmp/pm-os-green.service /etc/systemd/system/
sudo systemctl daemon-reload

# Configure nginx
echo "Configuring nginx..."
sudo cp /tmp/nginx-pm-os.conf /etc/nginx/sites-available/pm-os
sudo ln -sf /etc/nginx/sites-available/pm-os /etc/nginx/sites-enabled/pm-os
sudo rm -f /etc/nginx/sites-enabled/default

# Test nginx config
sudo nginx -t

# Start nginx
sudo systemctl enable nginx
sudo systemctl restart nginx

# Start blue slot (if we have code there)
if [ -f /opt/pm-os-blue/server.js ]; then
    echo "Starting blue slot..."
    sudo systemctl enable pm-os-blue
    sudo systemctl start pm-os-blue

    # Wait for health check
    echo "Waiting for blue slot to be healthy..."
    for i in {1..30}; do
        if curl -sf http://127.0.0.1:8080/api/health > /dev/null 2>&1; then
            echo "Blue slot is healthy!"
            break
        fi
        sleep 1
    done
fi

echo ""
echo "=== Blue-Green Setup Complete ==="
echo "Active slot: blue (port 8080)"
echo "Standby slot: green (port 8081)"
echo "Nginx is now proxying port 80 to the active slot"
echo ""
echo "Check status:"
echo "  systemctl status pm-os-blue"
echo "  systemctl status pm-os-green"
echo "  systemctl status nginx"
