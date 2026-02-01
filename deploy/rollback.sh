#!/bin/bash
# Rollback PM OS to the previous deployment slot
# This instantly switches nginx back to the standby slot
set -e

PROJECT_ID="fine-pm-em-staff"
ZONE="europe-west1-b"
INSTANCE="pm-os"

echo "=== Rolling back PM OS ==="

gcloud compute ssh ${INSTANCE} \
  --project=${PROJECT_ID} \
  --zone=${ZONE} \
  --tunnel-through-iap \
  --command='
    set -e

    # Determine current active slot
    ACTIVE_PORT=$(grep -oP "server 127.0.0.1:\K\d+" /etc/nginx/sites-enabled/pm-os | head -1)

    if [ "$ACTIVE_PORT" = "8080" ]; then
        ACTIVE_SLOT="blue"
        ROLLBACK_SLOT="green"
        ROLLBACK_PORT=8081
        ROLLBACK_SERVICE="pm-os-green"
    else
        ACTIVE_SLOT="green"
        ROLLBACK_SLOT="blue"
        ROLLBACK_PORT=8080
        ROLLBACK_SERVICE="pm-os-blue"
    fi

    echo "Current active slot: $ACTIVE_SLOT (port $ACTIVE_PORT)"
    echo "Rolling back to: $ROLLBACK_SLOT (port $ROLLBACK_PORT)"

    # Check if rollback slot is running
    if ! systemctl is-active $ROLLBACK_SERVICE > /dev/null 2>&1; then
        echo "Starting rollback slot..."
        sudo systemctl start $ROLLBACK_SERVICE
        sleep 2
    fi

    # Health check the rollback slot
    echo "Checking rollback slot health..."
    if ! curl -sf http://127.0.0.1:$ROLLBACK_PORT/api/health > /dev/null 2>&1; then
        echo "ERROR: Rollback slot is not healthy!"
        exit 1
    fi
    echo "Rollback slot is healthy"

    # Switch nginx
    echo "Switching traffic..."
    sudo sed -i "s/server 127.0.0.1:[0-9]*/server 127.0.0.1:$ROLLBACK_PORT/" /etc/nginx/sites-enabled/pm-os
    sudo nginx -t
    sudo nginx -s reload

    echo ""
    echo "=== Rollback Complete ==="
    echo "Active slot: $ROLLBACK_SLOT (port $ROLLBACK_PORT)"
    echo "Standby slot: $ACTIVE_SLOT (port $ACTIVE_PORT)"
  '

echo ""
echo "Rollback complete!"
