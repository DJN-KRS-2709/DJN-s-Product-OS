# PM OS Custom URL Setup

PM OS uses a simple DNS A record for internal access via VPN.

## URL: `http://pm-os.spotify.net`

Accessible on VPN only. No edge-proxy or perimeter required.

## DNS PR Required

Create a PR to [io/dns-data](https://ghe.spotify.net/io/dns-data):

**File to edit:** `include/spotify.net/hosts.manual`

**Add this line:**
```
pm-os                     A        10.132.0.3
```

### Steps:

```bash
# Clone the repo
git clone git@ghe.spotify.net:io/dns-data.git
cd dns-data

# Create a branch
git checkout -b add-pm-os-dns

# Edit the file
# Add the line above to include/spotify.net/hosts.manual

# Commit and push
git add .
git commit -m "Add DNS A record for pm-os.spotify.net"
git push -u origin add-pm-os-dns

# Create PR via GHE UI
```

### After PR is merged:
- DNS propagation takes ~15-30 minutes
- Access via: `http://pm-os.spotify.net` (on VPN)

## Notes

- **VPN required** - This is an internal IP, only accessible on Spotify VPN
- **No HTTPS** - For HTTPS, you'd need edge-proxy (more complex setup)
- **Static IP** - If the VM IP changes, the DNS record needs updating

## Future: Full Perimeter (if needed)

If PM OS becomes a team tool needing:
- HTTPS
- Oktaproxy authentication
- Public access

Then migrate to GKE + edge-proxy + fringe. See [Web Golden Path](https://ghe.spotify.net/golden-path/web-golden-path).
