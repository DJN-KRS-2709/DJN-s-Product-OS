# Product Operating System

A local dashboard for managing product bets, tasks, and team coordination.

## Quick Start

Run the setup script to install everything automatically:

```bash
cd ui
./setup.sh
```

This will:
- Install Homebrew (if needed)
- Install Node.js (if needed)
- Install npm dependencies
- Create `.env.local` template

Then start the server:

```bash
npm run dev
```

Open http://localhost:5847 in your browser.

---

## Manual Setup

If you prefer to set things up manually, or if the script doesn't work for your system:

## Prerequisites

### 1. Install Node.js

Node.js is required to run this application. It includes npm (Node Package Manager) which we use to install dependencies.

**macOS (recommended method):**

Open Terminal (press `Cmd + Space`, type "Terminal", press Enter) and run:

```bash
# Install Homebrew (if you don't have it)
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"

# Install Node.js
brew install node
```

**Alternative - Download installer:**

1. Go to https://nodejs.org/
2. Download the **LTS** version (recommended)
3. Open the downloaded file and follow the installer

**Verify installation:**

```bash
node --version   # Should show v18 or higher
npm --version    # Should show 9 or higher
```

### 2. Clone the repository

```bash
cd ~/workspace  # or wherever you want to store projects
git clone <repository-url>
cd workspace
```

## Setup

### Environment Variables

Copy `.env.local.example` to `.env.local` and configure the required credentials.

#### Jira API Credentials

1. Go to https://id.atlassian.com/manage-profile/security/api-tokens
2. Click "Create API token"
3. Give it a label (e.g., "PM Workspace")
4. Copy the token and add it to `.env.local` along with your Jira email:

```
JIRA_EMAIL=your_email@spotify.com
JIRA_API_TOKEN=your_token_here
```

#### Google OAuth (for Calendar integration)

1. Go to https://console.cloud.google.com/apis/credentials
2. Create OAuth 2.0 credentials
3. Add the client ID and secret to `.env.local`:

```
GOOGLE_CLIENT_ID=your_client_id
GOOGLE_CLIENT_SECRET=your_client_secret
```

## Running

Open Terminal and navigate to the `ui` folder:

```bash
cd /path/to/workspace/ui
```

Install dependencies (only needed first time, or after pulling updates):

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

You should see output like:
```
PM Workspace API running at http://localhost:3001
Terminal WebSocket available at ws://localhost:3001/terminal

  VITE v7.x.x  ready in XXX ms

  ➜  Local:   http://localhost:5847/
```

Open http://localhost:5847 in your browser.

To stop the server, press `Ctrl + C` in the Terminal.

## Troubleshooting

### "command not found: node" or "command not found: npm"

Node.js is not installed or not in your PATH. Follow the installation steps above.

### "EACCES permission denied"

Don't use `sudo` with npm. Instead, fix npm permissions:
```bash
sudo chown -R $(whoami) ~/.npm
```

### Port already in use

Another process is using port 3001 or 5847. Kill it:
```bash
lsof -i :3001 | grep LISTEN | awk '{print $2}' | xargs kill
lsof -i :5847 | grep LISTEN | awk '{print $2}' | xargs kill
```

### Calendar not loading

1. Check that `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set in `.env.local`
2. Verify the redirect URI in Google Cloud Console matches: `http://localhost:3001/api/auth/google/callback`
3. Make sure Google Calendar API is enabled in your Google Cloud project

