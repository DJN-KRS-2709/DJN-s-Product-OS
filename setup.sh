#!/bin/bash

# PM Workspace UI Setup Script
# This script installs all prerequisites and sets up the development environment

set -e

echo "=================================="
echo "  PM Workspace UI Setup"
echo "=================================="
echo ""

# Detect OS
OS="$(uname -s)"
if [[ "$OS" != "Darwin" ]]; then
  echo "Warning: This script is optimized for macOS."
  echo "For other operating systems, please install Node.js manually from https://nodejs.org/"
  echo ""
fi

# Check for Homebrew (macOS)
if [[ "$OS" == "Darwin" ]]; then
  echo "Checking for Homebrew..."
  if ! command -v brew &> /dev/null; then
    echo "Homebrew not found. Installing..."
    /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"

    # Add Homebrew to PATH for Apple Silicon Macs
    if [[ -f /opt/homebrew/bin/brew ]]; then
      eval "$(/opt/homebrew/bin/brew shellenv)"
      echo 'eval "$(/opt/homebrew/bin/brew shellenv)"' >> ~/.zprofile
    fi
    echo "Homebrew installed successfully!"
  else
    echo "Homebrew is already installed."
  fi
  echo ""
fi

# Check for Node.js
echo "Checking for Node.js..."
if ! command -v node &> /dev/null; then
  echo "Node.js not found. Installing..."
  if [[ "$OS" == "Darwin" ]]; then
    brew install node
  else
    echo "Please install Node.js from https://nodejs.org/"
    exit 1
  fi
  echo "Node.js installed successfully!"
else
  NODE_VERSION=$(node --version)
  echo "Node.js is already installed: $NODE_VERSION"
fi
echo ""

# Check Node.js version
NODE_MAJOR_VERSION=$(node --version | cut -d. -f1 | tr -d 'v')
if [[ "$NODE_MAJOR_VERSION" -lt 18 ]]; then
  echo "Warning: Node.js version 18 or higher is recommended."
  echo "Current version: $(node --version)"
  echo "Run 'brew upgrade node' to update."
  echo ""
fi

# Check for npm
echo "Checking for npm..."
if ! command -v npm &> /dev/null; then
  echo "npm not found. This should have been installed with Node.js."
  echo "Please reinstall Node.js."
  exit 1
else
  echo "npm is installed: $(npm --version)"
fi
echo ""

# Clean up macOS dot files (._* Apple Double files, .DS_Store)
echo "Cleaning up macOS dot files..."
find . -name '._*' -delete 2>/dev/null || true
find . -name '.DS_Store' -delete 2>/dev/null || true
echo "Dot files cleaned up."
echo ""

# Install npm dependencies
echo "Installing npm dependencies..."
npm install
echo "Dependencies installed successfully!"
echo ""

# Detect workspace directory
WORKSPACE_DIR="$HOME/workspace"
WORKSPACE_LINE=""
if [[ -d "$WORKSPACE_DIR/.git" ]]; then
  WORKSPACE_LINE="WORKSPACE_ROOT=$WORKSPACE_DIR"
  echo "Detected workspace at $WORKSPACE_DIR"
elif [[ -d "$WORKSPACE_DIR" ]]; then
  WORKSPACE_LINE="WORKSPACE_ROOT=$WORKSPACE_DIR"
  echo "Found workspace directory at $WORKSPACE_DIR (not a git repo)"
else
  WORKSPACE_LINE="# WORKSPACE_ROOT=$HOME/workspace"
  echo "No workspace directory found at $WORKSPACE_DIR"
  echo "Run the install script first, or clone your workspace repo manually."
fi
echo ""

# Create .env.local if it doesn't exist
if [[ ! -f .env.local ]]; then
  if [[ -f .env.local.example ]]; then
    echo "Creating .env.local from template..."
    cp .env.local.example .env.local
    # Add workspace root if not already in the template
    if ! grep -q "WORKSPACE_ROOT" .env.local; then
      echo "" >> .env.local
      echo "# Workspace directory (set by setup.sh)" >> .env.local
      echo "$WORKSPACE_LINE" >> .env.local
    fi
    echo ".env.local created. Please edit it with your credentials."
  else
    echo "Creating .env.local..."
    cat > .env.local << EOF
# Workspace directory (set by setup.sh)
$WORKSPACE_LINE

# Google OAuth credentials
# Get these from https://console.cloud.google.com/apis/credentials
GOOGLE_CLIENT_ID=your-client-id-here.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-secret-here

# Jira API credentials (for /report command)
# Get token from https://id.atlassian.com/manage-profile/security/api-tokens
JIRA_USER_EMAIL=your-email@company.com
JIRA_API_TOKEN=your-api-token-here
JIRA_BASE_URL=https://spotify.atlassian.net
EOF
    echo ".env.local created. Please edit it with your credentials."
  fi
else
  # Add WORKSPACE_ROOT if .env.local exists but doesn't have it
  if ! grep -q "WORKSPACE_ROOT" .env.local; then
    echo "" >> .env.local
    echo "# Workspace directory (added by setup.sh)" >> .env.local
    echo "$WORKSPACE_LINE" >> .env.local
    echo "Added WORKSPACE_ROOT to existing .env.local"
  else
    echo ".env.local already has WORKSPACE_ROOT configured."
  fi
fi
echo ""

# Summary
echo "=================================="
echo "  Setup Complete!"
echo "=================================="
echo ""
echo "Next steps:"
echo ""
echo "1. Edit .env.local with your credentials:"
echo "   open .env.local"
echo ""
echo "2. For Google Calendar integration:"
echo "   - Go to https://console.cloud.google.com/apis/credentials"
echo "   - Create OAuth 2.0 credentials (Web application)"
echo "   - Add redirect URI: http://localhost:31415/api/auth/google/callback"
echo "   - Copy Client ID and Secret to .env.local"
echo ""
echo "3. For Jira reporting (optional):"
echo "   - Go to https://id.atlassian.com/manage-profile/security/api-tokens"
echo "   - Create an API token"
echo "   - Add your email, token, and Jira URL to .env.local"
echo ""
echo "4. Start the development server:"
echo "   npm run dev"
echo ""
echo "5. Open http://localhost:5847 in your browser"
echo ""
