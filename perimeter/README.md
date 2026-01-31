# PM OS Perimeter Configuration

This directory contains configuration files for PRs to put PM OS behind the Spotify perimeter.

## Required PRs

### 1. DNS Configuration (io/dns-data)

**File:** `dns-data/pm-os.yaml`

Creates a CNAME record pointing `pm-os.spotify.net` to the edge-proxy.

```bash
# Clone and create PR
git clone git@ghe.spotify.net:io/dns-data.git
cd dns-data
# Copy pm-os.yaml to the appropriate location
# Create PR with title: "Add CNAME for pm-os.spotify.net"
```

### 2. Edge Proxy (edge/edge-config)

**File:** `edge-config/pm-os-perimeter.yaml`

Configures edge-proxy to forward traffic to the Web Enrichment Platform.

```bash
# Clone and create PR
git clone git@ghe.spotify.net:edge/edge-config.git
cd edge-config
# Copy to edge-control-service/exposed-services/
# Create PR with title: "Configure pm-os for internal access"
```

### 3. Web Enrichment Platform (www-infra/fringe)

**Files:**
- `fringe/site.yaml` - Site configuration
- `fringe/pm-os/verticals.yaml` - Vertical configuration

```bash
# Clone and create PR
git clone --recurse-submodules git@ghe.spotify.net:www-infra/fringe.git
cd fringe
# Copy files to verticals/pm-os/
# Create PR with title: "Create pm-os vertical"
```

## Oktaproxy Integration

For employee authentication, follow [Shield's Oktaproxy guide](https://backstage.spotify.net/docs/shield-docs/oktaproxy/).

Once behind Oktaproxy, the app will receive verified headers:
- `x-okta-user`: Employee username
- `x-okta-email`: Employee email

Update server.js to trust these headers instead of the `user` query param.

## Rollout Order

1. Merge dns-data PR (creates DNS record)
2. Merge edge-config PR (configures edge-proxy)
3. Merge fringe PR (configures WEP routing)
4. Wait ~30 minutes for propagation
5. Test at https://pm-os.spotify.net/
