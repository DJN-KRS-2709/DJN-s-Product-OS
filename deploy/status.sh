#!/bin/bash
# Check PM OS deployment status
set -e

PROJECT_ID="fine-pm-em-staff"
ZONE="europe-west1-b"
INSTANCE="pm-os"

echo "=== PM OS Deployment Status ==="

gcloud compute ssh ${INSTANCE} \
  --project=${PROJECT_ID} \
  --zone=${ZONE} \
  --tunnel-through-iap \
  --command='
    echo ""
    echo "=== Nginx Configuration ==="
    ACTIVE_PORT=$(grep -oP "server 127.0.0.1:\K\d+" /etc/nginx/sites-enabled/pm-os | head -1)
    if [ "$ACTIVE_PORT" = "8080" ]; then
        echo "Active slot: blue (port 8080)"
    else
        echo "Active slot: green (port 8081)"
    fi

    echo ""
    echo "=== Service Status ==="
    echo -n "pm-os-blue:  "
    systemctl is-active pm-os-blue 2>/dev/null || echo "not running"
    echo -n "pm-os-green: "
    systemctl is-active pm-os-green 2>/dev/null || echo "not running"
    echo -n "nginx:       "
    systemctl is-active nginx 2>/dev/null || echo "not running"

    echo ""
    echo "=== Health Checks ==="
    echo -n "Blue (8080):  "
    curl -sf http://127.0.0.1:8080/api/health 2>/dev/null && echo "" || echo "unhealthy"
    echo -n "Green (8081): "
    curl -sf http://127.0.0.1:8081/api/health 2>/dev/null && echo "" || echo "unhealthy"
    echo -n "Public (80):  "
    curl -sf http://127.0.0.1:80/api/health 2>/dev/null && echo "" || echo "unhealthy"

    echo ""
    echo "=== Disk Usage ==="
    echo "Blue slot:  $(du -sh /opt/pm-os-blue 2>/dev/null | cut -f1 || echo "not deployed")"
    echo "Green slot: $(du -sh /opt/pm-os-green 2>/dev/null | cut -f1 || echo "not deployed")"
  '
