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

# Try direct download first (works if user has browser session cookies)
DOWNLOAD_SUCCESS=false

# Check if running with piped input (curl | bash) - can't do interactive auth
if [ -t 0 ]; then
    # Interactive mode - try download, fall back to browser
    if curl -fsSL --connect-timeout 10 "$DOWNLOAD_URL" -o "$DMG_PATH" 2>/dev/null; then
        # Check if we got HTML (auth page) instead of DMG
        if file "$DMG_PATH" | grep -q "HTML"; then
            rm -f "$DMG_PATH"
        else
            DOWNLOAD_SUCCESS=true
        fi
    fi
fi

# If direct download failed, use browser-based flow
if [ "$DOWNLOAD_SUCCESS" = false ]; then
    echo ""
    echo -e "  ${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo -e "  ${BLUE}  Authentication required                              ${NC}"
    echo -e "  ${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo ""
    echo -e "  A browser window will open. Please:"
    echo ""
    echo -e "    ${YELLOW}1.${NC} Sign in with your ${GREEN}Spotify Google account${NC}"
    echo -e "    ${YELLOW}2.${NC} Click the download button for ${GREEN}$ARCH_DISPLAY${NC}"
    echo -e "    ${YELLOW}3.${NC} Wait for download to complete"
    echo -e "    ${YELLOW}4.${NC} ${GREEN}Come back here${NC} — the installer will continue automatically"
    echo ""
    echo -e "  ${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo ""
    # Only wait for keypress if running interactively
    if [ -t 0 ]; then
        read -p "  Press Enter to open the browser..."
    else
        echo -e "  Opening browser in 2 seconds..."
        sleep 2
    fi

    # Open the dedicated download page
    open "$BASE_URL/download.html"

    echo ""
    echo -e "  ${YELLOW}⏳ Waiting for download...${NC}"
    echo -e "  Looking for: ${BLUE}$DMG_NAME${NC} in ~/Downloads"
    echo ""
    echo -e "  ${GREEN}Don't close this window!${NC}"
    echo ""

    DOWNLOADS_DIR="$HOME/Downloads"
    MAX_WAIT=300  # 5 minutes
    WAITED=0

    while [ $WAITED -lt $MAX_WAIT ]; do
        # Check for the DMG in Downloads
        if [ -f "$DOWNLOADS_DIR/$DMG_NAME" ]; then
            # Wait a bit for download to complete
            sleep 2
            # Check if file is still being written
            SIZE1=$(stat -f%z "$DOWNLOADS_DIR/$DMG_NAME" 2>/dev/null || echo "0")
            sleep 2
            SIZE2=$(stat -f%z "$DOWNLOADS_DIR/$DMG_NAME" 2>/dev/null || echo "0")

            if [ "$SIZE1" = "$SIZE2" ] && [ "$SIZE1" != "0" ]; then
                cp "$DOWNLOADS_DIR/$DMG_NAME" "$DMG_PATH"
                DOWNLOAD_SUCCESS=true
                echo -e "  ${GREEN}✓${NC} Found downloaded file"
                break
            fi
        fi

        sleep 2
        WAITED=$((WAITED + 2))

        # Show progress every 10 seconds
        if [ $((WAITED % 10)) -eq 0 ]; then
            echo -e "  ... still waiting (${WAITED}s)"
        fi
    done

    if [ "$DOWNLOAD_SUCCESS" = false ]; then
        echo -e "${RED}✗${NC} Download not detected."
        echo ""
        echo "  If you downloaded the file, you can install manually:"
        echo "  1. Double-click the DMG in your Downloads folder"
        echo "  2. Drag PM OS to Applications"
        echo ""
        rm -rf "$TEMP_DIR"
        exit 1
    fi
fi

echo -e "  ${GREEN}✓${NC} Downloaded"

# Step 2: Mount and install
echo ""
echo -e "${YELLOW}[2/3]${NC} Installing..."

# Mount the DMG
MOUNT_OUTPUT=$(hdiutil attach "$DMG_PATH" -nobrowse 2>&1)

# Parse mount point - it's the last field after /Volumes/
MOUNT_POINT=$(echo "$MOUNT_OUTPUT" | grep "/Volumes/" | sed 's/.*\(\/Volumes\/.*\)/\1/' | tail -1)

if [ -z "$MOUNT_POINT" ] || [ ! -d "$MOUNT_POINT" ]; then
    # Try common mount point names
    for try_mount in "/Volumes/PM OS ${VERSION}" "/Volumes/PM OS" "/Volumes/PM OS-${VERSION}"; do
        if [ -d "$try_mount" ]; then
            MOUNT_POINT="$try_mount"
            break
        fi
    done
fi

if [ ! -d "$MOUNT_POINT" ]; then
    echo -e "${RED}✗${NC} Failed to mount disk image"
    echo "  Mount output: $MOUNT_OUTPUT"
    rm -rf "$TEMP_DIR"
    exit 1
fi

# Copy app to Applications
if [ -d "$MOUNT_POINT/$APP_NAME.app" ]; then
    cp -R "$MOUNT_POINT/$APP_NAME.app" "$INSTALL_DIR/"
else
    # Try finding the .app file
    APP_FOUND=$(find "$MOUNT_POINT" -maxdepth 1 -name "*.app" -print -quit)
    if [ -n "$APP_FOUND" ]; then
        cp -R "$APP_FOUND" "$INSTALL_DIR/$APP_NAME.app"
    else
        echo -e "${RED}✗${NC} Could not find app in disk image"
        hdiutil detach "$MOUNT_POINT" -quiet 2>/dev/null || true
        rm -rf "$TEMP_DIR"
        exit 1
    fi
fi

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
