#!/bin/bash

# PM OS Installer
# Downloads and installs the PM OS desktop app

set -e

# Colors for output
GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m' # No Color

# Configuration
APP_NAME="PM OS"
VERSION="1.0.0"
BASE_URL="https://snow.spotify.net/s/pm-os"
INSTALL_DIR="/Applications"

echo ""
echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "${BLUE}                      PM OS Installer                        ${NC}"
echo -e "${BLUE}        Product management, reimagined for AI.               ${NC}"
echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo ""

# Detect architecture
ARCH=$(uname -m)
if [ "$ARCH" = "arm64" ]; then
    DMG_NAME="PM OS-${VERSION}-arm64.dmg"
    ARCH_DISPLAY="Apple Silicon"
elif [ "$ARCH" = "x86_64" ]; then
    DMG_NAME="PM OS-${VERSION}-x64.dmg"
    ARCH_DISPLAY="Intel"
else
    echo -e "${RED}✗${NC} Unsupported architecture: $ARCH"
    echo "  PM OS requires a Mac with Apple Silicon or Intel processor."
    exit 1
fi

DOWNLOAD_URL="${BASE_URL}/${DMG_NAME// /%20}"
echo -e "  ${BLUE}Detected:${NC} macOS ($ARCH_DISPLAY)"
echo ""

# Check if already installed
if [ -d "$INSTALL_DIR/$APP_NAME.app" ]; then
    echo -e "${YELLOW}PM OS is already installed.${NC}"
    echo ""
    read -p "Do you want to reinstall? (y/N) " -n 1 -r
    echo
    if [[ ! $REPLY =~ ^[Yy]$ ]]; then
        echo -e "Opening existing installation..."
        open "$INSTALL_DIR/$APP_NAME.app"
        exit 0
    fi
    echo -e "${BLUE}→${NC} Removing old version..."
    rm -rf "$INSTALL_DIR/$APP_NAME.app"
fi

# Step 1: Download
echo -e "${YELLOW}[1/3]${NC} Downloading PM OS..."
TEMP_DIR=$(mktemp -d)
DMG_PATH="$TEMP_DIR/$DMG_NAME"

if ! curl -fSL --progress-bar "$DOWNLOAD_URL" -o "$DMG_PATH"; then
    echo -e "${RED}✗${NC} Download failed."
    echo ""
    echo "  Trying alternative: direct GitHub download..."
    echo "  If this fails, download manually from:"
    echo "  https://github.com/jamals/pm-os/releases"
    rm -rf "$TEMP_DIR"
    exit 1
fi
echo -e "  ${GREEN}✓${NC} Downloaded"

# Step 2: Mount and install
echo ""
echo -e "${YELLOW}[2/3]${NC} Installing..."

# Mount the DMG
MOUNT_POINT=$(hdiutil attach "$DMG_PATH" -nobrowse -quiet | grep "/Volumes" | awk '{print $3}')

if [ -z "$MOUNT_POINT" ]; then
    # Try alternative parsing
    MOUNT_POINT="/Volumes/PM OS"
fi

if [ ! -d "$MOUNT_POINT" ]; then
    echo -e "${RED}✗${NC} Failed to mount disk image"
    rm -rf "$TEMP_DIR"
    exit 1
fi

# Copy app to Applications
cp -R "$MOUNT_POINT/$APP_NAME.app" "$INSTALL_DIR/"
echo -e "  ${GREEN}✓${NC} Installed to $INSTALL_DIR"

# Unmount
hdiutil detach "$MOUNT_POINT" -quiet 2>/dev/null || true

# Cleanup
rm -rf "$TEMP_DIR"

# Step 3: Remove quarantine (so it opens without Gatekeeper warning)
echo ""
echo -e "${YELLOW}[3/3]${NC} Finishing up..."
xattr -rd com.apple.quarantine "$INSTALL_DIR/$APP_NAME.app" 2>/dev/null || true
echo -e "  ${GREEN}✓${NC} Ready to launch"

# Done!
echo ""
echo -e "${GREEN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "${GREEN}                  Installation complete!                     ${NC}"
echo -e "${GREEN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo ""
echo -e "  ${BLUE}Installed at:${NC}  $INSTALL_DIR/$APP_NAME.app"
echo ""
echo -e "  ${YELLOW}Next steps:${NC}"
echo -e "  1. PM OS will open automatically"
echo -e "  2. Connect your Jira and Calendar in Settings"
echo -e "  3. Open the Terminal tab to talk to AI"
echo ""

# Open the app
echo -e "${BLUE}→${NC} Launching PM OS..."
open "$INSTALL_DIR/$APP_NAME.app"

echo ""
echo -e "  ${GREEN}Enjoy! 🚀${NC}"
echo ""
