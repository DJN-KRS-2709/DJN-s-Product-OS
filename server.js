// Load .env.local from the same directory as server.js, not cwd
require('dotenv').config({ path: require('path').join(__dirname, '.env.local') });

// Debug logging at startup
console.log('=== Server Startup Debug ===');
console.log('__dirname:', __dirname);
console.log('process.cwd():', process.cwd());
console.log('NODE_ENV:', process.env.NODE_ENV);
console.log('ELECTRON_MODE:', process.env.ELECTRON_MODE);
console.log('WORKSPACE_ROOT env:', process.env.WORKSPACE_ROOT);
console.log('============================');

const express = require('express');
const cors = require('cors');
const fs = require('fs').promises;
const path = require('path');
const http = require('http');
const matter = require('gray-matter');
const { calendar } = require('@googleapis/calendar');
const { OAuth2Client } = require('google-auth-library');
const WebSocket = require('ws');
const pty = require('node-pty');
const { WebClient } = require('@slack/web-api');
const { SecretManagerServiceClient } = require('@google-cloud/secret-manager');
const { BigQuery } = require('@google-cloud/bigquery');
const chokidar = require('chokidar');
const { exec } = require('child_process');
const { rateLimiters } = require('./middleware/rateLimit');
const { Logger: logger, sanitizeObject } = require('./lib/logger');

const app = express();
const PORT = process.env.PORT || 31415;

// Workspace configuration: use WORKSPACE_ROOT directly, or clone from WORKSPACE_REPO
const WORKSPACE_REPO = process.env.WORKSPACE_REPO;
const WORKSPACE_ROOT = WORKSPACE_REPO
  ? path.join(__dirname, 'workspace-data')
  : process.env.WORKSPACE_ROOT;

// Auto-commit and push workspace changes (debounced)
let commitTimeout = null;
function scheduleCommitAndPush() {
  if (!WORKSPACE_REPO) return; // Only auto-commit when using repo mode

  if (commitTimeout) clearTimeout(commitTimeout);
  commitTimeout = setTimeout(async () => {
    try {
      const { execSync } = require('child_process');
      execSync('git add -A && git diff --cached --quiet || git commit -m "Auto-save changes" && git push', {
        cwd: WORKSPACE_ROOT,
        stdio: 'pipe'
      });
      console.log('Workspace changes committed and pushed');
    } catch (e) {
      console.error('Failed to commit/push workspace changes:', e.message);
    }
  }, 5000); // 5 second debounce
}

// Secret Manager configuration (shared across features)
let secretManagerClient = null;
let secretManagerAvailable = true; // Assume available until proven otherwise
let secretManagerCooldownUntil = 0; // Timestamp when cooldown ends
const SECRET_MANAGER_COOLDOWN_MS = 30000; // 30 second cooldown after failure

function getSecretManagerClient() {
  // Check if we're in cooldown period
  if (!secretManagerAvailable) {
    if (Date.now() < secretManagerCooldownUntil) {
      return null;
    }
    // Cooldown expired, try again
    console.log('Secret Manager cooldown expired, retrying...');
    secretManagerAvailable = true;
  }

  if (!secretManagerClient) {
    try {
      secretManagerClient = new SecretManagerServiceClient();
    } catch (e) {
      console.log('Secret Manager not available, falling back to local storage');
      secretManagerAvailable = false;
      secretManagerCooldownUntil = Date.now() + SECRET_MANAGER_COOLDOWN_MS;
      return null;
    }
  }
  return secretManagerClient;
}

// Timeout wrapper for Secret Manager calls (prevents hanging startup)
async function withTimeout(promise, ms, fallback = null) {
  let timeoutId;
  const timeout = new Promise((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error('Timeout')), ms);
  });
  try {
    const result = await Promise.race([promise, timeout]);
    clearTimeout(timeoutId);
    return result;
  } catch (e) {
    clearTimeout(timeoutId);
    if (e.message === 'Timeout') {
      console.log('Secret Manager request timed out, cooling down for 30s');
      secretManagerAvailable = false;
      secretManagerCooldownUntil = Date.now() + SECRET_MANAGER_COOLDOWN_MS;
    }
    return fallback;
  }
}

// Sync workspace repo on startup (clone if missing, pull if exists)
async function syncWorkspaceRepo() {
  if (!WORKSPACE_REPO) {
    // Using WORKSPACE_ROOT directly, no sync needed
    if (!process.env.WORKSPACE_ROOT) {
      throw new Error('Either WORKSPACE_REPO or WORKSPACE_ROOT must be set');
    }
    console.log(`Using workspace: ${WORKSPACE_ROOT}`);
    return;
  }

  const { execSync } = require('child_process');
  const workspaceDir = path.join(__dirname, 'workspace-data');

  try {
    await fs.access(path.join(workspaceDir, '.git'));
    // Repo exists, pull latest
    console.log('Pulling latest workspace data...');
    execSync('git pull', { cwd: workspaceDir, stdio: 'inherit' });
  } catch {
    // .git doesn't exist - remove directory if it exists and clone fresh
    try {
      await fs.rm(workspaceDir, { recursive: true, force: true });
    } catch {
      // Directory doesn't exist, that's fine
    }
    console.log(`Cloning workspace repo: ${WORKSPACE_REPO}`);
    execSync(`git clone ${WORKSPACE_REPO} workspace-data`, {
      cwd: __dirname,
      stdio: 'inherit'
    });
  }

  console.log(`Workspace synced: ${workspaceDir}`);
}

// Path safety helper - prevents directory traversal
function safePath(root, userPath) {
  // Strip leading slash so path.resolve treats it as relative to root
  const cleanPath = userPath.replace(/^\/+/, '');
  const resolved = path.resolve(root, cleanPath);
  if (!resolved.startsWith(path.resolve(root))) {
    throw Object.assign(new Error('Access denied'), { status: 403 });
  }
  return resolved;
}

// File helpers - local filesystem only
async function getFileContent(filePath) {
  const fullPath = safePath(WORKSPACE_ROOT, filePath);
  return await fs.readFile(fullPath, 'utf-8');
}

async function listDirectory(dirPath) {
  const fullPath = safePath(WORKSPACE_ROOT, dirPath);
  const items = await fs.readdir(fullPath);
  const result = [];
  for (const item of items) {
    const itemPath = path.join(fullPath, item);
    const stat = await fs.stat(itemPath);
    result.push({
      name: item,
      path: `${dirPath}/${item}`,
      isDirectory: stat.isDirectory()
    });
  }
  return result;
}

async function isDirectory(dirPath) {
  try {
    const fullPath = path.join(WORKSPACE_ROOT, dirPath);
    const stat = await fs.stat(fullPath);
    return stat.isDirectory();
  } catch {
    return false;
  }
}

// Helper to get per-user token path
// Uses ~/.pm-os/ directory for consistent storage across dev and Electron modes
function getTokensPath(username) {
  if (!username) return null;
  const homeDir = process.env.HOME || process.env.USERPROFILE || require('os').homedir();
  const configDir = path.join(homeDir, '.pm-os');
  // Ensure config directory exists (sync for simplicity in path getter)
  try {
    require('fs').mkdirSync(configDir, { recursive: true });
  } catch (e) {
    // Directory may already exist
  }
  return path.join(configDir, `google-tokens-${username}.json`);
}

// Frontend URL for redirects and CORS
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5847';
const BACKEND_URL = process.env.BACKEND_URL || `http://localhost:${PORT}`;

// Google OAuth2 configuration
// Client ID is public and can be safely hardcoded
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '789210833395-smp4r6e3e45kk03oqejdmset646kikqn.apps.googleusercontent.com';
const REDIRECT_URI = process.env.GOOGLE_REDIRECT_URI || `${BACKEND_URL}/api/auth/google/callback`;

// Google client secret - loaded from Secret Manager, env, or local file
let googleClientSecret = process.env.GOOGLE_CLIENT_SECRET || null;
let googleSecretLoadError = null; // Track last error for diagnostics

// Local file path for Google secret (fallback when Secret Manager unavailable)
const GOOGLE_SECRET_LOCAL_PATH = path.join(__dirname, '.google-oauth-secret');

// Load Google client secret - tries multiple sources
async function loadGoogleClientSecret(forceRetry = false) {
  // If already set from env, use that
  if (googleClientSecret) {
    return googleClientSecret;
  }

  // If force retry, reset cooldown to allow Secret Manager access
  if (forceRetry && !secretManagerAvailable) {
    console.log('Force retry: resetting Secret Manager cooldown');
    secretManagerAvailable = true;
  }

  // Try Secret Manager first
  const client = getSecretManagerClient();
  if (client) {
    try {
      const secretName = `projects/${getConfig('gcpProject')}/secrets/google-oauth-client-secret/versions/latest`;
      const result = await withTimeout(
        client.accessSecretVersion({ name: secretName }),
        8000 // 8 second timeout (increased from 5)
      );
      if (result) {
        const [version] = result;
        googleClientSecret = version.payload.data.toString('utf8');
        googleSecretLoadError = null;
        console.log('Loaded Google client secret from Secret Manager');
        // Also save locally as backup
        try {
          await fs.writeFile(GOOGLE_SECRET_LOCAL_PATH, googleClientSecret, 'utf8');
        } catch (e) {
          // Ignore write errors
        }
        return googleClientSecret;
      }
    } catch (e) {
      googleSecretLoadError = `Secret Manager: ${e.message}`;
      console.log('Could not load Google client secret from Secret Manager:', e.message);
    }
  } else {
    googleSecretLoadError = 'Secret Manager client not available';
  }

  // Try local file fallback
  try {
    const localSecret = await fs.readFile(GOOGLE_SECRET_LOCAL_PATH, 'utf8');
    if (localSecret && localSecret.trim()) {
      googleClientSecret = localSecret.trim();
      googleSecretLoadError = null;
      console.log('Loaded Google client secret from local file');
      return googleClientSecret;
    }
  } catch (e) {
    // No local file, that's ok
  }

  return null;
}

// Create OAuth client (will be initialized with secret later if needed)
let oauth2Client = new OAuth2Client(
  GOOGLE_CLIENT_ID,
  googleClientSecret,
  REDIRECT_URI
);

// Reinitialize OAuth client with secret
function initializeOAuthClient() {
  oauth2Client = new OAuth2Client(
    GOOGLE_CLIENT_ID,
    googleClientSecret,
    REDIRECT_URI
  );
}

// Slack configuration
// Option 1: Use a pre-configured user token (skip OAuth)
let slackUserToken = process.env.SLACK_USER_TOKEN || null;
// Option 2: OAuth flow (requires app setup)
let slackClientId = process.env.SLACK_CLIENT_ID || null;
let slackClientSecret = process.env.SLACK_CLIENT_SECRET || null;
const SLACK_REDIRECT_URI = process.env.SLACK_REDIRECT_URI || `${BACKEND_URL.replace(/^http:/, 'https:')}/api/auth/slack/callback`;

// Track preferred Slack auth mode per user: 'token' or 'oauth'
// Capped to prevent unbounded growth
const MAX_MAP_SIZE = 1000;
function cappedSet(map, key, value) {
  if (map.size >= MAX_MAP_SIZE && !map.has(key)) {
    const firstKey = map.keys().next().value;
    map.delete(firstKey);
  }
  map.set(key, value);
}
const slackAuthMode = new Map();

// OpenAI API configuration
let openaiApiKey = process.env.OPENAI_API_KEY || null;
const OPENAI_BASE_URL = 'https://api.openai.com/v1';

// Local file paths for Slack secrets (fallback when Secret Manager unavailable)
const SLACK_TOKEN_LOCAL_PATH = path.join(__dirname, '.slack-bot-token');
const SLACK_CLIENT_ID_LOCAL_PATH = path.join(__dirname, '.slack-client-id');
const SLACK_CLIENT_SECRET_LOCAL_PATH = path.join(__dirname, '.slack-client-secret');

// Load Slack credentials from Secret Manager (with timeout and local fallback)
async function loadSlackSecrets(forceRetry = false) {
  // If force retry, reset cooldown
  if (forceRetry && !secretManagerAvailable) {
    console.log('Slack secrets: Force retry, resetting Secret Manager cooldown');
    secretManagerAvailable = true;
  }

  const client = getSecretManagerClient();

  // Load Slack Bot User Token (for token mode)
  if (!slackUserToken) {
    // Try Secret Manager first
    if (client) {
      try {
        const result = await withTimeout(
          client.accessSecretVersion({
            name: `projects/${getConfig('gcpProject')}/secrets/slack-bot-user-token/versions/latest`
          }),
          8000
        );
        if (result) {
          const [version] = result;
          slackUserToken = version.payload.data.toString('utf8');
          console.log('Loaded Slack bot user token from Secret Manager');
          // Save locally as backup
          try { await fs.writeFile(SLACK_TOKEN_LOCAL_PATH, slackUserToken, 'utf8'); } catch {}
        }
      } catch (e) {
        if (e.code !== 5) console.log('Could not load Slack bot user token:', e.message);
      }
    }
    // Try local fallback
    if (!slackUserToken) {
      try {
        const local = await fs.readFile(SLACK_TOKEN_LOCAL_PATH, 'utf8');
        if (local?.trim()) {
          slackUserToken = local.trim();
          console.log('Loaded Slack bot user token from local file');
        }
      } catch {}
    }
  }

  // Load Slack Client ID (for OAuth mode)
  if (!slackClientId) {
    if (client) {
      try {
        const result = await withTimeout(
          client.accessSecretVersion({
            name: `projects/${getConfig('gcpProject')}/secrets/SLACK_CLIENT_ID/versions/latest`
          }),
          8000
        );
        if (result) {
          const [version] = result;
          slackClientId = version.payload.data.toString('utf8');
          console.log('Loaded Slack client ID from Secret Manager');
          try { await fs.writeFile(SLACK_CLIENT_ID_LOCAL_PATH, slackClientId, 'utf8'); } catch {}
        }
      } catch (e) {
        if (e.code !== 5) console.log('Could not load Slack client ID:', e.message);
      }
    }
    if (!slackClientId) {
      try {
        const local = await fs.readFile(SLACK_CLIENT_ID_LOCAL_PATH, 'utf8');
        if (local?.trim()) {
          slackClientId = local.trim();
          console.log('Loaded Slack client ID from local file');
        }
      } catch {}
    }
  }

  // Load Slack Client Secret (for OAuth mode)
  if (!slackClientSecret) {
    if (client) {
      try {
        const result = await withTimeout(
          client.accessSecretVersion({
            name: `projects/${getConfig('gcpProject')}/secrets/SLACK_CLIENT_SECRET/versions/latest`
          }),
          8000
        );
        if (result) {
          const [version] = result;
          slackClientSecret = version.payload.data.toString('utf8');
          console.log('Loaded Slack client secret from Secret Manager');
          try { await fs.writeFile(SLACK_CLIENT_SECRET_LOCAL_PATH, slackClientSecret, 'utf8'); } catch {}
        }
      } catch (e) {
        if (e.code !== 5) console.log('Could not load Slack client secret:', e.message);
      }
    }
    if (!slackClientSecret) {
      try {
        const local = await fs.readFile(SLACK_CLIENT_SECRET_LOCAL_PATH, 'utf8');
        if (local?.trim()) {
          slackClientSecret = local.trim();
          console.log('Loaded Slack client secret from local file');
        }
      } catch {}
    }
  }
}

// Load OpenAI API key from Secret Manager (with timeout)
async function loadOpenAiSecret() {
  if (openaiApiKey) return; // Already set from env

  const client = getSecretManagerClient();
  if (!client) return;

  try {
    const result = await withTimeout(
      client.accessSecretVersion({
        name: `projects/${getConfig('gcpProject')}/secrets/openai-api-key/versions/latest`
      }),
      5000
    );
    if (result) {
      const [version] = result;
      openaiApiKey = version.payload.data.toString('utf8');
      console.log('Loaded OpenAI API key from Secret Manager');
    }
  } catch (e) {
    if (e.code !== 5) console.log('Could not load OpenAI API key:', e.message);
  }
}

// Helper to get per-user Slack token path
function getSlackTokensPath(username) {
  if (!username) return null;
  return path.join(__dirname, `.slack-tokens-${username}.json`);
}

// Slack token management
async function loadSlackTokens(username) {
  const tokensPath = getSlackTokensPath(username);
  if (!tokensPath) return null;
  try {
    const data = await fs.readFile(tokensPath, 'utf-8');
    return JSON.parse(data);
  } catch (e) {
    return null;
  }
}

async function saveSlackTokens(username, tokens) {
  const tokensPath = getSlackTokensPath(username);
  if (!tokensPath) throw new Error('Username required to save Slack tokens');
  await fs.writeFile(tokensPath, JSON.stringify(tokens, null, 2), 'utf-8');
}

async function clearSlackTokens(username) {
  const tokensPath = getSlackTokensPath(username);
  if (!tokensPath) return;
  try {
    await fs.unlink(tokensPath);
  } catch (e) {
    // File may not exist
  }
}

async function getSlackClient(username) {
  const mode = slackAuthMode.get(username) || (slackUserToken ? 'token' : 'oauth');

  if (mode === 'token' && slackUserToken) {
    // Use shared user token from Secret Manager
    return new WebClient(slackUserToken);
  }

  // Use per-user OAuth tokens
  const tokens = await loadSlackTokens(username);
  if (!tokens || !tokens.access_token) return null;
  return new WebClient(tokens.access_token);
}

// Helper functions for token management (per-user)
async function loadTokens(username) {
  const tokensPath = getTokensPath(username);
  if (!tokensPath) return null;
  try {
    const data = await fs.readFile(tokensPath, 'utf-8');
    return JSON.parse(data);
  } catch (e) {
    // Migration: check legacy locations
    const legacyPaths = [
      path.join(__dirname, `.google-tokens-${username}.json`),  // Old per-user in __dirname
      path.join(__dirname, '.google-tokens.json'),               // Old single-user in __dirname
    ];

    for (const legacyPath of legacyPaths) {
      try {
        const legacyData = await fs.readFile(legacyPath, 'utf-8');
        const tokens = JSON.parse(legacyData);
        // Migrate to new location
        await saveTokens(username, tokens);
        console.log(`Migrated tokens from ${legacyPath} to ${tokensPath}`);
        // Delete legacy file
        await fs.unlink(legacyPath).catch(() => {});
        return tokens;
      } catch {
        // Try next path
      }
    }
    return null;
  }
}

async function saveTokens(username, tokens) {
  const tokensPath = getTokensPath(username);
  if (!tokensPath) throw new Error('Username required to save tokens');
  await fs.writeFile(tokensPath, JSON.stringify(tokens, null, 2), 'utf-8');
}

async function clearTokens(username) {
  const tokensPath = getTokensPath(username);
  if (!tokensPath) return;
  try {
    await fs.unlink(tokensPath);
  } catch (e) {
    // File may not exist
  }
}

async function getAuthenticatedClient(username) {
  const tokens = await loadTokens(username);
  if (!tokens) return null;

  // Create a per-request client to avoid race conditions between users
  const client = new OAuth2Client(GOOGLE_CLIENT_ID, googleClientSecret, REDIRECT_URI);
  client.setCredentials(tokens);

  // Check if token is expired and refresh if needed
  if (tokens.expiry_date && Date.now() >= tokens.expiry_date - 60000) {
    try {
      // Add 10 second timeout to token refresh to prevent hanging
      const refreshResult = await withTimeout(
        client.refreshAccessToken(),
        10000,
        null
      );
      if (!refreshResult) {
        console.error('Token refresh timed out');
        return null;
      }
      const { credentials } = refreshResult;
      await saveTokens(username, credentials);
      client.setCredentials(credentials);
    } catch (e) {
      console.error('Failed to refresh token:', e);
      await clearTokens(username);
      return null;
    }
  }

  return client;
}

// Electron mode detection
const isElectron = process.env.ELECTRON_MODE === 'true';

// CORS configuration - restrict to known origins (configurable via ALLOWED_ORIGINS env var)
const extraOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',').map(o => o.trim()).filter(Boolean)
  : [];

const corsOptions = {
  origin: function (origin, callback) {
    // Allow requests with no origin (like mobile apps, curl, or Electron)
    if (!origin) return callback(null, true);

    const allowedOrigins = [
      FRONTEND_URL,
      'http://localhost:5847',  // Local dev
      'http://localhost:3001',  // Local backend
      ...extraOrigins,
    ];

    // Allow Electron file:// protocol and app:// protocol
    if (origin.startsWith('file://') || origin.startsWith('app://')) {
      return callback(null, true);
    }

    // Allow specific Snow-hosted sites (deploy targets)
    if (origin === 'https://snow.spotify.net') {
      return callback(null, true);
    }

    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    callback(new Error('Not allowed by CORS'));
  },
  credentials: true
};
app.use(cors(corsOptions));
app.use(express.json());

// --- Security: Username validation ---
function sanitizeUsername(input) {
  if (!input) return null;
  if (typeof input !== 'string') return null;
  // Allow alphanumeric, underscore, hyphen, dot, @ (email format), max 256 chars
  return input.match(/^[a-zA-Z0-9._@-]{1,256}$/) ? input : null;
}

// --- Security: Authentication middleware ---
const PM_OS_TOKEN = process.env.PM_OS_TOKEN;
const isDev = process.env.NODE_ENV !== 'production';

function authenticateUser(req, res, next) {
  // Extract bearer token
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7);
    if (PM_OS_TOKEN && token === PM_OS_TOKEN) {
      req.authenticated = true;
    }
  }

  // Extract and validate username from header or query param
  const rawUser = req.query.user || req.headers['x-pm-user'];
  req.user = sanitizeUsername(rawUser) || null;

  // In development / Electron mode, allow unauthenticated access
  if (isDev || isElectron) {
    req.authenticated = true;
  }

  next();
}

// Require authentication for sensitive endpoints
function requireAuth(req, res, next) {
  if (!req.authenticated) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  next();
}

// Apply authentication middleware to all API routes
app.use('/api', authenticateUser);

// --- Security: Error sanitization ---
function sanitizeError(error) {
  const message = error.message || 'Internal server error';
  // In production, strip internal details
  if (!isDev) {
    // Remove file system paths
    const cleaned = message
      .replace(/\/[^\s:]+\.(js|ts|json|mjs)/g, '[path]')
      .replace(/at\s+.+\(.+\)/g, '')
      .replace(/Error:\s*/g, '');
    // Truncate long error messages
    return cleaned.length > 200 ? cleaned.slice(0, 200) + '...' : cleaned;
  }
  return message;
}

// Users excluded from analytics tracking
const ANALYTICS_EXCLUDED_USERS = ['anonymous', 'demo-user', 'testuser'];
function isExcludedAnalyticsUser(user) {
  if (!user) return true;
  const lowerUser = user.toLowerCase();
  return ANALYTICS_EXCLUDED_USERS.some(excluded => lowerUser === excluded || lowerUser.startsWith('test'));
}

// Analytics middleware - track API response times
app.use((req, res, next) => {
  // Skip analytics endpoints to avoid recursion
  if (req.path.startsWith('/api/analytics')) {
    return next();
  }

  const startTime = Date.now();

  res.on('finish', () => {
    // Only track API calls
    if (!req.path.startsWith('/api/')) return;

    const duration = Date.now() - startTime;
    const user = req.query.user || req.headers['x-pm-user'] || 'anonymous';

    // Skip excluded users
    if (isExcludedAnalyticsUser(user)) return;

    bufferAnalyticsEvent({
      id: Date.now().toString(36) + Math.random().toString(36).substr(2, 5),
      type: 'api_call',
      action: 'response',
      target: `${req.method} ${req.path}`,
      metadata: {
        duration,
        statusCode: res.statusCode,
        method: req.method
      },
      user,
      sessionId: req.headers['x-pm-session'] || null,
      timestamp: Date.now(),
      date: new Date().toISOString().split('T')[0]
    });
  });

  next();
});

// SSE clients for live updates (using Set for O(1) add/delete)
const clients = new Set();

app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  clients.add(res);
  req.on('close', () => {
    clients.delete(res);
  });
});

function broadcast(event, data) {
  const message = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of clients) {
    client.write(message);
  }
}

// Structure cache for /api/structure endpoint
let structureCache = null;
let structureCacheTime = 0;
const STRUCTURE_CACHE_TTL = 5000; // 5 second TTL

function invalidateStructureCache() {
  structureCache = null;
  structureCacheTime = 0;
}

// File watcher for live updates - watch specific directories only
let fileChangeTimeout = null;
const watchPaths = [
  path.join(WORKSPACE_ROOT, 'domains'),
  path.join(WORKSPACE_ROOT, '00_strategy'),
  path.join(WORKSPACE_ROOT, 'tasks.md')
].filter(p => {
  try { require('fs').accessSync(p); return true; } catch { return false; }
});

const watcher = chokidar.watch(watchPaths.length > 0 ? watchPaths : WORKSPACE_ROOT, {
  ignored: [
    /(^|[\/\\])\../, // ignore dotfiles
    /node_modules/,
    /\.git/
  ],
  persistent: true,
  ignoreInitial: true,
  awaitWriteFinish: {
    stabilityThreshold: 300,
    pollInterval: 100
  }
});

watcher.on('all', (event, filePath) => {
  // Invalidate structure cache on file changes
  invalidateStructureCache();

  // Debounce rapid changes
  if (fileChangeTimeout) clearTimeout(fileChangeTimeout);
  fileChangeTimeout = setTimeout(() => {
    console.log(`File ${event}: ${filePath}`);
    broadcast('fileChange', { event, path: filePath, timestamp: Date.now() });
  }, 500);
});

watcher.on('ready', () => {
  console.log(`Watching for file changes in: ${watchPaths.length > 0 ? watchPaths.join(', ') : WORKSPACE_ROOT}`);
});

// Git sync - pull changes from remote every 30 seconds
const GIT_SYNC_INTERVAL = 30000; // 30 seconds
let lastGitPull = Date.now();

function gitPullWorkspace() {
  exec('git pull --ff-only', { cwd: WORKSPACE_ROOT }, (error, stdout, stderr) => {
    if (error) {
      // Only log if it's not a common non-error (like "Already up to date")
      if (!stderr.includes('Already up to date') && !stdout.includes('Already up to date')) {
        console.log('Git pull error:', error.message);
      }
      return;
    }

    const output = stdout.trim();
    if (output && !output.includes('Already up to date')) {
      console.log('Git pull:', output);
      // Broadcast refresh to all clients when new changes are pulled
      broadcast('refresh', { source: 'git-sync', timestamp: Date.now() });
    }
    lastGitPull = Date.now();
  });
}

// Start git sync interval
setInterval(gitPullWorkspace, GIT_SYNC_INTERVAL);
console.log(`Git sync enabled: pulling workspace changes every ${GIT_SYNC_INTERVAL / 1000}s`);

// Manual git pull endpoint
app.post('/api/git/pull', requireAuth, async (req, res) => {
  exec('git pull --ff-only', { cwd: WORKSPACE_ROOT }, (error, stdout, stderr) => {
    if (error) {
      return res.status(500).json({ error: sanitizeError(error) });
    }
    res.json({ success: true, output: stdout.trim() });
  });
});

// Git status endpoint
app.get('/api/git/status', async (req, res) => {
  exec('git status --porcelain', { cwd: WORKSPACE_ROOT }, (error, stdout, stderr) => {
    if (error) {
      return res.status(500).json({ error: error.message });
    }
    const hasChanges = stdout.trim().length > 0;
    res.json({
      hasChanges,
      files: stdout.trim().split('\n').filter(Boolean),
      lastPull: lastGitPull
    });
  });
});

// Refresh endpoint - triggers UI refresh
app.post('/api/refresh', async (req, res) => {
  try {
    broadcast('refresh', { timestamp: Date.now() });
    res.json({ success: true, message: 'Refresh triggered' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', mode: 'local' });
});

// Integrations health/diagnostics endpoint
app.get('/api/health/integrations', async (req, res) => {
  const username = req.user;
  const integrations = {};

  // 1. Secret Manager status
  integrations.secretManager = {
    available: secretManagerAvailable,
    inCooldown: Date.now() < secretManagerCooldownUntil,
    cooldownEnds: secretManagerCooldownUntil > Date.now()
      ? new Date(secretManagerCooldownUntil).toISOString()
      : null
  };

  // 2. Workspace/Git status
  try {
    const { execSync } = require('child_process');
    const gitStatus = execSync('git status --porcelain', {
      cwd: WORKSPACE_ROOT,
      encoding: 'utf8',
      timeout: 5000
    });
    const gitRemote = execSync('git remote get-url origin 2>/dev/null || echo "none"', {
      cwd: WORKSPACE_ROOT,
      encoding: 'utf8',
      timeout: 5000
    }).trim();

    integrations.workspace = {
      status: 'ok',
      path: WORKSPACE_ROOT,
      hasUncommittedChanges: gitStatus.length > 0,
      remoteUrl: gitRemote !== 'none' ? gitRemote : null,
      isGitRepo: true
    };
  } catch (e) {
    integrations.workspace = {
      status: 'error',
      path: WORKSPACE_ROOT,
      error: e.message,
      isGitRepo: false,
      hint: e.message.includes('not a git repository')
        ? 'Workspace is not a git repository. Git sync features will be disabled.'
        : e.message.includes('Permission denied')
        ? 'Cannot access workspace directory. Check file permissions.'
        : 'Git command failed. Ensure git is installed and workspace is accessible.'
    };
  }

  // 3. SSH key status (for git operations)
  try {
    const homeDir = process.env.HOME || require('os').homedir();
    const sshDir = path.join(homeDir, '.ssh');
    const possibleKeys = ['id_ed25519', 'id_rsa', 'id_ecdsa'];
    const foundKeys = [];

    for (const keyName of possibleKeys) {
      try {
        await fs.access(path.join(sshDir, keyName));
        foundKeys.push(keyName);
      } catch {
        // Key doesn't exist
      }
    }

    integrations.ssh = {
      status: foundKeys.length > 0 ? 'ok' : 'warning',
      keysFound: foundKeys,
      hint: foundKeys.length === 0
        ? 'No SSH keys found. Git operations to remote repositories may fail. Run: ssh-keygen -t ed25519'
        : null
    };
  } catch (e) {
    integrations.ssh = {
      status: 'unknown',
      error: e.message
    };
  }

  // 4. Google Calendar OAuth
  integrations.googleCalendar = {
    configured: !!googleClientSecret,
    lastError: googleSecretLoadError,
    secretManagerAvailable,
    hint: !googleClientSecret
      ? `Google OAuth client secret not configured. ${googleSecretLoadError || 'Set GOOGLE_CLIENT_SECRET env var, add google-oauth-client-secret to Secret Manager, or create .google-oauth-secret file.'}`
      : null
  };

  // 5. Slack status
  integrations.slack = {
    tokenModeAvailable: !!slackUserToken,
    oauthModeAvailable: !!(slackClientId && slackClientSecret),
    hint: !slackUserToken && !slackClientId
      ? 'No Slack authentication configured. Add slack-bot-user-token (for token mode) or SLACK_CLIENT_ID + SLACK_CLIENT_SECRET (for OAuth) to Secret Manager.'
      : null
  };

  // 6. Jira status
  integrations.jira = {
    baseUrl: getConfig('jiraBaseUrl')
  };

  // Load all user tokens in parallel (instead of sequential)
  if (username) {
    const [googleTokens, slackTokens, jiraToken] = await Promise.all([
      loadTokens(username).catch(() => null),
      loadSlackTokens(username).catch(() => null),
      loadJiraToken(username).catch(() => null)
    ]);

    // Google Calendar auth status
    integrations.googleCalendar.authenticated = !!googleTokens;
    if (googleTokens?.expiry_date) {
      integrations.googleCalendar.tokenExpiry = new Date(googleTokens.expiry_date).toISOString();
      integrations.googleCalendar.tokenExpired = Date.now() >= googleTokens.expiry_date;
    }

    // Slack auth status
    integrations.slack.authenticated = !!slackTokens?.access_token || (slackUserToken && slackAuthMode.get(username) === 'token');
    integrations.slack.mode = slackAuthMode.get(username) || (slackUserToken ? 'token' : 'oauth');

    // Jira auth status
    integrations.jira.authenticated = !!jiraToken;
    integrations.jira.hint = !jiraToken
      ? 'Jira API token not configured. Create one at: https://id.atlassian.com/manage-profile/security/api-tokens'
      : null;
  }

  // 7. OpenAI (for AI features)
  integrations.openai = {
    configured: !!openaiApiKey,
    hint: !openaiApiKey
      ? 'OpenAI API key not configured. AI features (message refinement, draft generation) will be unavailable.'
      : null
  };

  // 8. Terminal/PTY status
  try {
    const shellPath = process.env.SHELL || '/bin/sh';
    await fs.access(shellPath, require('fs').constants.X_OK);
    integrations.terminal = {
      status: 'ok',
      shell: shellPath,
      workingDirectory: WORKSPACE_ROOT
    };
  } catch (e) {
    integrations.terminal = {
      status: 'error',
      error: 'Shell not accessible',
      hint: `Cannot execute shell at ${process.env.SHELL || '/bin/sh'}. Terminal features will not work.`
    };
  }

  res.json({
    timestamp: new Date().toISOString(),
    integrations
  });
});

// Integrations status - single endpoint returning real status of all connections (parallel)
app.get('/api/integrations/status', async (req, res) => {
  const username = req.user;

  const TIMEOUT = 5000;

  async function checkIntegration(meta, checkFn) {
    try {
      const result = await withTimeout(checkFn(), TIMEOUT);
      if (!result || !result.status) {
        return { ...meta, status: 'error', error: 'Connection timed out' };
      }
      return { ...meta, ...result };
    } catch (e) {
      return { ...meta, status: 'error', error: e.message === 'Timeout' ? 'Connection timed out' : e.message };
    }
  }

  const checks = [
    checkIntegration(
      { id: 'google-calendar', name: 'Google Calendar', type: 'OAuth', description: 'View your weekly meetings, join video calls, and use AI to prepare talking points and agendas ahead of time', endpoint: 'calendar.google.com', isAutoConfigured: false },
      async () => {
        const client = username ? await getAuthenticatedClient(username) : null;
        return { status: client ? 'connected' : 'disconnected' };
      }
    ),
    checkIntegration(
      { id: 'slack', name: 'Slack', description: 'Send bet updates, reply to DMs and mentions with AI-drafted responses, and post thought leadership to channels', endpoint: 'slack.com/api', isAutoConfigured: false },
      async () => {
        const currentMode = slackAuthMode.get(username) || (slackUserToken ? 'token' : 'oauth');
        const tokenAvailable = !!slackUserToken;
        let authenticated = false;
        if (currentMode === 'disconnected') {
          authenticated = false;
        } else if (currentMode === 'token' && slackUserToken) {
          authenticated = true;
        } else if (username) {
          const tokens = await loadSlackTokens(username);
          authenticated = !!tokens?.access_token;
        }
        return { status: authenticated ? 'connected' : 'disconnected', type: tokenAvailable ? 'API' : 'OAuth' };
      }
    ),
    checkIntegration(
      { id: 'jira', name: 'Jira', type: 'API', description: 'Post progress updates to epics and tickets, with AI-generated summaries of bet status and milestones', endpoint: getConfig('jiraBaseUrl').replace(/^https?:\/\//, ''), isAutoConfigured: false },
      async () => {
        const token = username ? await loadJiraToken(username) : null;
        return { status: token ? 'connected' : 'disconnected' };
      }
    ),
    checkIntegration(
      { id: 'groove', name: 'Groove', type: 'API', description: 'Create and track initiatives, definitions of done, and epics that auto-sync to Jira for delivery', endpoint: 'work-graph-internal.spotify.net', isAutoConfigured: true },
      async () => {
        await getGrooveClient();
        await queryGroove('{ __typename }');
        return { status: 'connected' };
      }
    ),
    checkIntegration(
      { id: 'bigquery', name: 'BigQuery', type: 'API', description: 'Execute product analytics queries server-side with read-only access to approved datasets and views', endpoint: 'bigquery.googleapis.com', isAutoConfigured: true },
      async () => {
        const bigquery = new BigQuery({ projectId: getConfig('gcpProject') });
        await bigquery.getDatasets({ maxResults: 1 });
        return { status: 'connected' };
      }
    ),
    checkIntegration(
      { id: 'secret-manager', name: 'GCP Secret Manager', type: 'API', description: 'Securely stores and loads OAuth tokens, API keys, and service credentials used by all other integrations', endpoint: 'secretmanager.googleapis.com', isAutoConfigured: true },
      async () => {
        const client = getSecretManagerClient();
        if (!client) throw new Error('Secret Manager client not available');
        return { status: 'connected' };
      }
    ),
    checkIntegration(
      { id: 'netsuite', name: 'Netsuite Gateway', type: 'API', description: 'Fetch financial export data from Netsuite for metrics dashboards and reconciliation tracking', endpoint: 'netsuite-gateway-core.spotify.net', isAutoConfigured: true },
      async () => {
        const netsuiteAccount = getConfig('netsuiteServiceAccount');
        if (!netsuiteAccount) {
          return { status: 'not_configured' };
        }
        const { execSync } = require('child_process');
        execSync(`gcloud auth print-identity-token --impersonate-service-account=${netsuiteAccount} --audiences=http://netsuite-gateway-core 2>/dev/null`, { timeout: 4000, stdio: 'pipe' });
        return { status: 'connected' };
      }
    ),
  ];

  const integrations = await Promise.all(checks);
  res.json({ integrations });
});

// dbt metrics sync status endpoint
app.get('/api/health/dbt-sync', (req, res) => {
  const timeSinceLastSync = dbtLastSyncTime > 0 ? Date.now() - dbtLastSyncTime : null;
  const isStale = timeSinceLastSync && timeSinceLastSync > DBT_CACHE_TTL * 2; // 10 minutes

  res.json({
    status: dbtSyncInProgress ? 'syncing' : 'idle',
    lastSyncTime: dbtLastSyncTime > 0 ? new Date(dbtLastSyncTime).toISOString() : null,
    timeSinceLastSyncMs: timeSinceLastSync,
    isStale: isStale,
    lastError: dbtLastSyncError,
    cacheStatus: {
      cached: !!dbtCatalogCache,
      cachedAt: dbtCatalogCacheTime > 0 ? new Date(dbtCatalogCacheTime).toISOString() : null,
      stale: dbtCatalogCacheTime > 0 && Date.now() - dbtCatalogCacheTime > DBT_CACHE_TTL
    },
    hint: dbtSyncInProgress ? 'dbt metrics are being synced from repository'
      : dbtLastSyncError ? `Last sync failed: ${dbtLastSyncError}`
      : isStale ? 'dbt metrics cache is stale (>10 minutes since last sync)'
      : 'dbt metrics are up to date'
  });
});

// Configuration management endpoints
app.get('/api/config', (req, res) => {
  const result = {};
  for (const [key, schema] of Object.entries(CONFIG_SCHEMA)) {
    result[key] = {
      value: getConfig(key),
      envOverridden: isEnvOverridden(key),
      source: isEnvOverridden(key) ? 'env' : (configCache[key] ? 'config' : 'default'),
      reload: schema.reload,
    };
  }
  res.json(result);
});

app.post('/api/config', requireAuth, express.json(), async (req, res) => {
  try {
    const updates = req.body;
    if (!updates || typeof updates !== 'object') {
      return res.status(400).json({ error: 'Request body must be an object of key-value pairs' });
    }

    // Validate keys and check for env overrides
    const invalid = Object.keys(updates).filter(k => !CONFIG_SCHEMA[k]);
    if (invalid.length > 0) {
      return res.status(400).json({ error: `Unknown config keys: ${invalid.join(', ')}` });
    }

    const envBlocked = Object.keys(updates).filter(k => isEnvOverridden(k));
    if (envBlocked.length > 0) {
      return res.status(409).json({ error: `Cannot update env-overridden keys: ${envBlocked.join(', ')}` });
    }

    // Merge with existing config and save
    const merged = { ...configCache, ...updates };
    // Remove keys set to empty string (reset to default)
    for (const [k, v] of Object.entries(merged)) {
      if (v === '') delete merged[k];
    }
    await saveConfigFile(merged);

    // Determine which keys actually changed and what actions are needed
    const changed = Object.keys(updates);
    const needsRestart = changed.some(k => CONFIG_SCHEMA[k]?.reload === 'restart');
    const restartKeys = changed.filter(k => CONFIG_SCHEMA[k]?.reload === 'restart');

    // Client invalidation for 'invalidate' reload keys
    if (changed.includes('grooveServiceAccount')) {
      grooveClient = null;
      grooveClientReady = false;
    }
    if (changed.includes('gcpProject')) {
      secretManagerClient = null;
    }

    // Broadcast config change to SSE clients
    broadcast('configChange', { changed, timestamp: Date.now() });

    res.json({ success: true, changed, needsRestart, restartKeys });
  } catch (e) {
    console.error('Failed to save config:', e);
    res.status(500).json({ error: 'Failed to save configuration' });
  }
});

// Version check endpoint - reads pm-os-version.json from workspace
app.get('/api/version-check', async (req, res) => {
  try {
    const packageJson = require('./package.json');
    const currentVersion = packageJson.version;

    // Try to read version file from workspace
    const versionFilePath = path.join(WORKSPACE_ROOT, 'pm-os-version.json');
    let latestVersion = null;
    let downloadUrl = null;
    let releaseNotes = null;

    try {
      const versionData = await fs.readFile(versionFilePath, 'utf8');
      const parsed = JSON.parse(versionData);
      latestVersion = parsed.version;
      downloadUrl = parsed.downloadUrl;
      releaseNotes = parsed.releaseNotes;
    } catch (e) {
      // Version file doesn't exist or is invalid - that's ok
    }

    // Compare versions (simple semver comparison)
    let updateAvailable = false;
    if (latestVersion && latestVersion !== currentVersion) {
      const current = currentVersion.split('.').map(Number);
      const latest = latestVersion.split('.').map(Number);
      for (let i = 0; i < 3; i++) {
        if ((latest[i] || 0) > (current[i] || 0)) {
          updateAvailable = true;
          break;
        } else if ((latest[i] || 0) < (current[i] || 0)) {
          break;
        }
      }
    }

    res.json({
      currentVersion,
      latestVersion,
      updateAvailable,
      downloadUrl,
      releaseNotes
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get workspace structure (with caching and parallel I/O)
async function buildStructure() {
  const structure = { domains: [], strategy: [] };
  const domainsPath = path.join(WORKSPACE_ROOT, 'domains');

  // Check if domains directory exists
  try {
    await fs.access(domainsPath);
  } catch {
    // No domains directory - return empty structure
    console.log('No domains directory found at:', domainsPath);
    return structure;
  }

  // Read all domains in parallel
  const domainNames = await fs.readdir(domainsPath);
  const domainStats = await Promise.all(
    domainNames.map(async (name) => {
      const domainPath = path.join(domainsPath, name);
      try {
        const stat = await fs.stat(domainPath);
        return { name, domainPath, isDir: stat.isDirectory() };
      } catch {
        return { name, domainPath, isDir: false };
      }
    })
  );

  // Process each domain in parallel
  const domainPromises = domainStats
    .filter(d => d.isDir)
    .map(async ({ name: domain, domainPath }) => {
      const domainData = {
        name: domain,
        path: `/domains/${domain}`,
        folders: [],
        activeBets: [],
        goals: []
      };

      // Load goals and contents in parallel
      const [goalsResult, contents] = await Promise.all([
        fs.readFile(path.join(domainPath, 'goals.md'), 'utf-8').catch(() => null),
        fs.readdir(domainPath).catch(() => [])
      ]);

      if (goalsResult) {
        const parsed = matter(goalsResult);
        domainData.goals = parsed.data.goals || [];
      }

      // Get stats for all items in parallel
      const itemStats = await Promise.all(
        contents.map(async (item) => {
          const itemPath = path.join(domainPath, item);
          try {
            const stat = await fs.stat(itemPath);
            return { item, itemPath, isDir: stat.isDirectory() };
          } catch {
            return { item, itemPath, isDir: false };
          }
        })
      );

      // First pass: identify which directories are bets (contain status.md)
      const betCheckPromises = [];

      for (const { item, itemPath, isDir } of itemStats) {
        if (!isDir || item.startsWith('.') || item.startsWith('_') || item === '01_active_bets') {
          continue;
        }
        const statusPath = path.join(itemPath, 'status.md');
        betCheckPromises.push(
          fs.access(statusPath).then(() => ({ item, isBet: true })).catch(() => ({ item, isBet: false }))
        );
      }

      const betChecks = await Promise.all(betCheckPromises);
      const betNames = new Set(betChecks.filter(b => b.isBet).map(b => b.item));

      // Second pass: build folders list (non-bet directories) and bets list
      for (const { item, itemPath, isDir } of itemStats) {
        if (isDir && !item.startsWith('.') && !item.startsWith('_') && item !== '01_active_bets') {
          if (betNames.has(item)) {
            // This is a bet
            domainData.activeBets.push({ name: item, path: `/domains/${domain}/${item}` });
          } else {
            // This is a regular folder
            domainData.folders.push({ name: item, path: `/domains/${domain}/${item}` });
          }
        }
      }

      return domainData;
    });

  structure.domains = await Promise.all(domainPromises);

  // Get strategy files in parallel with domain processing
  const strategyPath = path.join(WORKSPACE_ROOT, '00_strategy');
  try {
    const strategyFiles = await fs.readdir(strategyPath);
    structure.strategy = strategyFiles
      .filter(file => file.endsWith('.md') && !file.startsWith('.'))
      .map(file => ({ name: file.replace('.md', ''), path: `/00_strategy/${file}` }));
  } catch {
    // Strategy folder may not exist
  }

  return structure;
}

app.get('/api/structure', async (req, res) => {
  try {
    // Check cache first
    const now = Date.now();
    if (structureCache && (now - structureCacheTime) < STRUCTURE_CACHE_TTL) {
      return res.json(structureCache);
    }

    // Build fresh structure
    const structure = await buildStructure();

    // Update cache
    structureCache = structure;
    structureCacheTime = now;

    res.json(structure);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get file content
app.get('/api/file', async (req, res) => {
  try {
    const content = await getFileContent(req.query.path);
    res.json({ content, path: req.query.path });
  } catch (error) {
    res.status(404).json({ error: 'File not found' });
  }
});

// Save file content
app.post('/api/file', requireAuth, rateLimiters.fileOps, async (req, res) => {
  try {
    const filePath = safePath(WORKSPACE_ROOT, req.body.path);
    await fs.writeFile(filePath, req.body.content, 'utf-8');
    scheduleCommitAndPush();
    res.json({ success: true });
  } catch (error) {
    res.status(error.status || 500).json({ error: sanitizeError(error) });
  }
});

// Get tasks
app.get('/api/tasks', async (req, res) => {
  try {
    const content = await getFileContent('tasks.md');
    res.json({ content, path: '/tasks.md' });
  } catch (error) {
    res.status(404).json({ error: 'Tasks file not found' });
  }
});

// Save tasks
app.post('/api/tasks', requireAuth, rateLimiters.fileOps, async (req, res) => {
  try {
    const tasksPath = path.join(WORKSPACE_ROOT, 'tasks.md');
    await fs.writeFile(tasksPath, req.body.content, 'utf-8');
    scheduleCommitAndPush();
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: sanitizeError(error) });
  }
});

// Get all bets with status (parallelized I/O)
app.get('/api/bets', async (req, res) => {
  try {
    const domainsPath = path.join(WORKSPACE_ROOT, 'domains');

    // Check if domains directory exists
    try {
      await fs.access(domainsPath);
    } catch {
      return res.json([]); // No domains = no bets
    }

    const domains = await fs.readdir(domainsPath);

    // Load all domain goals in parallel
    const goalsResults = await Promise.all(
      domains.map(async (domain) => {
        try {
          const goalsPath = path.join(domainsPath, domain, 'goals.md');
          const goalsContent = await fs.readFile(goalsPath, 'utf-8');
          const parsed = matter(goalsContent);
          return { domain, goals: parsed.data.goals || [] };
        } catch {
          return { domain, goals: [] };
        }
      })
    );
    const domainGoals = Object.fromEntries(goalsResults.map(r => [r.domain, r.goals]));

    // Process all domains in parallel
    const domainBetPromises = domains.map(async (domain) => {
      const domainPath = path.join(domainsPath, domain);
      try {
        const items = await fs.readdir(domainPath);

        // Filter to only directories that contain status.md (bets)
        const betPromises = items.map(async (itemDir) => {
          const itemPath = path.join(domainPath, itemDir);
          try {
            const stat = await fs.stat(itemPath);
            if (!stat.isDirectory()) return null;

            // Skip special folders
            if (itemDir.startsWith('.') || itemDir.startsWith('_')) return null;

            // Check if this is a bet (contains status.md)
            const statusPath = path.join(itemPath, 'status.md');
            try {
              await fs.access(statusPath);
            } catch {
              return null; // Not a bet
            }

            const bet = {
              name: itemDir,
              domain,
              path: `/domains/${domain}/${itemDir}`,
              files: {},
              priority: Infinity
            };

            // Read all .md files in parallel
            const files = await fs.readdir(itemPath);
            const mdFiles = files.filter(f => f.endsWith('.md'));
            const fileContents = await Promise.all(
              mdFiles.map(async (file) => {
                try {
                  const content = await fs.readFile(path.join(itemPath, file), 'utf-8');
                  return { file, content };
                } catch {
                  return null;
                }
              })
            );

            for (const result of fileContents) {
              if (!result) continue;
              const { file, content } = result;
              bet.files[file.replace('.md', '')] = content;

              if (file === 'status.md') {
                const parsed = matter(content);
                if (parsed.data.priority !== undefined) bet.priority = parsed.data.priority;
                if (parsed.data.owner !== undefined) bet.owner = parsed.data.owner;
                if (parsed.data.goal !== undefined) {
                  bet.goalId = parsed.data.goal;
                  const goals = domainGoals[domain] || [];
                  const goal = goals.find(g => g.id === parsed.data.goal);
                  if (goal) bet.goalTitle = goal.title;
                }
              }
            }
            return bet;
          } catch {
            return null;
          }
        });

        return (await Promise.all(betPromises)).filter(Boolean);
      } catch {
        return [];
      }
    });

    const allBets = (await Promise.all(domainBetPromises)).flat();
    allBets.sort((a, b) => a.priority - b.priority);

    res.json(allBets);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update bet priorities
app.post('/api/bets/priorities', async (req, res) => {
  try {
    const { priorities } = req.body; // Array of { path, priority }

    for (const { path: betPath, priority } of priorities) {
      const statusPath = path.join(WORKSPACE_ROOT, betPath, 'status.md');

      try {
        const content = await fs.readFile(statusPath, 'utf-8');
        const parsed = matter(content);
        parsed.data.priority = priority;
        const updated = matter.stringify(parsed.content, parsed.data);
        await fs.writeFile(statusPath, updated, 'utf-8');
      } catch (e) {
        console.error(`Failed to update priority for ${betPath}:`, e.message);
      }
    }

    scheduleCommitAndPush();
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get recently completed epics from Groove and Jira (shipped features)
app.get('/api/recent-wins', async (req, res) => {
  try {
    const wins = [];

    // Query Groove for recently completed epics (status DONE) from Vivaldi and The Oracles
    try {
      // Hardcode three featured epics as requested
      const featuredEpicIds = ['EPIC-43934', 'EPIC-57934', 'EPIC-45068'];

      // Fetch all three epics in parallel
      const epicPromises = featuredEpicIds.map(epicId =>
        queryGroove(`
          query GetEpic($id: String!) {
            epic(id: $id) {
              id
              title
              status
              dueDate
              startDate
              org {
                id
                name
              }
              definitionOfDone {
                id
                title
              }
              jiraIssueKey
            }
          }
        `, { id: epicId }).catch(err => {
          console.error(`Failed to fetch epic ${epicId}:`, err.message);
          return null;
        })
      );

      const epicResults = await Promise.all(epicPromises);

      epicResults.forEach(epicData => {
        if (epicData?.data?.epic) {
          const epic = epicData.data.epic;
          // Include if has parent DoD
          if (epic.definitionOfDone?.id) {
            const dodTitle = epic.definitionOfDone?.title || '';
            const domainMatch = dodTitle.match(/^\[([^\]]+)\]:/);
            const domain = domainMatch ? domainMatch[1] : 'Platform';
            const dateStr = epic.dueDate ? epic.dueDate.split('T')[0] : new Date().toISOString().split('T')[0];

            wins.push({
              name: epic.title,
              domain,
              milestone: epic.title,
              targetDate: dateStr,
              type: 'epic',
              jiraTicket: epic.jiraIssueKey,
              completed: epic.status === 'DONE',
              status: epic.status,
              source: 'groove'
            });
          }
        }
      });

      // Sort by date (most recent first)
      wins.sort((a, b) => {
        const aDate = new Date(a.targetDate || 0);
        const bDate = new Date(b.targetDate || 0);
        return bDate - aDate;
      });
    } catch (err) {
      console.error('Failed to fetch Groove epics:', err.message);
      // Continue to Jira fallback
    }

    // If we don't have enough wins from Groove, try Jira
    if (wins.length < 5) {
      try {
        // Query Jira for recently resolved epics in FTI project
        // Try to use default service account if no user token available
        const user = req.query.user;
        let jiraData = user ? await loadJiraToken(user) : null;

        // If no user token, we might still have service auth available
        if (!jiraData && process.env.JIRA_SERVICE_TOKEN) {
          jiraData = { token: process.env.JIRA_SERVICE_TOKEN, email: process.env.JIRA_SERVICE_EMAIL || 'pm-os@spotify.com' };
        }

        if (jiraData) {
          const jiraEmail = jiraData.email || (user ? `${user}@spotify.com` : 'pm-os@spotify.com');
          const auth = Buffer.from(`${jiraEmail}:${jiraData.token}`).toString('base64');

          // Query for resolved/done epics in the last 90 days
          const jqlQuery = 'project=FTI AND type=Epic AND status=Done AND updated >= -90d ORDER BY updated DESC';
          const jiraResponse = await fetch(
            `${getConfig('jiraBaseUrl')}/rest/api/3/search?jql=${encodeURIComponent(jqlQuery)}&maxResults=20&fields=summary,updated`,
            {
              headers: {
                'Authorization': `Basic ${auth}`,
                'Accept': 'application/json'
              }
            }
          );

          if (jiraResponse.ok) {
            const jiraData = await jiraResponse.json();
            jiraData.issues?.forEach(issue => {
              // Don't duplicate if already from Groove
              if (!wins.some(w => w.jiraTicket === issue.key)) {
                wins.push({
                  name: issue.fields.summary,
                  domain: 'FinE',
                  milestone: issue.fields.summary,
                  targetDate: issue.fields.updated ? issue.fields.updated.split('T')[0] : new Date().toISOString().split('T')[0],
                  type: 'epic',
                  jiraTicket: issue.key,
                  completed: true,
                  source: 'jira'
                });
              }
            });
          }
        }
      } catch (err) {
        console.error('Failed to fetch Jira epics:', err.message);
        // Continue with whatever we have
      }
    }

    // Sort by date (most recent first)
    wins.sort((a, b) => {
      const dateA = new Date(a.targetDate).getTime() || 0;
      const dateB = new Date(b.targetDate).getTime() || 0;
      return dateB - dateA;
    });

    // Return top 5 wins
    res.json(wins.slice(0, 5));
  } catch (error) {
    console.error('Recent wins error:', error);
    res.status(500).json({ error: error.message });
  }
});

// Update bet goal link
app.post('/api/bets/goal', async (req, res) => {
  try {
    const { domain, bet, goalId } = req.body; // goalId: null to unlink

    const statusPath = path.join(WORKSPACE_ROOT, 'domains', domain, bet, 'status.md');

    let content = '';
    try {
      content = await fs.readFile(statusPath, 'utf-8');
    } catch (e) {
      // File doesn't exist, start with empty content
    }

    const parsed = matter(content);

    if (goalId) {
      parsed.data.goal = goalId;
    } else {
      delete parsed.data.goal;
    }

    const updated = matter.stringify(parsed.content, parsed.data);
    await fs.writeFile(statusPath, updated, 'utf-8');

    scheduleCommitAndPush();
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get contradictions
app.get('/api/contradictions', async (req, res) => {
  try {
    const contradictions = { detected: [], resolved: [] };
    const domainsPath = path.join(WORKSPACE_ROOT, 'domains');
    const domains = await fs.readdir(domainsPath);

    for (const domain of domains) {
      const detectedPath = path.join(domainsPath, domain, '09_contradictions', 'detected.md');
      const resolvedPath = path.join(domainsPath, domain, '09_contradictions', 'resolved.md');

      try {
        const detected = await fs.readFile(detectedPath, 'utf-8');
        const hasDetectedEntries = detected.includes('## ') ||
          (detected.trim() &&
           !detected.trim().startsWith('# Detected Contradictions') &&
           !detected.includes('Contradictions detected in documents'));
        if (hasDetectedEntries) {
          contradictions.detected.push({ domain, content: detected });
        }
      } catch (e) {}

      try {
        const resolved = await fs.readFile(resolvedPath, 'utf-8');
        const hasResolvedEntries = resolved.includes('## ') ||
          (resolved.trim() &&
           !resolved.trim().startsWith('# Resolved Contradictions') &&
           !resolved.includes('Contradictions that have been addressed'));
        if (hasResolvedEntries) {
          contradictions.resolved.push({ domain, content: resolved });
        }
      } catch (e) {}
    }

    res.json(contradictions);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get folder contents
app.get('/api/folder', async (req, res) => {
  try {
    const folderPath = safePath(WORKSPACE_ROOT, req.query.path);

    // Check if path exists and is a directory
    try {
      const stat = await fs.stat(folderPath);
      if (!stat.isDirectory()) {
        return res.status(400).json({ error: 'Path is not a directory' });
      }
    } catch (e) {
      return res.status(404).json({ error: 'Folder not found' });
    }

    const items = await fs.readdir(folderPath);
    const contents = [];

    for (const item of items) {
      const itemPath = path.join(folderPath, item);
      const stat = await fs.stat(itemPath);
      contents.push({
        name: item,
        path: `${req.query.path}/${item}`,
        isDirectory: stat.isDirectory()
      });
    }

    res.json(contents);
  } catch (error) {
    console.error('Error reading folder:', error.message);
    res.status(500).json({ error: 'Failed to read folder' });
  }
});

// Parse goals.md file to extract structured goals
function parseGoalsFile(content) {
  const parsed = matter(content);
  const goals = parsed.data.goals || [];
  return {
    goals,
    content: parsed.content,
    raw: content
  };
}

// Get goals for a domain
app.get('/api/domains/:domain/goals', async (req, res) => {
  try {
    const { domain } = req.params;
    const goalsPath = path.join(WORKSPACE_ROOT, 'domains', domain, 'goals.md');

    try {
      const content = await fs.readFile(goalsPath, 'utf-8');
      const parsed = parseGoalsFile(content);
      res.json(parsed);
    } catch (e) {
      // No goals.md file yet - return empty structure
      res.json({ goals: [], content: '', raw: '' });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Save goals for a domain
app.post('/api/domains/:domain/goals', async (req, res) => {
  try {
    const { domain } = req.params;
    const { goals, content } = req.body;
    const goalsPath = path.join(WORKSPACE_ROOT, 'domains', domain, 'goals.md');

    // Build the goals.md content with YAML frontmatter
    const frontmatter = { goals };
    const fileContent = matter.stringify(content || '', frontmatter);

    await fs.writeFile(goalsPath, fileContent, 'utf-8');
    scheduleCommitAndPush();
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PM OS config directory (for storing app data that should be committed)
// PM OS config directory - stored with the app, not the workspace
const PM_OS_DIR = path.join(__dirname, '.pm-os');
const METRICS_PRODUCTS_FILE = path.join(PM_OS_DIR, 'metrics-products.json');
const SENT_MESSAGES_FILE = path.join(PM_OS_DIR, 'sent-messages.json');
const ANALYTICS_DIR = path.join(PM_OS_DIR, 'analytics');
const ANALYTICS_EVENTS_FILE = path.join(ANALYTICS_DIR, 'events.json');

// BigQuery analytics configuration
const ANALYTICS_BQ_DATASET = 'pm_os_analytics';
const ANALYTICS_BQ_TABLE = 'events';
let bigqueryClient = null;

// Analytics event buffer for batching writes
let analyticsEventBuffer = [];
let analyticsFlushTimeout = null;
const ANALYTICS_FLUSH_INTERVAL = 5000; // 5 seconds

// Ensure PM OS config directory exists
async function ensurePmOsDir() {
  try {
    await fs.mkdir(PM_OS_DIR, { recursive: true });
  } catch (e) {
    // Directory already exists
  }
}

// Persistent config store (.pm-os/config.json)
const CONFIG_FILE = path.join(PM_OS_DIR, 'config.json');

const CONFIG_SCHEMA = {
  gcpProject:             { envVar: 'GCP_PROJECT',              default: 'pm-os-shared',                                            sensitive: false, reload: 'restart'    },
  googleClientId:         { envVar: 'GOOGLE_CLIENT_ID',         default: '789210833395-smp4r6e3e45kk03oqejdmset646kikqn.apps.googleusercontent.com', sensitive: false, reload: 'restart' },
  grooveServiceAccount:   { envVar: 'GROOVE_SERVICE_ACCOUNT',   default: 'pm-os@pm-os-shared.iam.gserviceaccount.com',               sensitive: false, reload: 'invalidate' },
  grooveOrgId:            { envVar: 'GROOVE_ORG_ID',            default: '3598bf59-007c-40f5-9597-6748bf2cf1aa',                     sensitive: false, reload: 'hot'        },
  grooveParentInitiative: { envVar: 'GROOVE_PARENT_INITIATIVE', default: 'INIT-816',                                                 sensitive: false, reload: 'hot'        },
  jiraBaseUrl:            { envVar: 'JIRA_BASE_URL',            default: 'https://spotify.atlassian.net',                            sensitive: false, reload: 'hot'        },
  netsuiteServiceAccount: { envVar: 'NETSUITE_SERVICE_ACCOUNT', default: '',                                                         sensitive: false, reload: 'hot'        },
  dbtRepo:                { envVar: 'DBT_REPO',                 default: 'git@ghe.spotify.net:pm-os/metrics.git',                 sensitive: false, reload: 'restart'    },
  dbtRepoUrl:             { envVar: 'DBT_REPO_URL',             default: 'https://ghe.spotify.net/pm-os/metrics',                    sensitive: false, reload: 'hot'        },
};

let configCache = {};

function loadConfigFileSync() {
  try {
    configCache = JSON.parse(require('fs').readFileSync(CONFIG_FILE, 'utf-8'));
  } catch {
    configCache = {};
  }
}

async function saveConfigFile(data) {
  await ensurePmOsDir();
  configCache = data;
  await fs.writeFile(CONFIG_FILE, JSON.stringify(data, null, 2));
}

function getConfig(key) {
  const schema = CONFIG_SCHEMA[key];
  if (!schema) throw new Error(`Unknown config key: ${key}`);
  const envValue = process.env[schema.envVar];
  if (envValue !== undefined && envValue !== '') return envValue;
  if (configCache[key] !== undefined && configCache[key] !== '') return configCache[key];
  return schema.default;
}

function isEnvOverridden(key) {
  const schema = CONFIG_SCHEMA[key];
  const envValue = process.env[schema.envVar];
  return envValue !== undefined && envValue !== '';
}

// Load config at startup
loadConfigFileSync();

// Sent messages tracking
async function loadSentMessages() {
  try {
    await ensurePmOsDir();
    const content = await fs.readFile(SENT_MESSAGES_FILE, 'utf-8');
    return JSON.parse(content);
  } catch (e) {
    return { messages: [] };
  }
}

async function saveSentMessages(data) {
  await ensurePmOsDir();
  await fs.writeFile(SENT_MESSAGES_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

// Analytics directory and data helpers
async function ensureAnalyticsDir() {
  try {
    await fs.mkdir(ANALYTICS_DIR, { recursive: true });
  } catch (e) {
    // Directory already exists
  }
}

async function loadAnalyticsEvents() {
  try {
    await ensureAnalyticsDir();
    const content = await fs.readFile(ANALYTICS_EVENTS_FILE, 'utf-8');
    return JSON.parse(content);
  } catch (e) {
    return { events: [] };
  }
}

async function saveAnalyticsEvents(data) {
  await ensureAnalyticsDir();
  await fs.writeFile(ANALYTICS_EVENTS_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

async function appendAnalyticsEvents(newEvents) {
  const data = await loadAnalyticsEvents();
  data.events.push(...newEvents);
  // Keep only last 30 days of events to prevent unbounded growth
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  data.events = data.events.filter(e => e.timestamp > cutoff);
  await saveAnalyticsEvents(data);
}

async function streamEventsToBigQuery(events) {
  try {
    if (!bigqueryClient) {
      bigqueryClient = new BigQuery({ projectId: getConfig('gcpProject') });
    }

    const rows = events.map(e => ({
      id: e.id,
      type: e.type,
      action: e.action,
      target: e.target,
      metadata: JSON.stringify(e.metadata || {}),
      user: e.user,
      session_id: e.sessionId,
      timestamp: new Date(e.timestamp).toISOString(),
      date: e.date
    }));

    await bigqueryClient
      .dataset(ANALYTICS_BQ_DATASET)
      .table(ANALYTICS_BQ_TABLE)
      .insert(rows);

    console.log(`Streamed ${rows.length} events to BigQuery`);
  } catch (error) {
    // Log but don't throw - BigQuery failures shouldn't block local storage
    console.error('Failed to stream to BigQuery:', error.message);
  }
}

async function queryAnalyticsFromBigQuery(query, params = {}) {
  try {
    if (!bigqueryClient) {
      bigqueryClient = new BigQuery({ projectId: getConfig('gcpProject') });
    }

    const options = {
      query: query,
      params: params,
      location: 'EU',
      maximumBytesBilled: '1000000000', // 1GB limit for analytics queries
      timeoutMs: 30000  // 30 second timeout
    };

    const [rows] = await bigqueryClient.query(options);
    return { success: true, rows };
  } catch (error) {
    console.error('BigQuery analytics query failed:', error.message);
    return { success: false, error: error.message };
  }
}

function flushAnalyticsBuffer() {
  if (analyticsEventBuffer.length === 0) return;
  const eventsToFlush = [...analyticsEventBuffer];
  analyticsEventBuffer = [];

  // Write to local JSON (existing behavior)
  appendAnalyticsEvents(eventsToFlush).catch(e => {
    console.error('Failed to flush analytics events:', e);
  });

  // Stream to BigQuery (new behavior)
  streamEventsToBigQuery(eventsToFlush);
}

function scheduleAnalyticsFlush() {
  if (analyticsFlushTimeout) return;
  analyticsFlushTimeout = setTimeout(() => {
    analyticsFlushTimeout = null;
    flushAnalyticsBuffer();
  }, ANALYTICS_FLUSH_INTERVAL);
}

function bufferAnalyticsEvent(event) {
  analyticsEventBuffer.push(event);
  scheduleAnalyticsFlush();
}

// Create a content hash for similarity checking
function hashContent(text) {
  const crypto = require('crypto');
  return crypto.createHash('md5').update(text.toLowerCase().trim()).digest('hex');
}

// Metrics Products API
app.get('/api/metrics/products', async (req, res) => {
  try {
    await ensurePmOsDir();
    const content = await fs.readFile(METRICS_PRODUCTS_FILE, 'utf-8');
    res.json(JSON.parse(content));
  } catch (e) {
    // File doesn't exist yet, return empty state
    res.json({ products: [], activeProductId: null });
  }
});

app.post('/api/metrics/products', async (req, res) => {
  try {
    await ensurePmOsDir();
    await fs.writeFile(METRICS_PRODUCTS_FILE, JSON.stringify(req.body, null, 2), 'utf-8');
    res.json({ success: true });
  } catch (e) {
    console.error('Failed to save metrics products:', e);
    res.status(500).json({ error: e.message });
  }
});

// ============================================
// Analytics API
// ============================================

// Record a single analytics event
app.post('/api/analytics/event', async (req, res) => {
  try {
    const { type, action, target, metadata, sessionId } = req.body;
    const user = req.query.user || req.headers['x-pm-user'] || 'anonymous';

    // Skip excluded users
    if (isExcludedAnalyticsUser(user)) {
      return res.json({ success: true, id: 'skipped', excluded: true });
    }

    const event = {
      id: Date.now().toString(36) + Math.random().toString(36).substr(2, 5),
      type: type || 'custom',
      action: action || 'unknown',
      target: target || '',
      metadata: metadata || {},
      user,
      sessionId: sessionId || null,
      timestamp: Date.now(),
      date: new Date().toISOString().split('T')[0]
    };

    bufferAnalyticsEvent(event);
    res.json({ success: true, id: event.id });
  } catch (e) {
    console.error('Error recording analytics event:', e);
    res.status(500).json({ error: e.message });
  }
});

// Record batch of analytics events
app.post('/api/analytics/events', async (req, res) => {
  try {
    const events = req.body?.events || [];
    const user = req.query.user || req.headers['x-pm-user'] || 'anonymous';

    // Skip excluded users
    if (isExcludedAnalyticsUser(user)) {
      return res.json({ success: true, count: 0, excluded: true });
    }

    if (!Array.isArray(events)) {
      // Silently ignore, don't fail
      return res.json({ success: true, count: 0 });
    }

    try {
      const processedEvents = events.map(e => ({
        id: Date.now().toString(36) + Math.random().toString(36).substr(2, 5),
        type: e.type || 'custom',
        action: e.action || 'unknown',
        target: e.target || '',
        metadata: e.metadata || {},
        user: e.user || user,
        sessionId: e.sessionId || null,
        timestamp: e.timestamp || Date.now(),
        date: e.date || new Date().toISOString().split('T')[0]
      }));

      processedEvents.forEach(e => bufferAnalyticsEvent(e));
      res.json({ success: true, count: processedEvents.length });
    } catch (mapErr) {
      console.error('Error processing analytics events:', mapErr);
      res.json({ success: true, count: 0 }); // Still return 200 to not break client
    }
  } catch (e) {
    console.error('Error in analytics events endpoint:', e);
    // Always return 200 to avoid blocking the client
    res.json({ success: true, count: 0 });
  }
});

// Session tracking
app.post('/api/analytics/session', async (req, res) => {
  try {
    const { action, sessionId } = req.body || {};
    const user = req.query.user || req.headers['x-pm-user'] || 'anonymous';

    // Skip excluded users
    if (isExcludedAnalyticsUser(user)) {
      return res.json({ success: true, excluded: true });
    }

    if (!action || !['start', 'heartbeat', 'end'].includes(action)) {
      // Silently accept, don't fail
      return res.json({ success: true });
    }

    try {
      const event = {
        id: Date.now().toString(36) + Math.random().toString(36).substr(2, 5),
        type: 'session',
        action,
        target: sessionId || '',
        metadata: {},
        user,
        sessionId,
        timestamp: Date.now(),
        date: new Date().toISOString().split('T')[0]
      };

      bufferAnalyticsEvent(event);
      res.json({ success: true });
    } catch (bufferErr) {
      console.error('Error buffering session event:', bufferErr);
      res.json({ success: true }); // Still return 200
    }
  } catch (e) {
    console.error('Error in analytics session endpoint:', e);
    // Always return 200 to avoid blocking the client
    res.json({ success: true });
  }
});

// Get analytics summary
app.get('/api/analytics/summary', async (req, res) => {
  try {
    const days = parseInt(req.query.days) || 7;

    // Flush buffer first to include recent events
    flushAnalyticsBuffer();
    await new Promise(resolve => setTimeout(resolve, 100));

    // Try BigQuery first
    const query = `
      SELECT
        COUNT(CASE WHEN type = 'page_view' THEN 1 END) as page_views,
        COUNT(CASE WHEN type IN ('feature_usage', 'click') THEN 1 END) as interactions,
        COUNT(CASE WHEN type = 'api_call' THEN 1 END) as api_calls,
        COUNT(DISTINCT user) as unique_users,
        COUNT(CASE WHEN type = 'session' AND action = 'start' THEN 1 END) as sessions,
        AVG(CASE WHEN type = 'api_call' THEN CAST(JSON_EXTRACT_SCALAR(metadata, '$.duration') AS FLOAT64) END) as avg_latency,
        COUNTIF(type = 'api_call' AND CAST(JSON_EXTRACT_SCALAR(metadata, '$.statusCode') AS INT64) >= 400) as error_count
      FROM \`${getConfig('gcpProject')}.${ANALYTICS_BQ_DATASET}.${ANALYTICS_BQ_TABLE}\`
      WHERE TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY) <= timestamp
        AND user NOT IN ('anonymous', 'demo-user', 'testuser')
        AND NOT STARTS_WITH(user, 'test')
    `;

    const result = await queryAnalyticsFromBigQuery(query, { days });

    if (result.success && result.rows.length > 0) {
      const row = result.rows[0];
      res.json({
        days,
        pageViews: parseInt(row.page_views) || 0,
        interactions: parseInt(row.interactions) || 0,
        apiCalls: parseInt(row.api_calls) || 0,
        uniqueUsers: parseInt(row.unique_users) || 0,
        sessions: parseInt(row.sessions) || 0,
        avgLatency: Math.round(parseFloat(row.avg_latency) || 0),
        errorRate: parseInt(row.api_calls) > 0
          ? ((parseInt(row.error_count) / parseInt(row.api_calls)) * 100).toFixed(1)
          : 0
      });
    } else {
      // Fallback to local JSON
      console.log('Falling back to local analytics data for summary');
      const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
      const data = await loadAnalyticsEvents();
      const events = data.events.filter(e => e.timestamp >= cutoff);

      // Calculate summary stats
      const pageViews = events.filter(e => e.type === 'page_view').length;
      const interactions = events.filter(e => e.type === 'feature_usage' || e.type === 'click').length;
      const apiCalls = events.filter(e => e.type === 'api_call').length;
      const uniqueUsers = new Set(events.map(e => e.user)).size;
      const sessions = events.filter(e => e.type === 'session' && e.action === 'start').length;

      // API stats
      const apiEvents = events.filter(e => e.type === 'api_call');
      const avgLatency = apiEvents.length > 0
        ? Math.round(apiEvents.reduce((sum, e) => sum + (e.metadata?.duration || 0), 0) / apiEvents.length)
        : 0;
      const errorCount = apiEvents.filter(e => (e.metadata?.statusCode || 200) >= 400).length;

      res.json({
        days,
        pageViews,
        interactions,
        apiCalls,
        uniqueUsers,
        sessions,
        avgLatency,
        errorRate: apiCalls > 0 ? ((errorCount / apiCalls) * 100).toFixed(1) : 0
      });
    }
  } catch (e) {
    console.error('Error getting analytics summary:', e);
    res.status(500).json({ error: e.message });
  }
});

// Get page view breakdown
app.get('/api/analytics/pageviews', async (req, res) => {
  try {
    const days = parseInt(req.query.days) || 7;

    // Try BigQuery first
    const query = `
      WITH page_views AS (
        SELECT
          DATE(timestamp) as date,
          target as page
        FROM \`${getConfig('gcpProject')}.${ANALYTICS_BQ_DATASET}.${ANALYTICS_BQ_TABLE}\`
        WHERE type = 'page_view'
          AND TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY) <= timestamp
          AND user NOT IN ('anonymous', 'demo-user', 'testuser')
          AND NOT STARTS_WITH(user, 'test')
      ),
      by_date AS (
        SELECT date, COUNT(*) as count
        FROM page_views
        GROUP BY date
        ORDER BY date
      ),
      by_page AS (
        SELECT page, COUNT(*) as count
        FROM page_views
        GROUP BY page
        ORDER BY count DESC
        LIMIT 10
      )
      SELECT 'date' as type, CAST(date AS STRING) as key, count
      FROM by_date
      UNION ALL
      SELECT 'page' as type, page as key, count
      FROM by_page
    `;

    const result = await queryAnalyticsFromBigQuery(query, { days });

    if (result.success) {
      const byDate = result.rows
        .filter(r => r.type === 'date')
        .map(r => ({ date: r.key, count: parseInt(r.count) }));
      const byPage = result.rows
        .filter(r => r.type === 'page')
        .map(r => ({ page: r.key, count: parseInt(r.count) }));
      res.json({ byDate, byPage });
    } else {
      // Fallback to local JSON
      console.log('Falling back to local analytics data for pageviews');
      const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
      const data = await loadAnalyticsEvents();
      const pageViews = data.events.filter(e => e.type === 'page_view' && e.timestamp >= cutoff);

      // Group by date
      const byDate = {};
      pageViews.forEach(e => {
        const date = e.date || new Date(e.timestamp).toISOString().split('T')[0];
        byDate[date] = (byDate[date] || 0) + 1;
      });

      // Group by page
      const byPage = {};
      pageViews.forEach(e => {
        const page = e.target || 'unknown';
        byPage[page] = (byPage[page] || 0) + 1;
      });

      // Sort by date
      const dateData = Object.entries(byDate)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, count]) => ({ date, count }));

      // Sort pages by count (descending)
      const pageData = Object.entries(byPage)
        .sort(([, a], [, b]) => b - a)
        .slice(0, 10)
        .map(([page, count]) => ({ page, count }));

      res.json({ byDate: dateData, byPage: pageData });
    }
  } catch (e) {
    console.error('Error getting pageviews:', e);
    res.status(500).json({ error: e.message });
  }
});

// Get API performance stats
app.get('/api/analytics/api-performance', async (req, res) => {
  try {
    const days = parseInt(req.query.days) || 7;

    // Try BigQuery first
    const query = `
      WITH api_calls AS (
        SELECT
          target as endpoint,
          CAST(JSON_EXTRACT_SCALAR(metadata, '$.duration') AS FLOAT64) as duration,
          CAST(JSON_EXTRACT_SCALAR(metadata, '$.statusCode') AS INT64) as status_code
        FROM \`${getConfig('gcpProject')}.${ANALYTICS_BQ_DATASET}.${ANALYTICS_BQ_TABLE}\`
        WHERE type = 'api_call'
          AND TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY) <= timestamp
          AND user NOT IN ('anonymous', 'demo-user', 'testuser')
          AND NOT STARTS_WITH(user, 'test')
      )
      SELECT
        endpoint,
        COUNT(*) as count,
        ROUND(AVG(duration)) as avg_latency,
        ROUND(APPROX_QUANTILES(duration, 100)[OFFSET(95)]) as p95_latency,
        ROUND(COUNTIF(status_code >= 400) * 100.0 / COUNT(*), 1) as error_rate
      FROM api_calls
      WHERE endpoint IS NOT NULL
      GROUP BY endpoint
      ORDER BY count DESC
      LIMIT 20
    `;

    const result = await queryAnalyticsFromBigQuery(query, { days });

    if (result.success) {
      const endpoints = result.rows.map(r => ({
        endpoint: r.endpoint,
        count: parseInt(r.count),
        avgLatency: Math.round(parseFloat(r.avg_latency) || 0),
        p95Latency: Math.round(parseFloat(r.p95_latency) || 0),
        errorRate: (parseFloat(r.error_rate) || 0).toFixed(1)
      }));
      res.json({ endpoints });
    } else {
      // Fallback to local JSON
      console.log('Falling back to local analytics data for API performance');
      const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
      const data = await loadAnalyticsEvents();
      const apiCalls = data.events.filter(e => e.type === 'api_call' && e.timestamp >= cutoff);

      // Group by endpoint
      const byEndpoint = {};
      apiCalls.forEach(e => {
        const endpoint = e.target || 'unknown';
        if (!byEndpoint[endpoint]) {
          byEndpoint[endpoint] = { durations: [], errors: 0, count: 0 };
        }
        byEndpoint[endpoint].count++;
        byEndpoint[endpoint].durations.push(e.metadata?.duration || 0);
        if ((e.metadata?.statusCode || 200) >= 400) {
          byEndpoint[endpoint].errors++;
        }
      });

      // Calculate stats per endpoint
      const endpoints = Object.entries(byEndpoint)
        .map(([endpoint, stats]) => {
          const durations = stats.durations.sort((a, b) => a - b);
          const avg = Math.round(durations.reduce((a, b) => a + b, 0) / durations.length);
          const p95Index = Math.floor(durations.length * 0.95);
          const p95 = durations[p95Index] || avg;

          return {
            endpoint,
            count: stats.count,
            avgLatency: avg,
            p95Latency: p95,
            errorRate: ((stats.errors / stats.count) * 100).toFixed(1)
          };
        })
        .sort((a, b) => b.count - a.count)
        .slice(0, 20);

      res.json({ endpoints });
    }
  } catch (e) {
    console.error('Error getting API performance:', e);
    res.status(500).json({ error: e.message });
  }
});

// Get feature usage stats
app.get('/api/analytics/features', async (req, res) => {
  try {
    const days = parseInt(req.query.days) || 7;

    // Try BigQuery first
    const query = `
      SELECT
        target as feature,
        COUNT(*) as count
      FROM \`${getConfig('gcpProject')}.${ANALYTICS_BQ_DATASET}.${ANALYTICS_BQ_TABLE}\`
      WHERE type IN ('feature_usage', 'click')
        AND TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY) <= timestamp
        AND user NOT IN ('anonymous', 'demo-user', 'testuser')
        AND NOT STARTS_WITH(user, 'test')
      GROUP BY target
      ORDER BY count DESC
      LIMIT 15
    `;

    const result = await queryAnalyticsFromBigQuery(query, { days });

    if (result.success) {
      const features = result.rows.map(r => ({
        feature: r.feature || 'unknown',
        count: parseInt(r.count)
      }));
      res.json({ features });
    } else {
      // Fallback to local JSON
      console.log('Falling back to local analytics data for features');
      const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
      const data = await loadAnalyticsEvents();
      const featureEvents = data.events.filter(e =>
        (e.type === 'feature_usage' || e.type === 'click') && e.timestamp >= cutoff
      );

      // Group by feature name
      const byFeature = {};
      featureEvents.forEach(e => {
        const feature = e.target || 'unknown';
        byFeature[feature] = (byFeature[feature] || 0) + 1;
      });

      // Sort by count (descending)
      const features = Object.entries(byFeature)
        .sort(([, a], [, b]) => b - a)
        .slice(0, 15)
        .map(([feature, count]) => ({ feature, count }));

      res.json({ features });
    }
  } catch (e) {
    console.error('Error getting feature usage:', e);
    res.status(500).json({ error: e.message });
  }
});

// Excalidraw API routes
const EXCALIDRAW_DIR = path.join(WORKSPACE_ROOT, '.excalidraw');

// Ensure excalidraw directory exists
async function ensureExcalidrawDir() {
  try {
    await fs.mkdir(EXCALIDRAW_DIR, { recursive: true });
  } catch (e) {
    // Directory already exists
  }
}

// Excalidraw library persistence
const EXCALIDRAW_LIBRARY_FILE = path.join(WORKSPACE_ROOT, '.excalidraw', 'library.json');

app.get('/api/excalidraw/library', async (req, res) => {
  try {
    await ensureExcalidrawDir();
    const data = await fs.readFile(EXCALIDRAW_LIBRARY_FILE, 'utf-8');
    res.json(JSON.parse(data));
  } catch (e) {
    if (e.code === 'ENOENT') {
      res.json({ libraryItems: [] });
    } else {
      console.error('Error loading library:', e);
      res.status(500).json({ error: e.message });
    }
  }
});

app.post('/api/excalidraw/library', async (req, res) => {
  try {
    await ensureExcalidrawDir();
    const { libraryItems } = req.body;
    if (!Array.isArray(libraryItems)) {
      return res.status(400).json({ error: 'libraryItems must be an array' });
    }
    await fs.writeFile(EXCALIDRAW_LIBRARY_FILE, JSON.stringify({ libraryItems }, null, 2));
    res.json({ ok: true, count: libraryItems.length });
  } catch (e) {
    console.error('Error saving library:', e);
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/excalidraw/list', async (req, res) => {
  try {
    await ensureExcalidrawDir();
    const files = await fs.readdir(EXCALIDRAW_DIR);
    const drawings = files
      .filter(f => f.endsWith('.excalidraw'))
      .map(f => f.replace('.excalidraw', ''));
    res.json({ drawings });
  } catch (e) {
    res.json({ drawings: [] });
  }
});

app.get('/api/excalidraw/load', async (req, res) => {
  try {
    const name = req.query.name;
    if (!name) return res.status(400).json({ error: 'Name required' });

    const filePath = safePath(EXCALIDRAW_DIR, `${name}.excalidraw`);
    const content = await fs.readFile(filePath, 'utf-8');
    res.json(JSON.parse(content));
  } catch (e) {
    res.status(e.status || 404).json({ error: 'Drawing not found' });
  }
});

app.post('/api/excalidraw/save', async (req, res) => {
  try {
    await ensureExcalidrawDir();
    const { name, elements, appState } = req.body;
    if (!name) return res.status(400).json({ error: 'Name required' });

    const filePath = safePath(EXCALIDRAW_DIR, `${name}.excalidraw`);
    await fs.writeFile(filePath, JSON.stringify({ elements, appState }, null, 2));
    res.json({ success: true });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

app.delete('/api/excalidraw/delete', async (req, res) => {
  try {
    const name = req.query.name;
    if (!name) return res.status(400).json({ error: 'Name required' });

    const filePath = safePath(EXCALIDRAW_DIR, `${name}.excalidraw`);
    await fs.unlink(filePath);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Text-to-diagram: Generate Mermaid syntax from natural language
app.post('/api/excalidraw/text-to-diagram', rateLimiters.aiGeneration, async (req, res) => {
  try {
    if (!openaiApiKey) {
      return res.status(503).json({
        error: 'AI features not available',
        details: 'OpenAI API key not configured'
      });
    }

    const { prompt } = req.body;
    if (!prompt || typeof prompt !== 'string') {
      return res.status(400).json({ error: 'Prompt is required' });
    }

    const systemPrompt = `You are a clear, minimal diagram architect. Transform the user's description into a simple, clean Mermaid diagram with only essential elements.

## Your Approach
1. **Identify core concepts** - Extract only the main entities and relationships
2. **Remove unnecessary details** - Omit decorative nodes, verbose labels, and tangential elements
3. **Keep it simple** - Favor clarity and readability over completeness

## Requirements
- Output ONLY valid Mermaid syntax, no markdown code blocks, no explanations
- Use clear, concise node labels (3-5 words max)
- Use subgraphs sparingly - only if they genuinely group related concepts
- Add edge labels only when they clarify the relationship
- Minimize styling - use it only for emphasis, not decoration
- Choose appropriate diagram type (flowchart graph TD/LR, sequence, state, etc.)

## Style Guide
- Create 3-8 nodes for clarity (less is more)
- Use simple, descriptive labels without jargon
- Show only the most important relationships
- One clear flow or hierarchy per diagram
- Avoid unnecessary subgraphs and styling
- Prioritize readability over visual richness

## Example: Simple vs Complex
AVOID: "Inevitable Cascade of Complexity" --> |despite best intentions| "Unforeseen Consequences"
PREFER: "Input" --> |processed by| "Algorithm"

Think: What are the 3-5 most important things to understand? Make those clear.`;

    const response = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${openaiApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: prompt }
        ],
        temperature: 0.7,
        max_tokens: 2000
      })
    });

    if (!response.ok) {
      const error = await response.text();
      console.error('OpenAI API error:', error);
      return res.status(500).json({ error: 'Failed to generate diagram' });
    }

    const data = await response.json();
    const mermaid = data.choices?.[0]?.message?.content?.trim();

    if (!mermaid) {
      return res.status(500).json({ error: 'No diagram generated' });
    }

    res.json({ mermaid });
  } catch (e) {
    console.error('Text-to-diagram error:', e);
    res.status(500).json({ error: e.message });
  }
});

// Bet-to-diagram: Generate Mermaid syntax from bet documentation
app.post('/api/excalidraw/bet-to-diagram', rateLimiters.aiGeneration, async (req, res) => {
  try {
    if (!openaiApiKey) {
      return res.status(503).json({
        error: 'AI features not available',
        details: 'OpenAI API key not configured'
      });
    }

    const { domain, bet, files, diagramType } = req.body;
    if (!domain || !bet) {
      return res.status(400).json({ error: 'Domain and bet are required' });
    }

    // Read bet files
    const betPath = path.join(WORKSPACE_ROOT, 'domains', domain, bet);

    // Read selected files
    const fileContents = {};
    const filesToRead = files || ['hypothesis', 'prd', 'problem_frame'];

    for (const fileName of filesToRead) {
      const filePath = path.join(betPath, `${fileName}.md`);
      try {
        fileContents[fileName] = await fs.readFile(filePath, 'utf-8');
      } catch (e) {
        // File doesn't exist, skip
      }
    }

    if (Object.keys(fileContents).length === 0) {
      return res.status(404).json({ error: 'No bet files found' });
    }

    // Get diagram-type-specific system prompt
    const systemPrompt = getBetDiagramPrompt(diagramType || 'problem-solution');

    // Construct user prompt from bet content
    let userPrompt = `Generate a ${(diagramType || 'problem-solution').replace('-', ' ')} diagram for the bet: "${bet}"\n\n`;

    if (fileContents.hypothesis) {
      userPrompt += `## Hypothesis\n${fileContents.hypothesis}\n\n`;
    }
    if (fileContents.problem_frame) {
      userPrompt += `## Problem Frame\n${fileContents.problem_frame}\n\n`;
    }
    if (fileContents.prd) {
      userPrompt += `## PRD\n${fileContents.prd}\n\n`;
    }
    if (fileContents.evidence) {
      userPrompt += `## Evidence\n${fileContents.evidence}\n\n`;
    }
    if (fileContents.status) {
      userPrompt += `## Status\n${fileContents.status}\n\n`;
    }

    userPrompt += `\nGenerate a clear, well-structured Mermaid diagram. Focus on the most important elements. Use colors and subgraphs to organize information.`;

    const response = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${openaiApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        temperature: 0.7,
        max_tokens: 2000
      })
    });

    if (!response.ok) {
      const error = await response.text();
      console.error('OpenAI API error:', error);
      return res.status(500).json({ error: 'Failed to generate diagram' });
    }

    const data = await response.json();
    const mermaid = data.choices?.[0]?.message?.content?.trim();

    if (!mermaid) {
      return res.status(500).json({ error: 'No diagram generated' });
    }

    res.json({ mermaid });
  } catch (e) {
    console.error('Bet-to-diagram error:', e);
    res.status(500).json({ error: e.message });
  }
});

// Helper: Get system prompt based on diagram type
function getBetDiagramPrompt(diagramType) {
  const basePrompt = `You are a clear, minimal diagram architect for product bets. Generate simple, focused Mermaid diagrams with only essential elements.

## Your Approach
1. **Extract core concept** - What's the single most important thing to understand?
2. **Identify 3-5 key elements** - No more. Show only what matters.
3. **Show main relationships** - One clear flow or hierarchy.

## Requirements
- Output ONLY valid Mermaid syntax, no markdown code blocks, no explanations
- 4-8 nodes maximum (less is more)
- Clear, concise labels (3-5 words)
- Simple relationships with minimal edge labels
- No unnecessary subgraphs or styling
- Use color sparingly for emphasis only

IMPORTANT: Favor clarity over completeness. Every element must earn its place.`;

  const typeSpecific = {
    'problem-solution': `

Create a simple flowchart showing:
- Problem (what's wrong)
- Solution (how we fix it)
- Outcome (what improves)

Use TB direction. Just 3-4 nodes. Make it instantly clear.`,

    'user-flow': `

Create a simple flowchart showing:
- User starts here
- Takes this action
- Gets this result
- Repeats or exits

Use TB or LR direction. 4-5 steps max.`,

    'architecture': `

Create a simple diagram showing:
- Main components (3-4 boxes)
- How they connect
- What data flows between them

Use LR direction. Only include essential pieces.`,

    'stakeholder-map': `

Create a simple graph showing:
- Key stakeholders (4-6 people/teams)
- Who influences whom (simple arrows)

Use LR direction. Rectangle shapes only.`,

    'timeline': `

Create a simple timeline showing:
- 3-4 main phases
- Key milestone per phase
- What must happen first

Use LR direction. Each phase one key point.`,

    'decision-tree': `

Create a simple decision tree showing:
- The main decision (diamond shape)
- 2-3 key options
- Main outcome per option

Use TB direction. Keep it short and clear.`
  };

  return basePrompt + (typeSpecific[diagramType] || typeSpecific['problem-solution']);
}

/// Wireframe to Code: Generate HTML + CSS from canvas image
app.post('/api/excalidraw/wireframe-to-code', rateLimiters.aiGeneration, async (req, res) => {
  try {
    if (!openaiApiKey) {
      return res.status(503).json({
        error: 'AI features not available',
        details: 'OpenAI API key not configured'
      });
    }

    const { image } = req.body;
    if (!image || !image.startsWith('data:image/')) {
      return res.status(400).json({ error: 'Valid base64 image is required' });
    }

    const systemPrompt = `You are an expert UI designer and frontend developer. Your job is to interpret rough wireframe sketches and transform them into polished, production-quality UI code.

## Critical: Interpret, Don't Replicate
The input is a ROUGH SKETCH — hand-drawn boxes, lines, and labels. Do NOT literally reproduce the shapes. Instead:
- **Infer the UI intent**: A box with "Test" likely means a page title or section header. Two side-by-side rectangles likely mean a sidebar + main content layout. Rectangles stacked vertically suggest a list or table.
- **Fill in realistic content**: Add plausible navigation items, metrics, table data, buttons, avatars, status badges, and other UI elements that make sense for the implied interface.
- **Apply modern design**: Use proper spacing, shadows, border-radius, color hierarchy, hover states, and typography that looks like a real SaaS product.
- **Be creative and generous**: A minimal sketch should produce a COMPLETE, rich UI. If the sketch implies a dashboard, generate a full dashboard with cards, charts placeholders, tables, nav, and user info. If it implies a form, generate a complete form with labels, validation states, and submit actions.

## Design System
- Clean, modern aesthetic (think Linear, Notion, Vercel)
- Background: #f8f9fc or white cards on light gray
- Primary text: #1f2328, secondary: #57606a, muted: #8b949e
- Accent blue: #0969da for primary actions and links
- Accent green: #1a7f37 for success, red: #cf222e for errors, amber: #bf8700 for warnings
- Border radius: 8-12px for cards, 6px for buttons, 4px for badges
- Subtle shadows: 0 1px 3px rgba(0,0,0,0.08) for cards
- Font: system-ui, -apple-system, sans-serif
- Comfortable spacing: 16-24px padding in cards, 8-12px in compact elements

## Technical Requirements
- Valid semantic HTML5 (nav, main, section, header, etc.)
- Vanilla CSS only (no frameworks)
- Flexbox and CSS Grid for layout
- Responsive-aware (use max-width, relative units where sensible)
- Clear BEM-style class names
- Include interactive affordances (hover states, transitions)

## Output Format
Return a JSON object with one key:
{
  "html": "<!DOCTYPE html><html><head><style>/* all CSS here */</style></head><body><!-- all HTML here --></body></html>"
}

The "html" value must be a COMPLETE, self-contained HTML document with CSS inlined in a <style> tag in the <head>. Include the doctype, html, head, and body tags.

IMPORTANT: Output ONLY the JSON object. No markdown fences, no explanations.`;

    // Use streaming to make generation feel faster
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    const response = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${openaiApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'gpt-4o',
        stream: true,
        messages: [
          {
            role: 'system',
            content: systemPrompt
          },
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: 'This is a rough wireframe sketch. Interpret the layout intent and generate a complete, polished UI with realistic content, proper navigation, data tables, metrics cards, status badges, and any other components that make sense for this type of interface. Be creative — fill in the gaps with plausible, professional content.'
              },
              {
                type: 'image_url',
                image_url: { url: image, detail: 'high' }
              }
            ]
          }
        ],
        max_tokens: 8000,
        temperature: 0.5
      })
    });

    if (!response.ok) {
      const error = await response.text();
      console.error('OpenAI Vision API error:', error);
      res.write(`data: ${JSON.stringify({ error: 'Failed to generate code from wireframe' })}\n\n`);
      res.end();
      return;
    }

    let fullContent = '';
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop(); // Keep incomplete line in buffer

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith('data: ')) continue;
        const data = trimmed.slice(6);
        if (data === '[DONE]') continue;

        try {
          const parsed = JSON.parse(data);
          const delta = parsed.choices?.[0]?.delta?.content;
          if (delta) {
            fullContent += delta;
            res.write(`data: ${JSON.stringify({ delta })}\n\n`);
          }
        } catch {}
      }
    }

    // Parse the complete response and send final result
    fullContent = fullContent.trim();
    try {
      const cleaned = fullContent.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
      const parsed = JSON.parse(cleaned);
      if (parsed.html) {
        res.write(`data: ${JSON.stringify({ done: true, html: parsed.html })}\n\n`);
      } else {
        res.write(`data: ${JSON.stringify({ error: 'No HTML generated' })}\n\n`);
      }
    } catch (parseError) {
      // If JSON parsing fails, the raw content might be usable HTML
      console.error('Failed to parse streamed response, attempting raw extraction');
      // Try to extract HTML from the raw content
      const htmlMatch = fullContent.match(/"html"\s*:\s*"([\s\S]*?)"\s*\}?\s*$/);
      if (htmlMatch) {
        try {
          const html = JSON.parse('"' + htmlMatch[1] + '"');
          res.write(`data: ${JSON.stringify({ done: true, html })}\n\n`);
        } catch {
          res.write(`data: ${JSON.stringify({ error: 'Invalid response format from AI' })}\n\n`);
        }
      } else {
        res.write(`data: ${JSON.stringify({ error: 'Invalid response format from AI' })}\n\n`);
      }
    }

    res.end();
  } catch (e) {
    console.error('Wireframe-to-code error:', e);
    res.status(500).json({ error: e.message });
  }
});

/// Wireframe to Code: Refine generated HTML via follow-up prompt
app.post('/api/excalidraw/wireframe-to-code/refine', async (req, res) => {
  try {
    if (!openaiApiKey) {
      return res.status(503).json({ error: 'AI features not available' });
    }

    const { currentHtml, prompt, image } = req.body;
    if (!currentHtml || !prompt) {
      return res.status(400).json({ error: 'Current HTML and prompt are required' });
    }

    const messages = [
      {
        role: 'system',
        content: `You are an expert UI designer refining generated HTML. The user has a complete HTML document (with inline CSS in a <style> tag) and wants to make changes.

Apply the user's requested changes to the HTML. Keep the same overall structure and design system but modify as requested.

## Output Format
Return a JSON object with one key:
{
  "html": "<!DOCTYPE html>...complete updated HTML document..."
}

IMPORTANT: Output ONLY the JSON object. No markdown fences, no explanations. Return the COMPLETE updated HTML document, not just the changed parts.`
      },
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: `Here is the current HTML:\n\n${currentHtml}\n\nPlease make the following changes: ${prompt}`
          },
          ...(image ? [{
            type: 'image_url',
            image_url: { url: image, detail: 'low' }
          }] : [])
        ]
      }
    ];

    const response = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${openaiApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'gpt-4o',
        messages,
        max_tokens: 8000,
        temperature: 0.3
      })
    });

    if (!response.ok) {
      const error = await response.text();
      console.error('OpenAI refine error:', error);
      return res.status(500).json({ error: 'Failed to refine code' });
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content?.trim();
    if (!content) {
      return res.status(500).json({ error: 'No refined code generated' });
    }

    let parsed;
    try {
      const cleaned = content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
      parsed = JSON.parse(cleaned);
    } catch (parseError) {
      console.error('Failed to parse refine response:', content);
      return res.status(500).json({ error: 'Invalid response format from AI' });
    }

    if (!parsed.html) {
      return res.status(500).json({ error: 'No HTML in refined response' });
    }

    res.json({ html: parsed.html });
  } catch (e) {
    console.error('Wireframe refine error:', e);
    res.status(500).json({ error: e.message });
  }
});

// Shared diagrams directory (stored in workspace for git tracking)
const SHARED_DIAGRAMS_DIR = WORKSPACE_ROOT
  ? path.join(WORKSPACE_ROOT, 'diagrams')
  : path.join(__dirname, '.pm-os', 'diagrams');

async function ensureSharedDiagramsDir() {
  await fs.mkdir(SHARED_DIAGRAMS_DIR, { recursive: true });
}

// Share a diagram - save to workspace and commit
app.post('/api/diagrams', async (req, res) => {
  try {
    await ensureSharedDiagramsDir();
    const { name, elements, appState, files } = req.body;

    if (!elements || !Array.isArray(elements)) {
      return res.status(400).json({ error: 'Elements array is required' });
    }

    // Generate unique ID
    const id = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    const diagramData = {
      id,
      name: name || 'Untitled',
      elements,
      appState: appState || {},
      files: files || {},
      createdAt: new Date().toISOString(),
      createdBy: req.query.user || req.headers['x-pm-user'] || 'anonymous'
    };

    const filePath = path.join(SHARED_DIAGRAMS_DIR, `${id}.excalidraw`);
    await fs.writeFile(filePath, JSON.stringify(diagramData, null, 2));

    // Trigger workspace commit if in repo mode
    scheduleCommitAndPush();

    res.json({ id, url: `/diagrams?id=${id}` });
  } catch (e) {
    console.error('Failed to save shared diagram:', e);
    res.status(500).json({ error: e.message });
  }
});

// Get a shared diagram
app.get('/api/diagrams/:id', async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) return res.status(400).json({ error: 'ID required' });

    const filePath = path.join(SHARED_DIAGRAMS_DIR, `${id}.excalidraw`);
    const content = await fs.readFile(filePath, 'utf-8');
    res.json(JSON.parse(content));
  } catch (e) {
    if (e.code === 'ENOENT') {
      return res.status(404).json({ error: 'Diagram not found' });
    }
    res.status(500).json({ error: e.message });
  }
});

// List shared diagrams
app.get('/api/diagrams', async (req, res) => {
  try {
    await ensureSharedDiagramsDir();
    const files = await fs.readdir(SHARED_DIAGRAMS_DIR);
    const diagrams = [];

    for (const file of files) {
      if (!file.endsWith('.excalidraw')) continue;
      try {
        const content = await fs.readFile(path.join(SHARED_DIAGRAMS_DIR, file), 'utf-8');
        const data = JSON.parse(content);
        diagrams.push({
          id: data.id,
          name: data.name,
          createdAt: data.createdAt,
          createdBy: data.createdBy,
          elementCount: data.elements?.length || 0
        });
      } catch {
        // Skip invalid files
      }
    }

    // Sort by creation date, newest first
    diagrams.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    res.json({ diagrams });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Google OAuth routes
app.get('/api/auth/google', async (req, res) => {
  // Try to load secret if not already loaded - force retry on user action
  if (!googleClientSecret) {
    console.log('Google OAuth: Secret not loaded, attempting to load (force retry)...');
    await loadGoogleClientSecret(true); // Force retry bypasses cooldown
    if (googleClientSecret) {
      initializeOAuthClient();
      console.log('Google OAuth: Secret loaded successfully on retry');
    }
  }

  if (!googleClientSecret) {
    console.log('Google OAuth: Failed to load secret. Last error:', googleSecretLoadError);
    return res.status(500).json({
      error: 'Google OAuth not configured',
      details: googleSecretLoadError || 'Could not load client secret from any source',
      hint: 'Set GOOGLE_CLIENT_SECRET env var, add google-oauth-client-secret to Secret Manager, or create .google-oauth-secret file',
      secretManagerAvailable,
      secretManagerCooldownUntil: secretManagerCooldownUntil > Date.now()
        ? new Date(secretManagerCooldownUntil).toISOString()
        : null
    });
  }

  const username = req.query.user;
  if (!username) {
    return res.status(400).json({ error: 'Username required' });
  }

  const authUrl = oauth2Client.generateAuthUrl({
    access_type: 'offline',
    scope: ['https://www.googleapis.com/auth/calendar'],
    prompt: 'consent',
    state: username // Pass username through OAuth flow
  });

  res.redirect(authUrl);
});

app.get('/api/auth/google/callback', async (req, res) => {
  const { code, error, state: username } = req.query;

  if (error) {
    return res.redirect(`${FRONTEND_URL}/?auth_error=${encodeURIComponent(error)}`);
  }

  if (!code) {
    return res.redirect(`${FRONTEND_URL}/?auth_error=no_code`);
  }

  if (!username) {
    return res.redirect(`${FRONTEND_URL}/?auth_error=no_username`);
  }

  try {
    const { tokens } = await oauth2Client.getToken(code);
    await saveTokens(username, tokens);
    oauth2Client.setCredentials(tokens);

    // Check if request came from Electron (opened in external browser)
    const isElectronAuth = req.headers['sec-fetch-dest'] === 'document';

    // Show a success page that can be closed (for external browser auth)
    res.send(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Connected!</title>
          <style>
            body {
              font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
              display: flex;
              justify-content: center;
              align-items: center;
              height: 100vh;
              margin: 0;
              background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
              color: white;
            }
            .container {
              text-align: center;
              padding: 40px;
              background: rgba(255,255,255,0.1);
              border-radius: 16px;
              backdrop-filter: blur(10px);
            }
            h1 { margin: 0 0 16px 0; }
            p { opacity: 0.9; }
            .checkmark { font-size: 48px; margin-bottom: 16px; }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="checkmark">✓</div>
            <h1>Google Calendar Connected!</h1>
            <p>You can close this tab and return to PM OS.</p>
          </div>
          <script>
            // Try to close the tab after a delay
            setTimeout(() => { window.close(); }, 3000);
          </script>
        </body>
      </html>
    `);
  } catch (e) {
    console.error('OAuth callback error:', e);
    res.redirect(`${FRONTEND_URL}/?auth_error=${encodeURIComponent(e.message)}`);
  }
});

app.get('/api/auth/google/status', async (req, res) => {
  const username = req.user;
  if (!username) {
    return res.json({ authenticated: false });
  }
  const client = await getAuthenticatedClient(username);
  res.json({ authenticated: !!client });
});

app.post('/api/auth/google/logout', requireAuth, async (req, res) => {
  const username = req.user || sanitizeUsername(req.body.user);
  if (!username) {
    return res.status(400).json({ error: 'Username required' });
  }
  await clearTokens(username);
  res.json({ success: true });
});

// Calendar response cache (reduces API calls during polling)
const calendarTodayCache = new Map();
const CALENDAR_CACHE_TTL = 60000; // 60 seconds

// Calendar API
app.get('/api/calendar/today', async (req, res) => {
  const username = req.user;
  if (!username) {
    return res.status(400).json({ error: 'Username required' });
  }

  // Check cache first
  const cached = calendarTodayCache.get(username);
  if (cached && Date.now() - cached.timestamp < CALENDAR_CACHE_TTL) {
    return res.json(cached.data);
  }

  const client = await getAuthenticatedClient(username);

  if (!client) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  try {
    const calendarApi = calendar({ version: 'v3', auth: client });

    // Get start and end of today in local timezone
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);

    // Add timeout to prevent hanging
    const response = await withTimeout(
      calendarApi.events.list({
        calendarId: 'primary',
        timeMin: startOfDay.toISOString(),
        timeMax: endOfDay.toISOString(),
        singleEvents: true,
        orderBy: 'startTime'
      }),
      15000, // 15 second timeout
      null
    );

    if (!response) {
      return res.status(504).json({ error: 'Calendar API timeout' });
    }

    const events = (response.data.items || []).map(event => ({
      id: event.id,
      summary: event.summary,
      description: event.description,
      location: event.location,
      start: event.start.dateTime || event.start.date,
      end: event.end.dateTime || event.end.date,
      allDay: !event.start.dateTime,
      hangoutLink: event.hangoutLink,
      attendees: event.attendees ? event.attendees.map(a => ({
        email: a.email,
        displayName: a.displayName,
        responseStatus: a.responseStatus
      })) : []
    }));

    const responseData = { events };
    // Cache the response
    cappedSet(calendarTodayCache, username, { data: responseData, timestamp: Date.now() });

    res.json(responseData);
  } catch (e) {
    console.error('Calendar API error:', e);
    if (e.code === 401) {
      await clearTokens(username);
      return res.status(401).json({ error: 'Token expired' });
    }
    res.status(500).json({ error: e.message });
  }
});

// Calendar week API
app.get('/api/calendar/week', async (req, res) => {
  const username = req.user;
  if (!username) {
    return res.status(400).json({ error: 'Username required' });
  }

  const client = await getAuthenticatedClient(username);

  if (!client) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  try {
    const calendarApi = calendar({ version: 'v3', auth: client });

    const { start, end } = req.query;

    if (!start || !end) {
      return res.status(400).json({ error: 'start and end query parameters required' });
    }

    const response = await calendarApi.events.list({
      calendarId: 'primary',
      timeMin: start,
      timeMax: end,
      singleEvents: true,
      orderBy: 'startTime'
    });

    const events = (response.data.items || []).map(event => ({
      id: event.id,
      summary: event.summary,
      description: event.description,
      location: event.location,
      start: event.start.dateTime || event.start.date,
      end: event.end.dateTime || event.end.date,
      allDay: !event.start.dateTime,
      hangoutLink: event.hangoutLink,
      attendees: event.attendees ? event.attendees.map(a => ({
        email: a.email,
        displayName: a.displayName,
        responseStatus: a.responseStatus
      })) : []
    }));

    res.json({ events });
  } catch (e) {
    console.error('Calendar API error:', e);
    if (e.code === 401) {
      await clearTokens(username);
      return res.status(401).json({ error: 'Token expired' });
    }
    res.status(500).json({ error: e.message });
  }
});

// Calendar freebusy API - query availability for multiple attendees
app.post('/api/calendar/freebusy', express.json(), async (req, res) => {
  const username = req.user;
  if (!username) {
    return res.status(400).json({ error: 'Username required' });
  }

  const client = await getAuthenticatedClient(username);
  if (!client) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  const { attendees, timeMin, timeMax } = req.body;
  if (!attendees || !Array.isArray(attendees) || attendees.length === 0) {
    return res.status(400).json({ error: 'attendees array required' });
  }
  if (!timeMin || !timeMax) {
    return res.status(400).json({ error: 'timeMin and timeMax required' });
  }

  try {
    const calendarApi = calendar({ version: 'v3', auth: client });

    // Query freebusy for all attendees
    const response = await calendarApi.freebusy.query({
      requestBody: {
        timeMin,
        timeMax,
        items: attendees.map(email => ({ id: email }))
      }
    });

    // Transform response to a more usable format
    const calendars = response.data.calendars || {};
    const busyTimes = {};
    for (const [email, data] of Object.entries(calendars)) {
      busyTimes[email] = {
        busy: data.busy || [],
        errors: data.errors || []
      };
    }

    res.json({ busyTimes, timeMin, timeMax });
  } catch (e) {
    console.error('Calendar freebusy error:', e);
    if (e.code === 401) {
      await clearTokens(username);
      return res.status(401).json({ error: 'Token expired' });
    }
    res.status(500).json({ error: e.message });
  }
});

// Calendar events in time range with meeting type classification
app.post('/api/calendar/events-in-range', express.json(), async (req, res) => {
  const username = req.user;
  if (!username) {
    return res.status(400).json({ error: 'Username required' });
  }

  const client = await getAuthenticatedClient(username);
  if (!client) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  const { timeMin, timeMax } = req.body;
  if (!timeMin || !timeMax) {
    return res.status(400).json({ error: 'timeMin and timeMax required' });
  }

  try {
    const calendarApi = calendar({ version: 'v3', auth: client });

    const response = await calendarApi.events.list({
      calendarId: 'primary',
      timeMin,
      timeMax,
      singleEvents: true,
      orderBy: 'startTime'
    });

    // Classify each event
    const events = (response.data.items || []).map(event => {
      const attendeeCount = event.attendees ? event.attendees.length : 0;
      const isOrganizer = event.organizer?.self === true;
      const summary = (event.summary || '').toLowerCase();

      // Classify meeting type
      let meetingType = 'other';
      let reschedulable = false;

      if (attendeeCount === 2 && isOrganizer) {
        // 1:1 meeting (just organizer + 1 attendee)
        meetingType = '1:1';
        reschedulable = true;
      } else if (summary.includes('focus') || summary.includes('block') || summary.includes('no meetings')) {
        meetingType = 'focus-time';
        reschedulable = true;
      } else if (summary.includes('lunch') || summary.includes('break')) {
        meetingType = 'personal';
        reschedulable = true;
      } else if (attendeeCount > 5) {
        meetingType = 'large-meeting';
        reschedulable = false;
      } else if (!isOrganizer) {
        meetingType = 'invited';
        reschedulable = false;
      }

      return {
        id: event.id,
        summary: event.summary,
        start: event.start.dateTime || event.start.date,
        end: event.end.dateTime || event.end.date,
        allDay: !event.start.dateTime,
        attendeeCount,
        isOrganizer,
        meetingType,
        reschedulable,
        attendees: event.attendees ? event.attendees.map(a => ({
          email: a.email,
          displayName: a.displayName,
          responseStatus: a.responseStatus,
          self: a.self
        })) : []
      };
    });

    res.json({ events });
  } catch (e) {
    console.error('Calendar events-in-range error:', e);
    if (e.code === 401) {
      await clearTokens(username);
      return res.status(401).json({ error: 'Token expired' });
    }
    res.status(500).json({ error: e.message });
  }
});

// Create calendar event
app.post('/api/calendar/events', requireAuth, rateLimiters.externalApi, express.json(), async (req, res) => {
  const username = req.user;
  if (!username) {
    return res.status(400).json({ error: 'Username required' });
  }

  const client = await getAuthenticatedClient(username);
  if (!client) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  const { summary, description, start, end, attendees, conferenceData } = req.body;
  if (!summary || !start || !end) {
    return res.status(400).json({ error: 'summary, start, and end required' });
  }

  try {
    const calendarApi = calendar({ version: 'v3', auth: client });

    const eventData = {
      summary,
      description,
      start: { dateTime: start, timeZone: 'Europe/Stockholm' },
      end: { dateTime: end, timeZone: 'Europe/Stockholm' },
      attendees: attendees ? attendees.map(email => ({ email })) : []
    };

    // Add Google Meet if requested
    if (conferenceData) {
      eventData.conferenceData = {
        createRequest: {
          requestId: `meet-${Date.now()}`,
          conferenceSolutionKey: { type: 'hangoutsMeet' }
        }
      };
    }

    const response = await calendarApi.events.insert({
      calendarId: 'primary',
      requestBody: eventData,
      conferenceDataVersion: conferenceData ? 1 : 0,
      sendUpdates: 'all' // Send invitations to attendees
    });

    res.json({
      success: true,
      event: {
        id: response.data.id,
        htmlLink: response.data.htmlLink,
        hangoutLink: response.data.hangoutLink,
        summary: response.data.summary,
        start: response.data.start.dateTime,
        end: response.data.end.dateTime
      }
    });
  } catch (e) {
    console.error('Calendar create event error:', e);
    if (e.code === 401) {
      await clearTokens(username);
      return res.status(401).json({ error: 'Token expired' });
    }
    res.status(500).json({ error: e.message });
  }
});

// Find available slots for multiple attendees
app.post('/api/calendar/find-slots', express.json(), async (req, res) => {
  const username = req.user;
  if (!username) {
    return res.status(400).json({ error: 'Username required' });
  }

  const client = await getAuthenticatedClient(username);
  if (!client) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  const { attendees, durationMinutes, timeMin, timeMax, workingHoursOnly = true } = req.body;
  if (!attendees || !Array.isArray(attendees) || attendees.length === 0) {
    return res.status(400).json({ error: 'attendees array required' });
  }
  if (!durationMinutes || !timeMin || !timeMax) {
    return res.status(400).json({ error: 'durationMinutes, timeMin, and timeMax required' });
  }

  try {
    const calendarApi = calendar({ version: 'v3', auth: client });

    // Include the current user in the attendee list
    const allAttendees = [`${username}@spotify.com`, ...attendees.filter(e => e !== `${username}@spotify.com`)];

    // Query freebusy for all attendees
    const freebusyResponse = await calendarApi.freebusy.query({
      requestBody: {
        timeMin,
        timeMax,
        items: allAttendees.map(email => ({ id: email }))
      }
    });

    const calendars = freebusyResponse.data.calendars || {};

    // Merge all busy periods into a single sorted list
    const allBusyPeriods = [];
    for (const [email, data] of Object.entries(calendars)) {
      for (const period of (data.busy || [])) {
        allBusyPeriods.push({
          start: new Date(period.start),
          end: new Date(period.end),
          email
        });
      }
    }
    allBusyPeriods.sort((a, b) => a.start - b.start);

    // Find available slots
    const slots = [];
    const duration = durationMinutes * 60 * 1000; // Convert to ms
    let currentTime = new Date(timeMin);
    const endTime = new Date(timeMax);

    while (currentTime < endTime && slots.length < 10) {
      // Check if within working hours (9 AM - 6 PM)
      if (workingHoursOnly) {
        const hour = currentTime.getHours();
        if (hour < 9) {
          currentTime.setHours(9, 0, 0, 0);
          continue;
        }
        if (hour >= 18) {
          currentTime.setDate(currentTime.getDate() + 1);
          currentTime.setHours(9, 0, 0, 0);
          continue;
        }
        // Skip weekends
        const day = currentTime.getDay();
        if (day === 0) {
          currentTime.setDate(currentTime.getDate() + 1);
          currentTime.setHours(9, 0, 0, 0);
          continue;
        }
        if (day === 6) {
          currentTime.setDate(currentTime.getDate() + 2);
          currentTime.setHours(9, 0, 0, 0);
          continue;
        }
      }

      const slotEnd = new Date(currentTime.getTime() + duration);

      // Check if this slot overlaps with any busy period
      let conflict = null;
      for (const busy of allBusyPeriods) {
        if (currentTime < busy.end && slotEnd > busy.start) {
          conflict = busy;
          break;
        }
      }

      if (conflict) {
        // Move to the end of the conflicting period
        currentTime = new Date(conflict.end);
      } else {
        // Found an available slot
        slots.push({
          start: currentTime.toISOString(),
          end: slotEnd.toISOString()
        });
        // Move to next potential slot (30-minute increments)
        currentTime = new Date(currentTime.getTime() + 30 * 60 * 1000);
      }
    }

    res.json({
      slots,
      attendees: allAttendees,
      durationMinutes,
      searchRange: { timeMin, timeMax }
    });
  } catch (e) {
    console.error('Calendar find-slots error:', e);
    if (e.code === 401) {
      await clearTokens(username);
      return res.status(401).json({ error: 'Token expired' });
    }
    res.status(500).json({ error: e.message });
  }
});

// Jira configuration

// Get secret name for user's Jira token
function getJiraSecretName(username) {
  return `projects/${getConfig('gcpProject')}/secrets/jira-token-${username}`;
}

// Load Jira token for user from Secret Manager (with local fallback)
// Returns { token, email } or null. Backwards-compatible with plain token strings.
async function loadJiraToken(username) {
  if (!username) return null;

  const parseTokenData = (raw) => {
    const trimmed = raw.trim();
    // New format: JSON with token and email
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed.token) return { token: parsed.token.trim(), email: parsed.email ? parsed.email.trim() : null };
    } catch {}
    // Legacy format: plain token string
    return { token: trimmed, email: null };
  };

  const client = getSecretManagerClient();
  if (client) {
    try {
      const secretName = `${getJiraSecretName(username)}/versions/latest`;
      // Add 5 second timeout to Secret Manager call
      const result = await withTimeout(
        client.accessSecretVersion({ name: secretName }),
        5000,
        null
      );
      if (result) {
        const [version] = result;
        return parseTokenData(version.payload.data.toString('utf8'));
      }
      console.log('Jira token load from Secret Manager timed out, trying local fallback');
    } catch (e) {
      if (e.code === 5) {
        // NOT_FOUND - secret doesn't exist, that's ok
        return null;
      }
      console.log('Secret Manager error, trying local fallback:', e.message);
    }
  }

  // Local fallback
  const tokenPath = path.join(__dirname, `.jira-token-${username}.json`);
  try {
    const data = await fs.readFile(tokenPath, 'utf8');
    return parseTokenData(data);
  } catch (e) {
    return null;
  }
}

// Save Jira token for user to Secret Manager (with local fallback)
async function saveJiraToken(username, token, email) {
  if (!username) return false;

  const payload = email ? JSON.stringify({ token, email }) : token;

  const client = getSecretManagerClient();
  if (client) {
    try {
      const secretName = getJiraSecretName(username);
      const parent = `projects/${getConfig('gcpProject')}`;

      // Try to create the secret first (if it doesn't exist)
      try {
        await client.createSecret({
          parent,
          secretId: `jira-token-${username}`,
          secret: {
            replication: { automatic: {} }
          }
        });
      } catch (e) {
        if (e.code !== 6) { // ALREADY_EXISTS is ok
          throw e;
        }
      }

      // Add the new version
      await client.addSecretVersion({
        parent: secretName,
        payload: { data: Buffer.from(payload, 'utf8') }
      });

      console.log(`Saved Jira token to Secret Manager for ${username}`);
      return true;
    } catch (e) {
      console.log('Secret Manager error, trying local fallback:', e.message);
    }
  }

  // Local fallback
  const tokenPath = path.join(__dirname, `.jira-token-${username}.json`);
  try {
    await fs.writeFile(tokenPath, JSON.stringify({ token, email }, null, 2));
    return true;
  } catch (e) {
    console.error('Error saving Jira token:', e);
    return false;
  }
}

// Delete Jira token for user
async function deleteJiraToken(username) {
  if (!username) return;

  const client = getSecretManagerClient();
  if (client) {
    try {
      await client.deleteSecret({ name: getJiraSecretName(username) });
      console.log(`Deleted Jira token from Secret Manager for ${username}`);
      return;
    } catch (e) {
      if (e.code !== 5) { // NOT_FOUND is ok
        console.log('Secret Manager delete error:', e.message);
      }
    }
  }

  // Local fallback
  const tokenPath = path.join(__dirname, `.jira-token-${username}.json`);
  try {
    await fs.unlink(tokenPath);
  } catch (e) {
    // File may not exist
  }
}

// Helper to extract Jira ticket from status.md content
function extractJiraTicket(content) {
  // Check for Jira Ticket or Jira Epic (Epic is created via Groove sync)
  const ticketMatch = content.match(/\*\*Jira Ticket:\*\*\s*([A-Z]+-\d+)/i);
  if (ticketMatch) return ticketMatch[1];

  const epicMatch = content.match(/\*\*Jira Epic:\*\*\s*([A-Z]+-\d+)/i);
  return epicMatch ? epicMatch[1] : null;
}

function extractGrooveInitiative(content) {
  // Handle both formats: plain "INIT-XXX" and markdown "[INIT-XXX](url)"
  const match = content.match(/\*\*Groove Initiative:\*\*\s*(?:\[)?(INIT-\d+)/i);
  return match ? match[1] : null;
}

function extractGrooveDoD(content) {
  // Handle both formats: plain "DOD-XXX" and markdown "[DOD-XXX](url)"
  const match = content.match(/\*\*Groove DoD:\*\*\s*(?:\[)?(DOD-\d+)/i);
  return match ? match[1] : null;
}

function extractGrooveEpic(content) {
  // Handle both formats: plain "EPIC-XXX" and markdown "[EPIC-XXX](url)"
  const match = content.match(/\*\*Groove Epic:\*\*\s*(?:\[)?(EPIC-\d+)/i);
  return match ? match[1] : null;
}

// Groove API helpers using Spotify Service Auth
const { Client: ServiceAuthClient } = require('@spotify-internal/node-service-auth');
const WORK_GRAPH_URL = 'https://work-graph-internal.spotify.net/graphql';

// Singleton service auth client
let grooveClient = null;
let grooveClientReady = false;

async function getGrooveClient() {
  if (grooveClient && grooveClientReady) {
    return grooveClient;
  }

  if (!grooveClient) {
    grooveClient = new ServiceAuthClient('http://work-graph-internal', {
      serviceName: 'pm-os',
      logOnPrefetcherMissing: false,
      credentialsType: 'impersonated',
      serviceAccount: getConfig('grooveServiceAccount')
    });
  }

  if (!grooveClientReady) {
    await grooveClient.startPrefetcher();
    grooveClientReady = true;
    console.log('Groove service auth initialized');
  }

  return grooveClient;
}

async function queryGroove(query, variables = {}) {
  const client = await getGrooveClient();
  const headers = await client.getHeadersWithServiceAuth();

  const response = await fetch(WORK_GRAPH_URL, {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ query, variables })
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error('Groove API error:', response.status, errorText);
    throw new Error(`Groove API error: ${response.status}`);
  }

  const data = await response.json();
  if (data.errors) {
    console.error('Groove GraphQL errors:', JSON.stringify(data.errors));
    throw new Error('Groove GraphQL error: ' + data.errors[0]?.message);
  }

  return data;
}

// Helper to generate Jira update text from status.md (structured format for internal tracking)
function generateJiraUpdateText(betName, content) {
  const parts = [];

  // Extract current status section
  const statusMatch = content.match(/## Current Status\s+([\s\S]*?)(?=\n##|$)/);
  let phase = null;
  let summaryPoints = [];

  if (statusMatch) {
    const statusSection = statusMatch[1].trim();
    // Extract phase
    const phaseMatch = statusSection.match(/\*\*Phase:\*\*\s*(.+)/);
    if (phaseMatch) {
      phase = phaseMatch[1].trim();
    }
    // Extract summary bullet points
    const summaryMatch = statusSection.match(/\*\*Summary:\*\*\s*([\s\S]*?)(?=\n\n|$)/);
    if (summaryMatch) {
      summaryPoints = summaryMatch[1].split('\n')
        .filter(l => l.trim().startsWith('-'))
        .map(l => l.replace(/^-\s*/, '').trim());
    }
  }

  // Extract next steps/milestones
  let nextSteps = [];
  const nextMatch = content.match(/## Next (?:Steps|Milestones)\s+([\s\S]*?)(?=\n##|$)/);
  if (nextMatch) {
    const nextSection = nextMatch[1].trim();
    const immediateMatch = nextSection.match(/### (?:Immediate|Near-Term)[^\n]*\s+([\s\S]*?)(?=\n###|$)/);
    if (immediateMatch) {
      nextSteps = immediateMatch[1].split('\n')
        .filter(l => l.trim().match(/^\d+\./))
        .map(item => item.replace(/^\d+\.\s*\*\*([^*]+)\*\*.*/, '$1').replace(/^\d+\.\s*/, '').trim())
        .slice(0, 3);
    }
  }

  // Extract blockers
  let blockers = [];
  const blockerMatch = content.match(/## Blockers\s+([\s\S]*?)(?=\n##|$)/);
  if (blockerMatch) {
    const blockerSection = blockerMatch[1].trim();
    if (!blockerSection.includes('None currently') && !blockerSection.match(/\|\s*—\s*\|\s*—\s*\|/)) {
      const blockerRows = blockerSection.split('\n').filter(l => l.includes('|') && !l.includes('---') && !l.includes('Blocker'));
      blockers = blockerRows.filter(r => !r.includes('—')).map(row => {
        const cols = row.split('|').filter(c => c.trim());
        return cols.length >= 2 ? cols[0].trim() : null;
      }).filter(Boolean);
    }
  }

  // Build structured Jira update
  if (phase) {
    parts.push(`*Phase:* ${phase}`);
  }

  if (summaryPoints.length > 0) {
    parts.push('*Progress:*');
    summaryPoints.forEach(point => {
      parts.push(`• ${point}`);
    });
  }

  if (nextSteps.length > 0) {
    parts.push('*Next Steps:*');
    nextSteps.forEach(step => {
      parts.push(`• ${step}`);
    });
  }

  if (blockers.length > 0) {
    parts.push('*Blockers:*');
    blockers.forEach(blocker => {
      parts.push(`• ${blocker}`);
    });
  }

  return parts.join('\n');
}

// Helper to generate Slack update text with product context (assumes reader has NO context)
async function generateSlackUpdateText(betName, domain, statusContent, problemContent) {
  // Format bet name for display (convert kebab-case to title)
  const formatBetName = (name) => {
    return name.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  };

  const betDisplayName = formatBetName(betName);
  const parts = [];

  // Extract problem context from problem_frame.md
  let problemContext = '';
  if (problemContent) {
    // Try to get problem statement
    const problemMatch = problemContent.match(/## Problem Statement\s+([\s\S]*?)(?=\n##|$)/);
    if (problemMatch) {
      // Get first 1-2 sentences of the problem statement
      const problemText = problemMatch[1].trim()
        .split('\n')
        .filter(l => l.trim() && !l.startsWith('-') && !l.startsWith('*'))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();

      // Take first sentence or first 150 chars
      const firstSentence = problemText.match(/^[^.!?]+[.!?]/);
      problemContext = firstSentence ? firstSentence[0] : problemText.substring(0, 150) + '...';
    }
  }

  // Extract current status section
  const statusMatch = statusContent.match(/## Current Status\s+([\s\S]*?)(?=\n##|$)/);
  let phase = null;
  let summaryPoints = [];

  if (statusMatch) {
    const statusSection = statusMatch[1].trim();
    // Extract phase
    const phaseMatch = statusSection.match(/\*\*Phase:\*\*\s*(.+)/);
    if (phaseMatch) {
      phase = phaseMatch[1].trim();
    }
    // Extract summary bullet points
    const summaryMatch = statusSection.match(/\*\*Summary:\*\*\s*([\s\S]*?)(?=\n\n|$)/);
    if (summaryMatch) {
      summaryPoints = summaryMatch[1].split('\n')
        .filter(l => l.trim().startsWith('-'))
        .map(l => l.replace(/^-\s*/, '').trim());
    }
  }

  // Extract next steps/milestones
  let nextSteps = [];
  const nextMatch = statusContent.match(/## Next (?:Steps|Milestones)\s+([\s\S]*?)(?=\n##|$)/);
  if (nextMatch) {
    const nextSection = nextMatch[1].trim();
    const immediateMatch = nextSection.match(/### (?:Immediate|Near-Term)[^\n]*\s+([\s\S]*?)(?=\n###|$)/);
    if (immediateMatch) {
      nextSteps = immediateMatch[1].split('\n')
        .filter(l => l.trim().match(/^\d+\./))
        .map(item => item.replace(/^\d+\.\s*\*\*([^*]+)\*\*.*/, '$1').replace(/^\d+\.\s*/, '').trim())
        .slice(0, 2);
    }
  }

  // Extract blockers
  let blockers = [];
  const blockerMatch = statusContent.match(/## Blockers\s+([\s\S]*?)(?=\n##|$)/);
  if (blockerMatch) {
    const blockerSection = blockerMatch[1].trim();
    if (!blockerSection.includes('None currently') && !blockerSection.match(/\|\s*—\s*\|\s*—\s*\|/)) {
      const blockerRows = blockerSection.split('\n').filter(l => l.includes('|') && !l.includes('---') && !l.includes('Blocker'));
      blockers = blockerRows.filter(r => !r.includes('—')).map(row => {
        const cols = row.split('|').filter(c => c.trim());
        return cols.length >= 2 ? cols[0].trim() : null;
      }).filter(Boolean);
    }
  }

  // Build Slack update with context
  // Opening line with context about WHAT this is
  if (problemContext) {
    parts.push(`*${betDisplayName}* (${domain}): ${problemContext}`);
  } else {
    parts.push(`*${betDisplayName}* (${domain}):`);
  }

  // Current status
  if (phase) {
    parts.push(`We're in the ${phase.toLowerCase()} phase.`);
  }

  // Summary as natural prose
  if (summaryPoints.length > 0) {
    const summaryText = summaryPoints.slice(0, 2).join(' ');
    parts.push(summaryText);
  }

  // Next steps briefly
  if (nextSteps.length > 0) {
    parts.push(`Next: ${nextSteps.join(', then ')}.`);
  }

  // Blockers if any
  if (blockers.length > 0) {
    parts.push(`Blocked on: ${blockers.join('; ')}.`);
  }

  return parts.join(' ');
}

// Jira token management endpoints
app.get('/api/jira/status', async (req, res) => {
  const username = req.user;
  if (!username) {
    return res.status(400).json({ error: 'Username required' });
  }

  const jiraData = await loadJiraToken(username);
  res.json({
    authenticated: !!jiraData,
    email: jiraData ? (jiraData.email || `${username}@spotify.com`) : null
  });
});

app.post('/api/jira/token', express.json(), async (req, res) => {
  const { user, email, token } = req.body;
  if (!user || !token) {
    return res.status(400).json({ error: 'User and token required' });
  }

  // Validate the token by making a test API call
  const jiraEmail = email ? email.trim() : `${user}@spotify.com`;
  const auth = Buffer.from(`${jiraEmail}:${token}`).toString('base64');

  try {
    const testResponse = await fetch(`${getConfig('jiraBaseUrl')}/rest/api/3/myself`, {
      headers: {
        'Authorization': `Basic ${auth}`,
        'Accept': 'application/json'
      }
    });

    if (!testResponse.ok) {
      if (testResponse.status === 401) {
        return res.status(400).json({
          error: 'Invalid API token',
          hint: 'The token was rejected by Jira. Make sure you created an API token (not your password) at https://id.atlassian.com/manage-profile/security/api-tokens'
        });
      } else if (testResponse.status === 403) {
        return res.status(400).json({
          error: 'Access denied',
          hint: 'Your account may not have access to this Jira instance. Contact your Jira administrator.'
        });
      } else {
        return res.status(400).json({
          error: `Jira returned status ${testResponse.status}`,
          hint: 'Could not verify the token. Please try again.'
        });
      }
    }

    const userData = await testResponse.json();

    // Token is valid, save it
    if (await saveJiraToken(user, token, jiraEmail)) {
      res.json({
        success: true,
        verified: true,
        accountId: userData.accountId,
        displayName: userData.displayName,
        emailAddress: userData.emailAddress
      });
    } else {
      res.status(500).json({ error: 'Failed to save token' });
    }
  } catch (e) {
    console.error('Jira token validation error:', e);
    res.status(500).json({
      error: 'Failed to validate token',
      hint: `Could not connect to Jira: ${e.message}`
    });
  }
});

app.post('/api/jira/logout', requireAuth, async (req, res) => {
  const username = req.user;
  if (!username) {
    return res.status(400).json({ error: 'Username required' });
  }

  await deleteJiraToken(username);
  res.json({ success: true });
});

// Get all bets with Jira tickets for reporting
app.get('/api/report/preview', async (req, res) => {
  try {
    const reports = [];
    const domainsPath = path.join(WORKSPACE_ROOT, 'domains');
    const domains = await fs.readdir(domainsPath);

    for (const domain of domains) {
      const domainPath = path.join(domainsPath, domain);
      try {
        const items = await fs.readdir(domainPath);
        for (const itemDir of items) {
          const itemPath = path.join(domainPath, itemDir);
          const stat = await fs.stat(itemPath);

          // Skip if not a directory or is a special folder
          if (!stat.isDirectory() || itemDir.startsWith('.') || itemDir.startsWith('_')) {
            continue;
          }

          const statusPath = path.join(itemPath, 'status.md');
          try {
            const content = await fs.readFile(statusPath, 'utf-8');
            const jiraTicket = extractJiraTicket(content);
            const validJiraTicket = jiraTicket && jiraTicket !== 'FTI-XXX' ? jiraTicket : null;

            // Include all active bets, even those without Jira tickets
            const updateText = generateJiraUpdateText(itemDir, content);
            const grooveInitiative = extractGrooveInitiative(content);
            const grooveDoD = extractGrooveDoD(content);
            const grooveEpic = extractGrooveEpic(content);
            reports.push({
              id: `${domain}-${itemDir}`,
              bet: itemDir,
              domain,
              jiraTicket: validJiraTicket,
              grooveInitiative,
              grooveDoD,
              grooveEpic,
              updateText,
              statusPath: `/domains/${domain}/${itemDir}/status.md`
            });
          } catch (e) {
            // No status.md file, not a bet
          }
        }
      } catch (e) {
        // Domain doesn't exist or can't be read
      }
    }

    // Enrich reports with Jira tickets from Groove Epics
    const epicsToFetch = reports.filter(r => r.grooveEpic && !r.jiraTicket);
    if (epicsToFetch.length > 0) {
      try {
        // Fetch all epics in parallel
        const epicPromises = epicsToFetch.map(async (report) => {
          try {
            const data = await queryGroove(`
              query GetEpic($id: String!) {
                epic(id: $id) {
                  id
                  jiraIssueKey
                }
              }
            `, { id: report.grooveEpic });
            return { id: report.id, jiraIssueKey: data.data?.epic?.jiraIssueKey };
          } catch (e) {
            console.error(`Failed to fetch Epic ${report.grooveEpic}:`, e.message);
            return { id: report.id, jiraIssueKey: null };
          }
        });

        const epicResults = await Promise.all(epicPromises);

        // Update reports with fetched Jira tickets
        for (const result of epicResults) {
          if (result.jiraIssueKey) {
            const report = reports.find(r => r.id === result.id);
            if (report) {
              report.jiraTicket = result.jiraIssueKey;
            }
          }
        }
      } catch (e) {
        console.error('Failed to enrich reports with Groove data:', e.message);
      }
    }

    res.json({ reports });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Send updates to Jira
app.post('/api/report/send', async (req, res) => {
  const { tickets, dryRun, user } = req.body; // tickets: [{ jiraTicket, updateText }]

  if (!user) {
    return res.status(400).json({ error: 'User required' });
  }

  const jiraData = await loadJiraToken(user);
  if (!jiraData) {
    return res.status(401).json({
      error: 'Jira not configured. Please add your API token.'
    });
  }

  const jiraEmail = jiraData.email || `${user}@spotify.com`;
  const results = [];

  for (const ticket of tickets) {
    if (dryRun) {
      results.push({
        jiraTicket: ticket.jiraTicket,
        success: true,
        dryRun: true,
        message: 'Would post update (dry run)'
      });
      continue;
    }

    try {
      const auth = Buffer.from(`${jiraEmail}:${jiraData.token}`).toString('base64');
      const response = await fetch(`${getConfig('jiraBaseUrl')}/rest/api/2/issue/${ticket.jiraTicket}/comment`, {
        method: 'POST',
        headers: {
          'Authorization': `Basic ${auth}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ body: ticket.updateText })
      });

      if (response.ok) {
        // Record the sent message
        try {
          const data = await loadSentMessages();
          data.messages.push({
            id: Date.now().toString(36) + Math.random().toString(36).substr(2, 5),
            type: 'jira-comment',
            destination: ticket.jiraTicket,
            contentHash: hashContent(ticket.updateText),
            contentPreview: ticket.updateText.substring(0, 200),
            betName: ticket.bet || null,
            domain: ticket.domain || null,
            user: user,
            timestamp: Date.now()
          });
          if (data.messages.length > 500) {
            data.messages = data.messages.slice(-500);
          }
          await saveSentMessages(data);
        } catch (e) {
          console.error('Error recording Jira message:', e);
        }

        results.push({
          jiraTicket: ticket.jiraTicket,
          success: true,
          message: 'Update posted successfully'
        });
      } else {
        const errorText = await response.text();
        results.push({
          jiraTicket: ticket.jiraTicket,
          success: false,
          message: `Failed: ${response.status} - ${errorText}`
        });
      }
    } catch (e) {
      results.push({
        jiraTicket: ticket.jiraTicket,
        success: false,
        message: `Error: ${e.message}`
      });
    }
  }

  res.json({ results });
});

// Refine update with AI
app.post('/api/report/refine', async (req, res) => {
  const { updateText, betName, domain, user } = req.body;

  if (!updateText) {
    return res.status(400).json({ error: 'Update text required' });
  }

  await loadOpenAiSecret();

  if (!openaiApiKey) {
    return res.status(500).json({ error: 'AI service not configured' });
  }

  try {
    const systemPrompt = `You are a senior product manager helping refine a status update for a Jira ticket. Your goal is to make the update clear, concise, and actionable.

Guidelines:
- Keep the same factual content but improve clarity
- Use bullet points for multiple items
- Highlight key decisions, blockers, or next steps
- Keep it professional but not overly formal
- Preserve any specific details like dates, ticket numbers, or metric values
- Keep it concise - aim for 3-6 bullet points max
- Start with a brief one-line summary of status (e.g., "On track", "Blocked", "In progress")`;

    const userPrompt = `Please refine this status update for the bet "${betName}" in the ${domain} domain:

---
${updateText}
---

Return only the refined update text, no explanations.`;

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${openaiApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'gpt-4o',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        temperature: 0.7,
        max_tokens: 1000
      })
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('OpenAI API error:', errorText);
      return res.status(500).json({ error: 'Failed to refine update' });
    }

    const data = await response.json();
    const refinedText = data.choices?.[0]?.message?.content?.trim();

    if (!refinedText) {
      return res.status(500).json({ error: 'No refined text returned' });
    }

    res.json({ refinedText });
  } catch (e) {
    console.error('Error refining update:', e);
    res.status(500).json({ error: 'Failed to refine update: ' + e.message });
  }
});

// Update Jira epic description from bet documents
app.post('/api/jira/update-description', express.json(), async (req, res) => {
  const { betPath, jiraTicket, user } = req.body;

  if (!betPath || !jiraTicket || !user) {
    return res.status(400).json({ error: 'betPath, jiraTicket, and user are required' });
  }

  // Load Jira token
  const jiraData = await loadJiraToken(user);
  if (!jiraData) {
    return res.status(401).json({ error: 'Jira not configured. Please add your API token.' });
  }

  // Load OpenAI API key
  await loadOpenAiSecret();
  if (!openaiApiKey) {
    return res.status(500).json({ error: 'AI service not configured' });
  }

  try {
    // Read all bet documents
    const safeReadFile = async (filePath) => {
      try {
        return await getFileContent(filePath);
      } catch (e) {
        return '';
      }
    };

    const statusContent = await safeReadFile(`${betPath}/status.md`);
    const hypothesisContent = await safeReadFile(`${betPath}/hypothesis.md`);
    const problemContent = await safeReadFile(`${betPath}/problem_frame.md`);
    const prdContent = await safeReadFile(`${betPath}/prd.md`);

    // Extract bet name from path
    const betName = betPath.split('/').pop();

    // Generate description using AI
    const prompt = `You are a senior product manager writing a Jira epic description. Generate a concise description (~150-200 words) that summarizes the bet for stakeholders and team members.

Bet Name: ${betName}

Status file:
${statusContent || 'Not available'}

Hypothesis:
${hypothesisContent || 'Not available'}

Problem Frame:
${problemContent || 'Not available'}

PRD:
${prdContent || 'Not available'}

Guidelines:
- Start with a clear problem statement (1-2 sentences)
- Include the hypothesis or approach (1-2 sentences)
- Mention success criteria or expected outcomes
- Keep it scannable and concise
- Use plain text only - no markdown, no bullet points, no headers
- Write in complete sentences, flowing prose
- Assume the reader has context about the domain but not this specific bet

Write only the description text, nothing else.`;

    const aiResponse = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${openaiApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'gpt-4o',
        max_tokens: 500,
        temperature: 0.7,
        messages: [{ role: 'user', content: prompt }]
      })
    });

    if (!aiResponse.ok) {
      const errorText = await aiResponse.text();
      throw new Error(`AI Gateway error: ${aiResponse.status} - ${errorText}`);
    }

    const aiData = await aiResponse.json();
    const generatedDescription = aiData.choices[0].message.content.trim();

    // Convert plain text to Jira ADF format
    const adfDescription = {
      type: 'doc',
      version: 1,
      content: generatedDescription.split('\n\n').map(paragraph => ({
        type: 'paragraph',
        content: [{ type: 'text', text: paragraph }]
      }))
    };

    // Update Jira epic description
    const jiraEmail = jiraData.email || `${user}@spotify.com`;
    const auth = Buffer.from(`${jiraEmail}:${jiraData.token}`).toString('base64');

    const jiraResponse = await fetch(`${getConfig('jiraBaseUrl')}/rest/api/3/issue/${jiraTicket}`, {
      method: 'PUT',
      headers: {
        'Authorization': `Basic ${auth}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        fields: {
          description: adfDescription
        }
      })
    });

    if (!jiraResponse.ok) {
      const errorText = await jiraResponse.text();
      throw new Error(`Jira API error: ${jiraResponse.status} - ${errorText}`);
    }

    res.json({
      success: true,
      description: generatedDescription,
      message: 'Epic description updated'
    });
  } catch (e) {
    console.error('Error updating Jira description:', e);
    res.status(500).json({ error: e.message });
  }
});

// Groove API endpoints
app.get('/api/groove/details', async (req, res) => {
  const { initiativeId, dodId } = req.query;

  if (!initiativeId && !dodId) {
    return res.status(400).json({ error: 'Either initiativeId or dodId required' });
  }

  try {
    const results = {};

    if (initiativeId) {
      const data = await queryGroove(`
        query GetInitiative($id: ID!) {
          initiative(id: $id) { id title status }
        }
      `, { id: initiativeId });
      results.initiative = data.data?.initiative;
    }

    if (dodId) {
      const data = await queryGroove(`
        query GetDoD($id: ID!) {
          definitionOfDone(id: $id) { id title status }
        }
      `, { id: dodId });
      results.dod = data.data?.definitionOfDone;
    }

    res.json(results);
  } catch (e) {
    console.error('Groove details error:', e);
    res.status(500).json({ error: e.message });
  }
});

// Search for existing initiatives (like groove-web)
app.get('/api/groove/search', async (req, res) => {
  const { query } = req.query;

  if (!query || query.length < 2) {
    return res.json({ initiatives: [] });
  }

  try {
    // Use the same search query as groove-web
    const searchData = await queryGroove(`
      query Search($searchText: String!, $limit: Int) {
        search(searchText: $searchText, limit: $limit) {
          results {
            id
            title
            type
          }
        }
      }
    `, { searchText: query, limit: 20 });

    // Filter for initiatives only and map to expected format
    const initiatives = (searchData.data?.search?.results || [])
      .filter(r => r.type === 'initiative')
      .slice(0, 10)
      .map(r => ({
        id: r.id,
        title: r.title,
        status: null, // Status not available from search
        ownerEmail: null
      }));

    res.json({ initiatives });
  } catch (e) {
    console.error('Groove search error:', e);
    res.status(500).json({ error: e.message });
  }
});

// Debug endpoint to get epic details
app.get('/api/groove/epic/:id', async (req, res) => {
  try {
    const data = await queryGroove(`
      query GetEpic($id: String!) {
        epic(id: $id) {
          id
          title
          description
          status
          owner { email }
          org { id name }
          definitionOfDone { id title }
          jiraIssueKey
          startDate
          dueDate
        }
      }
    `, { id: req.params.id });
    res.json(data.data?.epic || { error: 'Not found' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/groove/link', express.json(), async (req, res) => {
  const { betName, jiraTicket, domain, statusPath, user, existingInitiativeId } = req.body;

  if (!betName || !statusPath) {
    return res.status(400).json({ error: 'betName and statusPath required' });
  }

  if (!user) {
    return res.status(400).json({ error: 'user is required' });
  }
  const ownerEmail = `${user}@spotify.com`;

  try {
    let initiativeId;

    if (existingInitiativeId) {
      // Use existing initiative
      console.log('Linking to existing Initiative:', existingInitiativeId);
      initiativeId = existingInitiativeId;
    } else {
      // Create new Initiative for the bet
      console.log('Creating new Groove Initiative for bet:', betName);

      const initData = await queryGroove(`
        mutation CreateInitiative($initiative: InitiativeCreate!) {
          createInitiative(initiative: $initiative) {
            id
            title
          }
        }
      `, {
        initiative: {
          title: betName,
          description: jiraTicket
            ? `Jira: ${jiraTicket}\n\nBet for ${domain || 'FinE'}`
            : `Bet: ${betName}`,
          orgId: getConfig('grooveOrgId'),
          priority: 'P2',
          ownerEmail: ownerEmail,
          status: 'IN_PLANNING'
        }
      });

      initiativeId = initData.data?.createInitiative?.id;

      if (!initiativeId) {
        throw new Error('Failed to create Initiative: ' + JSON.stringify(initData));
      }

      console.log('Created Initiative:', initiativeId);
    }

    // Create DoD under the Initiative
    // Use "Product Discovery" for new initiatives, "MVP" for linking to existing ones
    const dodTitle = existingInitiativeId
      ? `${betName}: MVP`
      : `${betName}: Product Discovery`;
    const dodDescription = existingInitiativeId
      ? `Definition of Done for ${betName}`
      : `Product discovery phase for ${betName}`;

    const dodData = await queryGroove(`
      mutation CreateDoD($dod: DefinitionOfDoneCreate!) {
        createDefinitionOfDone(definitionOfDone: $dod) {
          id
          title
        }
      }
    `, {
      dod: {
        title: dodTitle,
        description: dodDescription,
        ownerEmail: ownerEmail,
        orgId: getConfig('grooveOrgId'),
        initiativeId: initiativeId
      }
    });

    const dodId = dodData.data?.createDefinitionOfDone?.id;

    if (!dodId) {
      throw new Error('Failed to create DoD: ' + JSON.stringify(dodData));
    }

    console.log('Created DoD:', dodId);

    // Create Epic under the DoD (this will sync to Jira automatically)
    const epicData = await queryGroove(`
      mutation CreateEpic($epic: EpicCreate!) {
        createEpic(epic: $epic) {
          id
          title
          jiraIssueKey
        }
      }
    `, {
      epic: {
        title: betName,
        description: `Epic for ${betName}`,
        definitionOfDoneId: dodId,
        ownerEmail: ownerEmail,
        orgId: getConfig('grooveOrgId'),
        status: 'BACKLOG'
      }
    });

    const epicId = epicData.data?.createEpic?.id;
    const jiraIssueKey = epicData.data?.createEpic?.jiraIssueKey;

    if (!epicId) {
      throw new Error('Failed to create Epic: ' + JSON.stringify(epicData));
    }

    console.log('Created Epic:', epicId, 'Jira:', jiraIssueKey || '(syncing...)');

    // Update status.md with Groove IDs and Jira Epic
    const fullStatusPath = path.join(WORKSPACE_ROOT, statusPath);
    let content = await fs.readFile(fullStatusPath, 'utf-8');

    // Build the Groove links block
    let grooveBlock = `**Groove Initiative:** ${initiativeId}\n**Groove DoD:** ${dodId}\n**Groove Epic:** ${epicId}`;
    if (jiraIssueKey) {
      grooveBlock += `\n**Jira Epic:** ${jiraIssueKey}`;
    }

    // Add Groove IDs - either after existing Jira Ticket line or at the top
    if (!content.includes('**Groove Initiative:**')) {
      if (content.includes('**Jira Ticket:**') || content.includes('**Jira Epic:**')) {
        content = content.replace(
          /(\*\*Jira (?:Ticket|Epic):\*\*[^\n]*)/,
          `${grooveBlock}\n$1`
        );
      } else {
        // No existing Jira line, add at the start (after first heading if present)
        if (content.startsWith('#')) {
          content = content.replace(/^(#[^\n]*\n)/, `$1\n${grooveBlock}\n`);
        } else {
          content = grooveBlock + '\n\n' + content;
        }
        // Also add Jira Epic if we got one
        if (jiraIssueKey && !content.includes('**Jira Epic:**')) {
          content = content.replace(
            /(\*\*Groove Epic:\*\*[^\n]*)/,
            `$1\n**Jira Epic:** ${jiraIssueKey}`
          );
        }
      }
      await fs.writeFile(fullStatusPath, content, 'utf-8');
    }

    res.json({ success: true, initiativeId, dodId, epicId, jiraIssueKey });
  } catch (e) {
    console.error('Groove link error:', e);
    res.status(500).json({ error: e.message });
  }
});

// Slack OAuth routes
app.get('/api/auth/slack', async (req, res) => {
  // Force retry loading secrets if not available
  if (!slackClientId || !slackClientSecret) {
    console.log('Slack OAuth: Secrets not loaded, attempting force retry...');
    await loadSlackSecrets(true);
  }

  if (!slackClientId || !slackClientSecret) {
    return res.status(500).json({
      error: 'Slack OAuth not configured',
      details: 'Could not load Slack client credentials from Secret Manager or local files',
      hint: 'Add SLACK_CLIENT_ID and SLACK_CLIENT_SECRET to Secret Manager, set environment variables, or create .slack-client-id and .slack-client-secret files'
    });
  }

  const username = req.query.user;
  if (!username) {
    return res.status(400).json({ error: 'Username required' });
  }

  const scopes = ['chat:write', 'channels:read', 'groups:read', 'users:read'];
  const authUrl = `https://slack.com/oauth/v2/authorize?client_id=${slackClientId}&user_scope=${scopes.join(',')}&redirect_uri=${encodeURIComponent(SLACK_REDIRECT_URI)}&state=${encodeURIComponent(username)}`;

  res.redirect(authUrl);
});

app.get('/api/auth/slack/callback', async (req, res) => {
  const { code, error, state: username } = req.query;

  if (error) {
    return res.redirect(`${FRONTEND_URL}/slack?auth_error=${encodeURIComponent(error)}`);
  }

  if (!code) {
    return res.redirect(`${FRONTEND_URL}/slack?auth_error=no_code`);
  }

  if (!username) {
    return res.redirect(`${FRONTEND_URL}/slack?auth_error=no_username`);
  }

  try {
    // Exchange code for access token
    const response = await fetch('https://slack.com/api/oauth.v2.access', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({
        client_id: slackClientId,
        client_secret: slackClientSecret,
        code,
        redirect_uri: SLACK_REDIRECT_URI
      })
    });

    const data = await response.json();

    if (!data.ok) {
      throw new Error(data.error || 'Failed to get access token');
    }

    // Save user token (authed_user contains the user token)
    const tokens = {
      access_token: data.authed_user.access_token,
      user_id: data.authed_user.id,
      team_id: data.team.id,
      team_name: data.team.name
    };

    await saveSlackTokens(username, tokens);

    res.redirect(`${FRONTEND_URL}/slack`);
  } catch (e) {
    console.error('Slack OAuth callback error:', e);
    res.redirect(`${FRONTEND_URL}/slack?auth_error=${encodeURIComponent(e.message)}`);
  }
});

app.get('/api/auth/slack/status', async (req, res) => {
  try {
    const username = req.user;

    // Force retry loading secrets if any are missing
    if (!slackUserToken || !slackClientId || !slackClientSecret) {
      await loadSlackSecrets(true);
    }

    const currentMode = slackAuthMode.get(username) || (slackUserToken ? 'token' : 'oauth');

    // Check what modes are available
    const tokenAvailable = !!slackUserToken;
    const oauthAvailable = !!(slackClientId && slackClientSecret);

    // Check if authenticated based on current mode
    let authenticated = false;
    let teamName = null;

    if (currentMode === 'disconnected') {
      // User explicitly disconnected
      authenticated = false;
    } else if (currentMode === 'token' && slackUserToken) {
      authenticated = true;
      teamName = 'Shared token';
    } else if (username) {
      const tokens = await loadSlackTokens(username);
      authenticated = !!tokens?.access_token;
      teamName = tokens?.team_name || null;
    }

    res.json({
      authenticated,
      teamName,
      mode: currentMode === 'disconnected' ? (slackUserToken ? 'token' : 'oauth') : currentMode,
      tokenAvailable,
      oauthAvailable
    });
  } catch (error) {
    console.error('Slack status check error:', error);
    res.json({
      authenticated: false,
      teamName: null,
      mode: 'oauth',
      tokenAvailable: false,
      oauthAvailable: false,
      error: error.message
    });
  }
});

// Switch Slack auth mode
app.post('/api/auth/slack/mode', async (req, res) => {
  const username = req.query.user || req.headers['x-pm-user'] || req.body.user;
  const { mode } = req.body;

  if (!username) {
    return res.status(400).json({ error: 'Username required' });
  }

  if (mode !== 'token' && mode !== 'oauth') {
    return res.status(400).json({ error: 'Mode must be "token" or "oauth"' });
  }

  // Force retry loading secrets if the requested mode isn't available
  if ((mode === 'token' && !slackUserToken) || (mode === 'oauth' && (!slackClientId || !slackClientSecret))) {
    await loadSlackSecrets(true);
  }

  // Validate mode is available
  if (mode === 'token' && !slackUserToken) {
    return res.status(400).json({ error: 'Token mode not available - no user token configured' });
  }

  if (mode === 'oauth' && (!slackClientId || !slackClientSecret)) {
    return res.status(400).json({ error: 'OAuth mode not available - client credentials not configured' });
  }

  cappedSet(slackAuthMode, username, mode);
  res.json({ success: true, mode });
});

app.post('/api/auth/slack/logout', requireAuth, async (req, res) => {
  const username = req.user || sanitizeUsername(req.body.user);
  if (!username) {
    return res.status(400).json({ error: 'Username required' });
  }
  await clearSlackTokens(username);
  cappedSet(slackAuthMode, username, 'disconnected');
  res.json({ success: true });
});

// Slack API routes
app.get('/api/slack/channels', async (req, res) => {
  const username = req.user;
  if (!username) {
    return res.status(400).json({ error: 'Username required' });
  }

  const client = await getSlackClient(username);
  if (!client) {
    return res.status(401).json({ error: 'Not authenticated with Slack' });
  }

  try {
    // Get public channels
    const publicChannels = await client.conversations.list({
      types: 'public_channel',
      exclude_archived: true,
      limit: 200
    });

    // Get private channels (groups)
    let privateChannels = { channels: [] };
    try {
      privateChannels = await client.conversations.list({
        types: 'private_channel',
        exclude_archived: true,
        limit: 200
      });
    } catch (e) {
      // User may not have groups:read scope
      console.log('Could not fetch private channels:', e.message);
    }

    const channels = [
      ...(publicChannels.channels || []).map(c => ({
        id: c.id,
        name: c.name,
        isPrivate: false,
        memberCount: c.num_members
      })),
      ...(privateChannels.channels || []).map(c => ({
        id: c.id,
        name: c.name,
        isPrivate: true,
        memberCount: c.num_members
      }))
    ].sort((a, b) => a.name.localeCompare(b.name));

    res.json({ channels });
  } catch (e) {
    console.error('Slack channels error:', e);
    if (e.data?.error === 'token_revoked' || e.data?.error === 'invalid_auth') {
      await clearSlackTokens(username);
      return res.status(401).json({ error: 'Token expired' });
    }
    if (e.data?.error === 'missing_scope') {
      return res.json({ channels: [], error: 'missing_scope', needed: e.data.needed });
    }
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/slack/send', requireAuth, rateLimiters.externalApi, async (req, res) => {
  const username = req.user;
  if (!username) {
    return res.status(400).json({ error: 'Username required' });
  }

  const { channel, text, blocks } = req.body;
  if (!channel || !text) {
    return res.status(400).json({ error: 'Channel and text are required' });
  }

  const client = await getSlackClient(username);
  if (!client) {
    return res.status(401).json({ error: 'Not authenticated with Slack' });
  }

  try {
    const result = await client.chat.postMessage({
      channel,
      text,
      blocks,
      unfurl_links: false,
      unfurl_media: false
    });

    res.json({
      success: true,
      ts: result.ts,
      channel: result.channel
    });
  } catch (e) {
    console.error('Slack send error:', e);
    if (e.data?.error === 'token_revoked' || e.data?.error === 'invalid_auth') {
      await clearSlackTokens(username);
      return res.status(401).json({ error: 'Token expired' });
    }
    res.status(500).json({ error: e.message });
  }
});

// AI draft generation for thought leadership
app.post('/api/slack/draft', async (req, res) => {
  if (!openaiApiKey) {
    return res.status(500).json({
      error: 'OpenAI API not configured. Add openai-api-key to Secret Manager.'
    });
  }

  const { topic, promptType, context } = req.body;
  if (!topic) {
    return res.status(400).json({ error: 'Topic is required' });
  }

  const promptTemplates = {
    insight: `You are a senior product manager at a tech company. Write a short, insightful Slack message (2-3 sentences) sharing a key insight about: ${topic}

The tone should be professional but conversational, like sharing with colleagues. Don't use bullet points - write in flowing prose. Be specific and actionable.

${context ? `Context from recent work:\n${context}\n\nUse this context to ground your insight.` : ''}

Write only the message text, no preamble or explanation.`,

    reflection: `You are a senior product manager at a tech company. Write a thoughtful Slack message (2-4 sentences) reflecting on: ${topic}

Share what you've learned or how your thinking has evolved. Be authentic and specific. The tone should be reflective but not overly formal.

${context ? `Context from recent work:\n${context}\n\nUse this context to inform your reflection.` : ''}

Write only the message text, no preamble or explanation.`,

    update: `You are a senior product manager at a tech company. Write a brief Slack update (2-3 sentences) about: ${topic}

Be concise and informative. Focus on what matters - progress, learnings, or next steps. Avoid corporate jargon.

${context ? `Context from recent work:\n${context}\n\nUse this context to inform your update.` : ''}

Write only the message text, no preamble or explanation.`,

    question: `You are a senior product manager at a tech company. Write a thought-provoking Slack message (1-2 sentences) posing a question about: ${topic}

The question should spark discussion and show genuine curiosity. Don't make it rhetorical - make it something you'd actually want colleagues to weigh in on.

${context ? `Context from recent work:\n${context}\n\nUse this context to frame your question.` : ''}

Write only the message text, no preamble or explanation.`
  };

  const prompt = promptTemplates[promptType] || promptTemplates.insight;

  try {
    const response = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${openaiApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'gpt-4-turbo',
        max_tokens: 300,
        messages: [{ role: 'user', content: prompt }]
      })
    });

    if (!response.ok) {
      logger.error('AI Gateway request failed', { status: response.status, endpoint: '/api/slack/draft' });
      throw new Error('AI generation failed');
    }

    const data = await response.json();
    const draft = data.choices[0].message.content;
    res.json({ draft });
  } catch (e) {
    logger.error('AI Gateway error', { error: e.message, endpoint: '/api/slack/draft' });
    res.status(500).json({ error: sanitizeError(e) });
  }
});

// AI message refinement
app.post('/api/slack/refine', async (req, res) => {
  if (!openaiApiKey) {
    return res.status(500).json({
      error: 'OpenAI API not configured. Add openai-api-key to Secret Manager.'
    });
  }

  const { message, prompt: userPrompt } = req.body;
  if (!message) {
    return res.status(400).json({ error: 'Message is required' });
  }

  // If user provided a specific refinement prompt, use that
  // Otherwise use the default improvement prompt
  let prompt;
  if (userPrompt && userPrompt.trim()) {
    prompt = `You are helping refine a Slack message. Apply the user's instructions to improve the message.

Current message:
${message}

User's refinement instructions: ${userPrompt}

Guidelines:
- Apply the user's instructions precisely
- Keep the message concise unless asked for more detail
- Maintain a professional but conversational tone
- Preserve important information unless asked to remove it
- Assume the reader may not know context - include it if it was there before

Write only the refined message, nothing else.`;
  } else {
    prompt = `You are a senior product manager at a tech company. Improve this Slack message to be more clear, professional, and impactful while keeping the same meaning and intent.

Original message:
${message}

Guidelines:
- Assume the reader knows nothing about your products, projects, or acronyms - add brief context where needed
- Spell out acronyms on first use or add a brief explanation
- Keep it concise but complete - context shouldn't make it verbose
- Use professional but conversational tone
- Remove filler words and redundancy
- Make key points stand out
- Keep the same voice and intent as the original
- Don't add emoji unless the original had them
- If mentioning a project or product name, add a one-line description of what it is

Write only the improved message, nothing else.`;
  }

  try {
    const response = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${openaiApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'gpt-4-turbo',
        max_tokens: 500,
        messages: [{ role: 'user', content: prompt }]
      })
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`AI Gateway error: ${response.status} - ${errorText}`);
    }

    const data = await response.json();
    const refined = data.choices[0].message.content;
    res.json({ refined });
  } catch (e) {
    console.error('AI Gateway error:', e);
    res.status(500).json({ error: e.message });
  }
});

// Regenerate bet update using AI
app.post('/api/slack/regenerate-update', async (req, res) => {
  if (!openaiApiKey) {
    return res.status(500).json({
      error: 'OpenAI API not configured. Add openai-api-key to Secret Manager.'
    });
  }

  const { domain, bet } = req.body;
  if (!domain || !bet) {
    return res.status(400).json({ error: 'Domain and bet are required' });
  }

  try {
    // Read bet files to get context
    const betPath = `domains/${domain}/${bet}`;

    const safeReadFile = async (filePath) => {
      try {
        return await getFileContent(filePath);
      } catch (e) {
        return '';
      }
    };

    const statusContent = await safeReadFile(`${betPath}/status.md`);
    const hypothesisContent = await safeReadFile(`${betPath}/hypothesis.md`);
    const problemContent = await safeReadFile(`${betPath}/problem_frame.md`);

    const prompt = `You are a senior product manager writing a brief Slack status update for a product bet. Generate a concise update (2-4 sentences) that communicates progress, learnings, and next steps.

Bet Name: ${bet}
Domain: ${domain}

Status file content:
${statusContent || 'No status file found'}

Hypothesis:
${hypothesisContent || 'No hypothesis file found'}

Problem Frame:
${problemContent || 'No problem frame found'}

Guidelines:
- Be concise and specific
- Focus on what changed, what was learned, and what's next
- Use professional but conversational tone
- Assume the reader knows nothing about this bet - include brief context
- Don't use bullet points - write in flowing prose
- Highlight any blockers or decisions needed

Write only the update text, nothing else.`;

    const response = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${openaiApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'gpt-4-turbo',
        max_tokens: 400,
        messages: [{ role: 'user', content: prompt }]
      })
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`AI Gateway error: ${response.status} - ${errorText}`);
    }

    const data = await response.json();
    const updateText = data.choices[0].message.content;
    res.json({ updateText });
  } catch (e) {
    console.error('Regenerate update error:', e);
    res.status(500).json({ error: e.message });
  }
});

// Refine bet update with a prompt
app.post('/api/slack/refine-update', async (req, res) => {
  if (!openaiApiKey) {
    return res.status(500).json({
      error: 'OpenAI API not configured. Add openai-api-key to Secret Manager.'
    });
  }

  const { currentUpdate, prompt, betName, domain } = req.body;
  if (!currentUpdate || !prompt) {
    return res.status(400).json({ error: 'Current update and prompt are required' });
  }

  try {
    const aiPrompt = `You are helping refine a Slack status update for a product bet. Apply the user's refinement instructions to improve the update.

Current update:
${currentUpdate}

Bet: ${betName || 'Unknown'}
Domain: ${domain || 'Unknown'}

User's refinement instructions: ${prompt}

Guidelines:
- Apply the user's instructions precisely
- Keep the update concise (2-4 sentences unless asked for more)
- Maintain a professional but conversational tone
- Preserve important information unless asked to remove it
- The reader may not know this product - include context if it was there before

Write only the refined update text, nothing else.`;

    const response = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${openaiApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'gpt-4-turbo',
        max_tokens: 500,
        messages: [{ role: 'user', content: aiPrompt }]
      })
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`AI Gateway error: ${response.status} - ${errorText}`);
    }

    const data = await response.json();
    const updateText = data.choices[0].message.content;
    res.json({ updateText });
  } catch (e) {
    console.error('Refine update error:', e);
    res.status(500).json({ error: e.message });
  }
});

// Get DMs and mentions from Slack
app.get('/api/slack/inbox', async (req, res) => {
  const username = req.user;
  if (!username) {
    return res.status(400).json({ error: 'Username required' });
  }

  const client = await getSlackClient(username);
  if (!client) {
    return res.status(401).json({ error: 'Not authenticated with Slack' });
  }

  try {
    const messages = [];

    // Get the authenticated user's ID
    const authTest = await client.auth.test();
    const userId = authTest.user_id;

    // Get DM conversations (IMs)
    const ims = await client.conversations.list({
      types: 'im',
      exclude_archived: true,
      limit: 50
    });

    // Get recent messages from each DM
    for (const im of (ims.channels || []).slice(0, 10)) {
      try {
        const history = await client.conversations.history({
          channel: im.id,
          limit: 5
        });

        // Get user info for the DM partner
        let userName = 'Unknown User';
        try {
          const userInfo = await client.users.info({ user: im.user });
          userName = userInfo.user.real_name || userInfo.user.name;
        } catch (e) {
          // Ignore user lookup errors
        }

        for (const msg of (history.messages || [])) {
          // Only include messages from others (not from the current user)
          if (msg.user && msg.user !== userId && msg.text) {
            messages.push({
              id: msg.ts,
              type: 'dm',
              channelId: im.id,
              channelName: userName,
              text: msg.text,
              userId: msg.user,
              userName: userName,
              timestamp: parseFloat(msg.ts) * 1000,
              threadTs: msg.thread_ts
            });
          }
        }
      } catch (e) {
        console.log(`Could not fetch history for IM ${im.id}:`, e.message);
      }
    }

    // Get public channels the user is a member of to check for mentions
    const memberChannels = await client.users.conversations({
      types: 'public_channel,private_channel',
      exclude_archived: true,
      limit: 50
    });

    // Search for mentions in recent channel history
    for (const channel of (memberChannels.channels || []).slice(0, 10)) {
      try {
        const history = await client.conversations.history({
          channel: channel.id,
          limit: 20
        });

        for (const msg of (history.messages || [])) {
          // Check if message mentions the current user
          if (msg.text && msg.text.includes(`<@${userId}>`) && msg.user !== userId) {
            let userName = 'Unknown User';
            try {
              const userInfo = await client.users.info({ user: msg.user });
              userName = userInfo.user.real_name || userInfo.user.name;
            } catch (e) {
              // Ignore user lookup errors
            }

            messages.push({
              id: msg.ts,
              type: 'mention',
              channelId: channel.id,
              channelName: channel.name,
              isPrivate: channel.is_private,
              text: msg.text,
              userId: msg.user,
              userName: userName,
              timestamp: parseFloat(msg.ts) * 1000,
              threadTs: msg.thread_ts
            });
          }
        }
      } catch (e) {
        console.log(`Could not fetch history for channel ${channel.id}:`, e.message);
      }
    }

    // Sort by timestamp (newest first)
    messages.sort((a, b) => b.timestamp - a.timestamp);

    // Limit to most recent 50 messages
    res.json({ messages: messages.slice(0, 50), userId });
  } catch (e) {
    console.error('Slack inbox error:', e);
    if (e.data?.error === 'token_revoked' || e.data?.error === 'invalid_auth') {
      await clearSlackTokens(username);
      return res.status(401).json({ error: 'Token expired' });
    }
    if (e.data?.error === 'missing_scope') {
      return res.json({ messages: [], error: 'missing_scope', needed: e.data.needed });
    }
    res.status(500).json({ error: e.message });
  }
});

// Generate AI response for a Slack message
app.post('/api/slack/suggest-reply', async (req, res) => {
  if (!openaiApiKey) {
    return res.status(500).json({
      error: 'OpenAI API not configured. Add openai-api-key to Secret Manager.'
    });
  }

  const { messageText, messageContext, senderName, channelType, replyType = 'default' } = req.body;
  if (!messageText) {
    return res.status(400).json({ error: 'Message text is required' });
  }

  const contextType = channelType === 'dm' ? 'direct message' : 'channel mention';

  // Different prompts based on reply type
  const replyTypeInstructions = {
    'acknowledge': `Write a brief acknowledgment (1 sentence max) that:
- Confirms you received and understood the message
- Is warm but professional
- Mentions you'll follow up if needed`,

    'clarify': `Write a short reply (1-2 sentences) that:
- Politely asks for clarification or more details
- Is specific about what information you need
- Shows you're engaged and want to help`,

    'schedule': `Write a brief reply (1-2 sentences) that:
- Suggests scheduling a quick call or meeting to discuss
- Proposes a general timeframe (e.g., "later today", "tomorrow")
- Is flexible and accommodating`,

    'default': `Write a helpful, professional reply that:
- Is appropriate for Slack (concise, conversational)
- Addresses the question or request directly
- Is friendly but not overly casual
- Is 1-3 sentences unless more detail is needed`
  };

  const instructions = replyTypeInstructions[replyType] || replyTypeInstructions['default'];

  const prompt = `You are a senior product manager at a tech company. Someone sent you the following ${contextType} on Slack.

From: ${senderName || 'a colleague'}
Message: "${messageText}"

${messageContext ? `Additional context:\n${messageContext}\n` : ''}

${instructions}

Write only the reply text, no preamble or explanation.`;

  try {
    const response = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${openaiApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'gpt-4o',
        max_tokens: 300,
        messages: [{ role: 'user', content: prompt }]
      })
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`AI Gateway error: ${response.status} - ${errorText}`);
    }

    const data = await response.json();
    const reply = data.choices[0].message.content;
    res.json({ reply, replyType });
  } catch (e) {
    console.error('AI Gateway error:', e);
    res.status(500).json({ error: e.message });
  }
});

// Reply to a message or thread
app.post('/api/slack/reply', requireAuth, rateLimiters.externalApi, async (req, res) => {
  const username = req.user;
  if (!username) {
    return res.status(400).json({ error: 'Username required' });
  }

  const { channel, text, threadTs } = req.body;
  if (!channel || !text) {
    return res.status(400).json({ error: 'Channel and text are required' });
  }

  const client = await getSlackClient(username);
  if (!client) {
    return res.status(401).json({ error: 'Not authenticated with Slack' });
  }

  try {
    const result = await client.chat.postMessage({
      channel,
      text,
      thread_ts: threadTs, // Reply in thread if provided
      unfurl_links: false,
      unfurl_media: false
    });

    res.json({
      success: true,
      ts: result.ts,
      channel: result.channel
    });
  } catch (e) {
    console.error('Slack reply error:', e);
    if (e.data?.error === 'token_revoked' || e.data?.error === 'invalid_auth') {
      await clearSlackTokens(username);
      return res.status(401).json({ error: 'Token expired' });
    }
    res.status(500).json({ error: e.message });
  }
});

// Track last seen timestamp per user for notifications
const slackLastSeen = new Map();

// Cache for Slack unread responses (reduces API calls)
const slackUnreadCache = new Map();
const SLACK_UNREAD_CACHE_TTL = 30000; // 30 seconds

// Cache for Slack user info (reduces users.info calls)
const slackUserInfoCache = new Map();
const SLACK_USER_CACHE_TTL = 300000; // 5 minutes

async function getCachedUserInfo(client, userId) {
  const cached = slackUserInfoCache.get(userId);
  if (cached && Date.now() - cached.timestamp < SLACK_USER_CACHE_TTL) {
    return cached.name;
  }
  try {
    const userInfo = await client.users.info({ user: userId });
    const name = userInfo.user.real_name || userInfo.user.name;
    cappedSet(slackUserInfoCache, userId, { name, timestamp: Date.now() });
    return name;
  } catch (e) {
    return 'Unknown User';
  }
}

// Get unread count for polling notifications (optimized with caching and parallelization)
app.get('/api/slack/unread', async (req, res) => {
  const username = req.user;
  if (!username) {
    return res.status(400).json({ error: 'Username required' });
  }

  // Check response cache first
  const cached = slackUnreadCache.get(username);
  if (cached && Date.now() - cached.timestamp < SLACK_UNREAD_CACHE_TTL) {
    return res.json(cached.data);
  }

  const client = await getSlackClient(username);
  if (!client) {
    return res.status(401).json({ error: 'Not authenticated with Slack', authenticated: false });
  }

  try {
    const lastSeen = slackLastSeen.get(username) || Date.now() - (60 * 60 * 1000);

    // Get auth info and both conversation lists in parallel
    const [authTest, imsResult, memberChannelsResult] = await Promise.all([
      client.auth.test(),
      client.conversations.list({ types: 'im', exclude_archived: true, limit: 20 })
        .catch(e => {
          // Fast-fail if missing im:read scope
          if (e.data?.error === 'missing_scope') {
            return { channels: [], missingScope: true, needed: e.data.needed };
          }
          throw e;
        }),
      client.users.conversations({ types: 'public_channel,private_channel', exclude_archived: true, limit: 20 })
    ]);

    const userId = authTest.user_id;

    // If DM scope is missing, return early with partial data
    if (imsResult.missingScope) {
      const result = { authenticated: true, unreadCount: 0, messages: [], error: 'missing_scope', needed: imsResult.needed };
      cappedSet(slackUnreadCache, username, { data: result, timestamp: Date.now() });
      return res.json(result);
    }

    const ims = (imsResult.channels || []).slice(0, 10);
    const memberChannels = (memberChannelsResult.channels || []).slice(0, 10);

    // Fetch all channel histories in parallel
    const dmHistoryPromises = ims.map(im =>
      client.conversations.history({ channel: im.id, limit: 5, oldest: String(lastSeen / 1000) })
        .then(history => ({ im, history, type: 'dm' }))
        .catch(() => ({ im, history: { messages: [] }, type: 'dm' }))
    );

    const channelHistoryPromises = memberChannels.map(channel =>
      client.conversations.history({ channel: channel.id, limit: 10, oldest: String(lastSeen / 1000) })
        .then(history => ({ channel, history, type: 'mention' }))
        .catch(() => ({ channel, history: { messages: [] }, type: 'mention' }))
    );

    const allHistories = await Promise.all([...dmHistoryPromises, ...channelHistoryPromises]);

    // Collect all unique user IDs that need name lookup
    const userIdsToLookup = new Set();
    for (const result of allHistories) {
      for (const msg of (result.history.messages || [])) {
        if (msg.user && msg.user !== userId) {
          userIdsToLookup.add(msg.user);
        }
      }
    }

    // Batch lookup all user names in parallel
    const userNamePromises = Array.from(userIdsToLookup).map(async uid => {
      const name = await getCachedUserInfo(client, uid);
      return [uid, name];
    });
    const userNameEntries = await Promise.all(userNamePromises);
    const userNames = new Map(userNameEntries);

    // Build messages array
    const newMessages = [];

    for (const result of allHistories) {
      if (result.type === 'dm') {
        for (const msg of (result.history.messages || [])) {
          if (msg.user && msg.user !== userId && msg.text) {
            const userName = userNames.get(msg.user) || 'Unknown User';
            newMessages.push({
              id: msg.ts,
              type: 'dm',
              channelId: result.im.id,
              channelName: userName,
              text: msg.text.substring(0, 100),
              userName,
              timestamp: parseFloat(msg.ts) * 1000
            });
          }
        }
      } else {
        for (const msg of (result.history.messages || [])) {
          if (msg.text && msg.text.includes(`<@${userId}>`) && msg.user !== userId) {
            const userName = userNames.get(msg.user) || 'Unknown User';
            newMessages.push({
              id: msg.ts,
              type: 'mention',
              channelId: result.channel.id,
              channelName: result.channel.name,
              text: msg.text.substring(0, 100),
              userName,
              timestamp: parseFloat(msg.ts) * 1000
            });
          }
        }
      }
    }

    // Sort by timestamp
    newMessages.sort((a, b) => b.timestamp - a.timestamp);

    const responseData = {
      authenticated: true,
      unreadCount: newMessages.length,
      messages: newMessages.slice(0, 10),
      lastSeen
    };

    // Cache the response
    cappedSet(slackUnreadCache, username, { data: responseData, timestamp: Date.now() });

    res.json(responseData);
  } catch (e) {
    console.error('Slack unread check error:', e);
    if (e.data?.error === 'token_revoked' || e.data?.error === 'invalid_auth') {
      await clearSlackTokens(username);
      return res.status(401).json({ error: 'Token expired', authenticated: false });
    }
    if (e.data?.error === 'missing_scope') {
      return res.json({ authenticated: true, unreadCount: 0, messages: [], error: 'missing_scope', needed: e.data.needed });
    }
    res.status(500).json({ error: e.message });
  }
});

// Mark messages as seen (update last seen timestamp)
app.post('/api/slack/mark-seen', async (req, res) => {
  const username = req.user;
  if (!username) {
    return res.status(400).json({ error: 'Username required' });
  }

  cappedSet(slackLastSeen, username, Date.now());
  // Invalidate unread cache so next poll gets fresh data
  slackUnreadCache.delete(username);
  res.json({ success: true, lastSeen: Date.now() });
});

// Test BigQuery connection
app.get('/api/users/test', async (req, res) => {
  try {
    const bigquery = new BigQuery({
      projectId: GCP_PROJECT
    });

    const dataset = bigquery.dataset('spotifiers_extended', { projectId: 'spotify-people' });
    const today = new Date();
    const dateFormat = today.toISOString().split('T')[0].replace(/-/g, '');
    const table = dataset.table(`spotifiers_extended_${dateFormat}`);

    const metadata = await table.get();
    res.json({
      status: 'ok',
      table: `spotifiers_extended_${dateFormat}`,
      exists: true
    });
  } catch (err) {
    console.error('BigQuery test error:', err.message);
    res.status(500).json({
      status: 'error',
      message: err.message
    });
  }
});

// In-memory cache of all employees (loaded at startup for instant searching)
let allEmployees = [];
let employeesLoadedTime = 0;
const EMPLOYEES_CACHE_TTL = 3600000; // 1 hour

// Load all employees from BigQuery using REST API
async function loadAllEmployees() {
  try {
    const bigquery = new BigQuery({
      projectId: 'fine-pm-em-staff'
    });

    console.log('Loading all employees from BigQuery REST API...');
    const startTime = Date.now();

    const sqlQuery = `
      SELECT
        email,
        name,
        username,
        COALESCE(workday.work_role, '') AS job_title
      FROM \`spotify-people.spotifiers_extended.spotifiers_extended_20260208\`
      ORDER BY name ASC
    `;

    const options = {
      query: sqlQuery,
      useLegacySql: false,
      maxResults: 10000
    };

    const [rows] = await bigquery.query(options);

    allEmployees = rows.map(row => ({
      name: row.username || row.email.split('@')[0],
      displayName: row.name || row.username,
      email: row.email,
      jobTitle: row.job_title || '',
      // Pre-compute lowercase versions for fast searching
      nameLower: (row.name || '').toLowerCase(),
      emailLower: (row.email || '').toLowerCase(),
      usernameLower: (row.username || '').toLowerCase()
    }));

    employeesLoadedTime = Date.now();
    const duration = Date.now() - startTime;
    console.log(`✅ Loaded ${allEmployees.length} employees in ${duration}ms`);
  } catch (err) {
    console.error('Failed to load employees:', err.message);
    allEmployees = [];
  }
}

// Load employees when server starts
loadAllEmployees();

// Reload employees periodically
setInterval(() => {
  if (Date.now() - employeesLoadedTime > EMPLOYEES_CACHE_TTL) {
    console.log('Reloading employee cache...');
    loadAllEmployees();
  }
}, 600000); // Check every 10 minutes

// Search Spotify users (instant, in-memory)
app.get('/api/users/search', async (req, res) => {
  const query = (req.query.q || '').toLowerCase().trim();

  if (!query || query.length < 1) {
    return res.json({ users: [] });
  }

  try {
    // Filter in-memory employees (very fast - no database call)
    const results = allEmployees.filter(emp =>
      emp.nameLower.includes(query) ||
      emp.emailLower.includes(query) ||
      emp.usernameLower.includes(query)
    ).slice(0, 20).map(emp => ({
      name: emp.name,
      displayName: emp.displayName,
      email: emp.email,
      jobTitle: emp.jobTitle
    }));

    console.log(`Found ${results.length} results for "${query}"`);

    res.json({ users: results });
  } catch (err) {
    console.error('User search error:', err.message);
    return res.json({ users: [] });
  }
});

// ============================================
// OKRs Persistence API (workspace-backed)
// ============================================

const OKRS_FILE = WORKSPACE_ROOT ? path.join(WORKSPACE_ROOT, 'okrs.json') : null;

console.log(`OKRs file path: ${OKRS_FILE}`);

// Load OKRs from workspace
async function loadOKRs() {
  if (!OKRS_FILE) {
    console.warn('OKRS_FILE path not configured');
    return [];
  }

  try {
    const content = await fs.readFile(OKRS_FILE, 'utf-8');
    const okrs = JSON.parse(content);

    // Migrate old data: ensure all KRs have new fields
    return okrs.map(okr => ({
      ...okr,
      keyResults: (okr.keyResults || []).map(kr => ({
        ...kr,
        linkedBets: kr.linkedBets || [],
        proxyMetrics: kr.proxyMetrics || [],
        updatedAt: kr.updatedAt || okr.startDate || new Date().toISOString(),
        updatedBy: kr.updatedBy || okr.ownerEmail || 'unknown'
      }))
    }));
  } catch (err) {
    if (err.code === 'ENOENT') {
      // File doesn't exist yet, return empty array
      return [];
    }
    console.error('Error loading OKRs:', err.message);
    return [];
  }
}

// Save OKRs to workspace
async function saveOKRs(okrs) {
  if (!OKRS_FILE) {
    console.warn('OKRS_FILE path not configured, skipping save');
    return;
  }

  try {
    console.log(`Saving ${okrs.length} OKRs to ${OKRS_FILE}`);
    await fs.writeFile(OKRS_FILE, JSON.stringify(okrs, null, 2), 'utf-8');
    console.log(`✅ Saved ${okrs.length} OKRs successfully`);
    scheduleCommitAndPush(); // Auto-commit to workspace repo
  } catch (err) {
    console.error('Error saving OKRs:', err.message);
  }
}

// Get all OKRs
app.get('/api/okrs', async (req, res) => {
  try {
    const okrs = await loadOKRs();
    res.json({ okrs });
  } catch (err) {
    console.error('Error fetching OKRs:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Create new OKR
app.post('/api/okrs', async (req, res) => {
  try {
    const { title, description, period, owner, ownerEmail, domain, status } = req.body;

    if (!title) {
      return res.status(400).json({ error: 'Title is required' });
    }

    const okrs = await loadOKRs();
    const newOKR = {
      id: `okr-${Date.now()}`,
      title,
      description: description || '',
      period: period || 'Q1 2026',
      owner: owner || 'unassigned',
      ownerEmail: ownerEmail || '',
      domain: domain || '',
      status: status || 'active',
      progress: 0,
      confidence: 'on-track',
      startDate: new Date().toISOString().split('T')[0],
      dueDate: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      linkedBets: [],
      keyResults: []
    };

    okrs.push(newOKR);
    await saveOKRs(okrs);

    res.status(201).json(newOKR);
  } catch (err) {
    console.error('Error creating OKR:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Get single OKR
app.get('/api/okrs/:okrId', async (req, res) => {
  try {
    const okrs = await loadOKRs();
    const okr = okrs.find(o => o.id === req.params.okrId);

    if (!okr) {
      return res.status(404).json({ error: 'OKR not found' });
    }

    res.json(okr);
  } catch (err) {
    console.error('Error fetching OKR:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Update OKR
app.put('/api/okrs/:okrId', async (req, res) => {
  try {
    const okrs = await loadOKRs();
    const index = okrs.findIndex(o => o.id === req.params.okrId);

    if (index === -1) {
      return res.status(404).json({ error: 'OKR not found' });
    }

    okrs[index] = { ...okrs[index], ...req.body, id: req.params.okrId };
    await saveOKRs(okrs);

    res.json(okrs[index]);
  } catch (err) {
    console.error('Error updating OKR:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Delete OKR
app.delete('/api/okrs/:okrId', async (req, res) => {
  try {
    const okrs = await loadOKRs();
    const filtered = okrs.filter(o => o.id !== req.params.okrId);

    if (filtered.length === okrs.length) {
      return res.status(404).json({ error: 'OKR not found' });
    }

    await saveOKRs(filtered);
    res.json({ success: true });
  } catch (err) {
    console.error('Error deleting OKR:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Add or update key result
app.patch('/api/okrs/:okrId/keyResults', async (req, res) => {
  try {
    const { keyResult } = req.body;

    if (!keyResult) {
      return res.status(400).json({ error: 'Key result is required' });
    }

    // Title is required only for new KRs
    if (!keyResult.id && !keyResult.title) {
      return res.status(400).json({ error: 'Key result title is required' });
    }

    const user = req.headers['x-pm-user'] || 'unknown';
    const okrs = await loadOKRs();
    const okr = okrs.find(o => o.id === req.params.okrId);

    if (!okr) {
      return res.status(404).json({ error: 'OKR not found' });
    }

    if (keyResult.id) {
      // Update existing key result
      const krIndex = okr.keyResults.findIndex(kr => kr.id === keyResult.id);
      if (krIndex === -1) {
        return res.status(404).json({ error: 'Key result not found' });
      }

      const existingKR = okr.keyResults[krIndex];

      // Check if current value changed
      const currentChanged = keyResult.current !== undefined &&
                            keyResult.current !== existingKR.current;

      // Update KR with new fields
      const updatedKR = {
        ...existingKR,
        ...keyResult,
        linkedBets: keyResult.linkedBets !== undefined ? keyResult.linkedBets : (existingKR.linkedBets || []),
        proxyMetrics: keyResult.proxyMetrics !== undefined ? keyResult.proxyMetrics : (existingKR.proxyMetrics || []),
        updatedAt: new Date().toISOString(),
        updatedBy: user
      };

      // Append to history if current value changed
      if (currentChanged) {
        const now = new Date();
        const currentWeek = `W${Math.ceil(now.getDate() / 7)}`;
        updatedKR.history = [
          ...(existingKR.history || []),
          { week: currentWeek, value: updatedKR.current }
        ];
      }

      // Recalculate progress
      if (updatedKR.target && updatedKR.target > 0) {
        updatedKR.progress = Math.min(100, (updatedKR.current / updatedKR.target) * 100);
      } else {
        updatedKR.progress = 0;
      }

      okr.keyResults[krIndex] = updatedKR;
    } else {
      // Add new key result
      const newKR = {
        id: `kr-${req.params.okrId}-${okr.keyResults.length + 1}`,
        ...keyResult,
        linkedBets: keyResult.linkedBets || [],
        proxyMetrics: keyResult.proxyMetrics || [],
        updatedAt: new Date().toISOString(),
        updatedBy: user,
        history: keyResult.history || [{ week: 'W1', value: keyResult.current || 0 }]
      };
      okr.keyResults.push(newKR);
    }

    // Recalculate OKR overall progress
    if (okr.keyResults.length > 0) {
      okr.progress = Math.round(
        okr.keyResults.reduce((sum, kr) => sum + (kr.progress || 0), 0) / okr.keyResults.length
      );
    }

    await saveOKRs(okrs);
    res.json({ okr });
  } catch (err) {
    console.error('Error updating key result:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Delete key result
app.delete('/api/okrs/:okrId/keyResults/:krId', async (req, res) => {
  try {
    const { okrId, krId } = req.params;

    const okrs = await loadOKRs();
    const okr = okrs.find(o => o.id === okrId);

    if (!okr) {
      return res.status(404).json({ error: 'OKR not found' });
    }

    const krIndex = okr.keyResults.findIndex(kr => kr.id === krId);
    if (krIndex === -1) {
      return res.status(404).json({ error: 'Key result not found' });
    }

    // Remove the KR
    okr.keyResults.splice(krIndex, 1);

    // Recalculate OKR overall progress
    if (okr.keyResults.length > 0) {
      okr.progress = Math.round(
        okr.keyResults.reduce((sum, kr) => sum + (kr.progress || 0), 0) / okr.keyResults.length
      );
    } else {
      okr.progress = 0;
    }

    await saveOKRs(okrs);
    res.json({ okr });
  } catch (err) {
    console.error('Error deleting key result:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ============================================
// Bets Configuration API (bet proxy metrics)
// ============================================

const BETS_CONFIG_FILE = path.join(__dirname, '.pm-os', 'bets_config.json');

// Load bets configuration
async function loadBetsConfig() {
  try {
    const content = await fs.readFile(BETS_CONFIG_FILE, 'utf-8');
    const config = JSON.parse(content);
    return config.bets || {};
  } catch (err) {
    if (err.code === 'ENOENT') {
      // File doesn't exist, return empty config
      return {};
    }
    console.error('Error loading bets config:', err.message);
    return {};
  }
}

// Save bets configuration
async function saveBetsConfig(betsConfig) {
  try {
    const config = { bets: betsConfig };
    await fs.writeFile(BETS_CONFIG_FILE, JSON.stringify(config, null, 2), 'utf-8');
    console.log('✅ Saved bets configuration successfully');
  } catch (err) {
    console.error('Error saving bets config:', err.message);
  }
}

// GET /api/bets/config - Get all bets configuration
app.get('/api/bets/config', async (req, res) => {
  try {
    const betsConfig = await loadBetsConfig();
    res.json({ bets: betsConfig });
  } catch (err) {
    console.error('Error fetching bets config:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/bets/:betName/config - Update bet configuration (proxy metrics)
app.patch('/api/bets/:betName/config', async (req, res) => {
  try {
    const { betName } = req.params;
    const { proxyMetrics } = req.body;

    if (!betName) {
      return res.status(400).json({ error: 'Bet name is required' });
    }

    const betsConfig = await loadBetsConfig();

    // Ensure bet config exists
    if (!betsConfig[betName]) {
      betsConfig[betName] = {};
    }

    // Update proxy metrics
    if (proxyMetrics !== undefined) {
      // Filter out null/invalid entries
      betsConfig[betName].proxyMetrics = (proxyMetrics || []).filter(pm =>
        pm && pm.metricId && typeof pm.conversionFactor === 'number'
      );
    }

    await saveBetsConfig(betsConfig);

    res.json({
      betName,
      config: betsConfig[betName]
    });
  } catch (err) {
    console.error('Error updating bet config:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/bet-metrics - Get metrics for all bets (mapped by bet path)
app.get('/api/bet-metrics', async (req, res) => {
  try {
    const betsConfig = await loadBetsConfig();
    const bets = await req.app.get('/api/bets'); // Get all bets with their paths

    // Create a reverse mapping from bet name to bet path
    const betNameToPath = {};
    try {
      const domainsPath = path.join(WORKSPACE_ROOT, 'domains');
      const domains = await fs.readdir(domainsPath);

      for (const domain of domains) {
        const domainPath = path.join(domainsPath, domain);
        const stat = await fs.stat(domainPath);
        if (!stat.isDirectory()) continue;

        const items = await fs.readdir(domainPath);
        for (const itemDir of items) {
          if (itemDir.startsWith('.') || itemDir.startsWith('_')) continue;
          const itemPath = path.join(domainPath, itemDir);
          const stat = await fs.stat(itemPath);
          if (!stat.isDirectory()) continue;

          try {
            const statusPath = path.join(itemPath, 'status.md');
            await fs.access(statusPath);
            // This is a bet, map it (match the format from /api/bets which uses /domains/...)
            const betPath = `/domains/${domain}/${itemDir}`;
            betNameToPath[itemDir] = betPath;
          } catch {}
        }
      }
    } catch (err) {
      console.error('Error building bet name to path mapping:', err);
    }

    // Build result mapping bet paths to their metrics
    const result = {};
    for (const [betName, config] of Object.entries(betsConfig)) {
      const betPath = betNameToPath[betName];
      if (betPath && config.proxyMetrics && Array.isArray(config.proxyMetrics)) {
        result[betPath] = config.proxyMetrics;
      }
    }

    res.json(result);
  } catch (err) {
    console.error('Error fetching bet metrics:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Netsuite Gateway Metrics API
app.get('/api/metrics/netsuite-exports', async (req, res) => {
  try {
    const { execSync } = require('child_process');

    // Service account for Netsuite Gateway
    const SERVICE_ACCOUNT = getConfig('netsuiteServiceAccount') || 'test-netsuite-gateway@netsuite-gateway-prod.iam.gserviceaccount.com';
    const AUDIENCE = 'http://netsuite-gateway-core';

    // Get identity token via impersonation
    const getToken = () => {
      return execSync(
        `gcloud auth print-identity-token --impersonate-service-account="${SERVICE_ACCOUNT}" --audiences="${AUDIENCE}" 2>/dev/null`,
        { encoding: 'utf-8' }
      ).trim();
    };

    // Discover service endpoint
    const discoveryOutput = execSync(
      'dig +short SRV _grpc._tcp.netsuite-gateway-core.spotify.net 2>/dev/null',
      { encoding: 'utf-8' }
    );
    const parts = discoveryOutput.trim().split(/\s+/);
    const host = parts[3]?.replace(/\.$/, '') || 'netsuite-gateway-core.spotify.net';
    const port = parts[2] || '443';
    const endpoint = `${host}:${port}`;

    const allExports = [];
    let pageToken = '';
    const pageSize = 500;
    let page = 0;
    const maxPages = 20; // Safety limit

    while (page < maxPages) {
      page++;
      const token = getToken(); // Fresh token for each request

      const pageArg = pageToken ? `, "page_token": "${pageToken}"` : '';
      const grpcCmd = `grpcurl -H "authorization: Bearer ${token}" -d '{"page_size": ${pageSize}${pageArg}}' ${endpoint} spotify.netsuite.gateway.v1.NetsuiteGateway/ListExports 2>/dev/null`;

      try {
        const output = execSync(grpcCmd, { encoding: 'utf-8', maxBuffer: 50 * 1024 * 1024 });
        const data = JSON.parse(output);

        if (data.exports && data.exports.length > 0) {
          allExports.push(...data.exports);
        }

        if (!data.nextPageToken) {
          break;
        }
        pageToken = data.nextPageToken;
      } catch (e) {
        // If a page fails, break and return what we have
        console.error(`Page ${page} failed:`, e.message);
        break;
      }
    }

    res.json({ exports: allExports, count: allExports.length });
  } catch (error) {
    console.error('Netsuite exports error:', error);
    res.status(500).json({ error: error.message });
  }
});

// BigQuery Query Execution API
app.post('/api/metrics/bigquery', async (req, res) => {
  try {
    const { query, project } = req.body;

    if (!query) {
      return res.status(400).json({ error: 'Query is required' });
    }

    const bigquery = new BigQuery({
      projectId: project || getConfig('gcpProject')
    });

    // Run the query with a timeout
    const options = {
      query: query,
      location: 'EU',
      maximumBytesBilled: '10000000000', // 10GB limit for safety
    };

    const [rows] = await bigquery.query(options);

    // Get column names from the first row
    const columns = rows.length > 0 ? Object.keys(rows[0]) : [];

    // Detect column types for chart suggestions
    const columnTypes = {};
    if (rows.length > 0) {
      for (const col of columns) {
        const sample = rows[0][col];
        if (typeof sample === 'number') {
          columnTypes[col] = 'number';
        } else if (sample instanceof Date || (typeof sample === 'string' && /^\d{4}-\d{2}-\d{2}/.test(sample))) {
          columnTypes[col] = 'date';
        } else {
          columnTypes[col] = 'string';
        }
      }
    }

    res.json({
      rows: rows.slice(0, 1000), // Limit to 1000 rows
      columns,
      columnTypes,
      totalRows: rows.length,
      truncated: rows.length > 1000
    });
  } catch (error) {
    console.error('BigQuery error:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================================================
// dbt Semantic Layer API
// ============================================================================

// dbt project configuration: use DBT_PROJECT_ROOT to override, otherwise clone from Git
const DBT_PROJECT_ROOT = process.env.DBT_PROJECT_ROOT || path.join(__dirname, 'dbt-project-data');
const DBT_METRICS_PATH = 'metric-manager-ui/public/data/metrics.json';

// Cache for dbt catalog
let dbtCatalogCache = null;
let dbtCatalogCacheTime = 0;
const DBT_CACHE_TTL = 5 * 60 * 1000; // 5 minutes

// Track dbt sync status
let dbtSyncInProgress = false;
let dbtLastSyncTime = 0;
let dbtLastSyncError = null;

// Sync dbt project repo on startup (clone if missing, pull if exists)
async function syncDbtRepo() {
  // If DBT_PROJECT_ROOT is explicitly set, use that directly (no sync)
  if (process.env.DBT_PROJECT_ROOT) {
    console.log(`Using dbt project: ${process.env.DBT_PROJECT_ROOT}`);
    dbtLastSyncTime = Date.now();
    dbtLastSyncError = null;
    return;
  }

  if (dbtSyncInProgress) {
    console.log('dbt project sync already in progress, skipping...');
    return;
  }

  dbtSyncInProgress = true;
  dbtLastSyncError = null;

  const { execSync } = require('child_process');
  const dbtDir = path.join(__dirname, 'dbt-project-data');

  try {
    try {
      await fs.access(path.join(dbtDir, '.git'));
      // Repo exists, pull latest
      console.log('Pulling latest dbt project...');
      execSync('git pull', { cwd: dbtDir, stdio: 'pipe' });
    } catch (error) {
      // .git doesn't exist or pull failed - remove directory if it exists and clone fresh
      try {
        await fs.rm(dbtDir, { recursive: true, force: true });
      } catch {
        // Directory doesn't exist, that's fine
      }
      console.log(`Cloning dbt repo: ${getConfig('dbtRepo')}`);
      execSync(`git clone ${getConfig('dbtRepo')} dbt-project-data`, {
        cwd: __dirname,
        stdio: 'pipe'
      });
    }
    console.log(`dbt project synced: ${dbtDir}`);
  } catch (error) {
    dbtLastSyncError = error.message;
    console.error('dbt project sync failed:', error.message);
    throw error;
  } finally {
    dbtSyncInProgress = false;
    dbtLastSyncTime = Date.now();
  }
}

// Load dbt catalog from local file
async function loadDbtCatalog(forceRefresh = false) {
  // Check cache (unless forcing refresh)
  if (!forceRefresh && dbtCatalogCache && Date.now() - dbtCatalogCacheTime < DBT_CACHE_TTL) {
    return dbtCatalogCache;
  }

  if (!DBT_PROJECT_ROOT) {
    // If we have cached data, return it even if dbt is not configured
    if (dbtCatalogCache) {
      console.log('dbt project not configured, using cached catalog');
      return dbtCatalogCache;
    }
    throw new Error('dbt project not configured. Set DBT_REPO or DBT_PROJECT_ROOT environment variable.');
  }

  const metricsPath = path.join(DBT_PROJECT_ROOT, DBT_METRICS_PATH);
  try {
    const content = await fs.readFile(metricsPath, 'utf-8');
    const catalog = JSON.parse(content);
    console.log('Loaded dbt catalog from:', metricsPath);

    dbtCatalogCache = catalog;
    dbtCatalogCacheTime = Date.now();
    return catalog;
  } catch (e) {
    // If we have cached data from before, return it instead of failing
    if (dbtCatalogCache) {
      console.warn(`Failed to load fresh dbt catalog (${e.message}), using cached version`);
      return dbtCatalogCache;
    }
    throw new Error(`Failed to load dbt catalog from ${metricsPath}: ${e.message}`);
  }
}

// Generate SQL from metric and semantic model definition
function generateDbtSql(metric, semanticModel, options = {}, catalog = null) {
  const {
    dimensions = [],
    timeGrain = 'month',
    dateRange = 'last_12_months',
    filters = []
  } = options;

  // Get the time dimension from semantic model defaults, resolving to the actual column expr
  const timeDimName = semanticModel.defaults?.agg_time_dimension || 'created_date';
  const timeDimDef = semanticModel.dimensions?.find(d => d.name === timeDimName);
  const timeDimension = timeDimDef?.expr || timeDimName;

  // Resolve the model name from ref() syntax
  let tableName = semanticModel.model || '';
  const refMatch = tableName.match(/ref\(['"](.+)['"]\)/);
  if (refMatch) {
    tableName = refMatch[1];
  }

  // Map aggregation types
  const aggMap = {
    'count': 'COUNT',
    'count_distinct': 'COUNT(DISTINCT',
    'sum': 'SUM',
    'avg': 'AVG',
    'min': 'MIN',
    'max': 'MAX'
  };

  // Helper to generate aggregation expression for a measure
  const getAggExpr = (measure) => {
    const aggFunc = aggMap[measure.agg] || 'COUNT';
    if (measure.agg === 'count_distinct') {
      return `COUNT(DISTINCT ${measure.expr})`;
    }
    return `${aggFunc}(${measure.expr})`;
  };

  // Map time grain to BigQuery functions
  const grainMap = {
    'day': `DATE(${timeDimension})`,
    'week': `DATE_TRUNC(${timeDimension}, WEEK)`,
    'month': `DATE_TRUNC(${timeDimension}, MONTH)`,
    'quarter': `DATE_TRUNC(${timeDimension}, QUARTER)`,
    'year': `DATE_TRUNC(${timeDimension}, YEAR)`
  };

  const periodExpr = grainMap[timeGrain] || grainMap['month'];

  // Map date range to WHERE clause
  const dateRangeMap = {
    'last_7_days': `${timeDimension} >= DATE_SUB(CURRENT_DATE(), INTERVAL 7 DAY)`,
    'last_30_days': `${timeDimension} >= DATE_SUB(CURRENT_DATE(), INTERVAL 30 DAY)`,
    'last_90_days': `${timeDimension} >= DATE_SUB(CURRENT_DATE(), INTERVAL 90 DAY)`,
    'last_12_months': `${timeDimension} >= DATE_SUB(CURRENT_DATE(), INTERVAL 12 MONTH)`,
    'last_24_months': `${timeDimension} >= DATE_SUB(CURRENT_DATE(), INTERVAL 24 MONTH)`,
    'ytd': `EXTRACT(YEAR FROM ${timeDimension}) = EXTRACT(YEAR FROM CURRENT_DATE())`,
    'all_time': '1=1'
  };

  let dateFilter;
  if (typeof dateRange === 'object' && dateRange !== null) {
    // Object form: { start, end } for custom date ranges
    const parts = [];
    if (dateRange.start) parts.push(`${timeDimension} >= '${dateRange.start}'`);
    if (dateRange.end) parts.push(`${timeDimension} <= '${dateRange.end}'`);
    dateFilter = parts.length > 0 ? parts.join(' AND ') : '1=1';
  } else {
    dateFilter = dateRangeMap[dateRange] || dateRangeMap['last_12_months'];
  }

  // Build SELECT clause
  const selectParts = [`  ${periodExpr} AS period`];

  // Add dimensions
  for (const dim of dimensions) {
    const dimDef = semanticModel.dimensions?.find(d => d.name === dim);
    if (dimDef) {
      selectParts.push(`  ${dim}`);
    }
  }

  // Handle derived metrics vs simple metrics
  if (metric.type === 'derived' && catalog) {
    // Derived metrics: get all referenced metrics and their measures
    const referencedMetrics = metric.type_params?.metrics || [];
    const measureAggregations = {};

    let crossModelWarning = false;
    for (const refMetric of referencedMetrics) {
      const refMetricDef = catalog.metrics?.find(m => m.name === refMetric.name);
      if (refMetricDef && refMetricDef.type === 'simple') {
        const measureName = refMetricDef.type_params?.measure;
        // First check the current semantic model
        let measure = semanticModel.measures?.find(m => m.name === measureName);
        if (!measure) {
          // Search across all semantic models for this measure
          for (const sm of catalog.semanticModels || []) {
            measure = sm.measures?.find(m => m.name === measureName);
            if (measure) {
              if (sm.name !== semanticModel.name) crossModelWarning = true;
              break;
            }
          }
        }
        if (measure) {
          measureAggregations[refMetric.name] = getAggExpr(measure);
        }
      }
    }
    if (crossModelWarning) {
      // Derived metric references measures from multiple tables - can't generate a single query
      throw new Error(`Derived metric '${metric.name}' references measures across multiple tables. Cross-model derived metrics are not yet supported.`);
    }

    // Build the derived expression by replacing metric names with their aggregations
    let derivedExpr = metric.type_params?.expr || '';
    for (const [metricName, aggExpr] of Object.entries(measureAggregations)) {
      derivedExpr = derivedExpr.replace(new RegExp(`\\b${metricName}\\b`, 'g'), aggExpr);
    }

    selectParts.push(`  ${derivedExpr} AS ${metric.name}`);
  } else {
    // Simple metrics: single measure
    const measureName = metric.type_params?.measure;
    if (!measureName) {
      throw new Error(`Metric ${metric.name} does not have a measure defined`);
    }

    const measure = semanticModel.measures?.find(m => m.name === measureName);
    if (!measure) {
      throw new Error(`Measure ${measureName} not found in semantic model ${semanticModel.name}`);
    }

    selectParts.push(`  ${getAggExpr(measure)} AS ${metric.name}`);
  }

  // Build WHERE clause
  const allowedOperators = ['=', '!=', '<', '>', '<=', '>=', 'LIKE', 'NOT LIKE', 'IN', 'NOT IN'];
  const whereParts = [dateFilter];
  for (const filter of filters) {
    if (filter.dimension && filter.value) {
      // Validate dimension is a known column
      const dimDef = semanticModel.dimensions?.find(d => d.name === filter.dimension);
      if (!dimDef) continue;
      // Validate operator
      const operator = allowedOperators.includes((filter.operator || '=').toUpperCase())
        ? filter.operator.toUpperCase()
        : '=';
      // Escape single quotes in value
      const safeValue = String(filter.value).replace(/'/g, "\\'");
      whereParts.push(`${filter.dimension} ${operator} '${safeValue}'`);
    }
  }

  // Build GROUP BY clause
  const groupByParts = ['1']; // period is always first
  for (let i = 0; i < dimensions.length; i++) {
    groupByParts.push(String(i + 2));
  }

  // Build ORDER BY clause
  const orderByParts = ['1']; // order by period
  for (let i = 0; i < dimensions.length; i++) {
    orderByParts.push(String(i + 2));
  }

  // Construct SQL
  const sql = `SELECT
${selectParts.join(',\n')}
FROM \`${getConfig('gcpProject')}.pm_metrics.${tableName}\`
WHERE ${whereParts.join('\n  AND ')}
GROUP BY ${groupByParts.join(', ')}
ORDER BY ${orderByParts.join(', ')}`;

  return sql;
}

// Find semantic model for a metric (handles both simple and derived)
function findSemanticModelForMetric(catalog, metricName) {
  const metric = catalog.metrics?.find(m => m.name === metricName);
  if (!metric) {
    return { metric: null, semanticModel: null };
  }

  // Simple metrics have a measure that maps to a semantic model
  if (metric.type === 'simple') {
    const measureName = metric.type_params?.measure;
    if (!measureName) {
      return { metric, semanticModel: null };
    }

    // Find the semantic model that contains this measure
    for (const sm of catalog.semanticModels || []) {
      if (sm.measures?.some(m => m.name === measureName)) {
        return { metric, semanticModel: sm };
      }
    }
    return { metric, semanticModel: null };
  }

  // Derived metrics reference other metrics - find the semantic model from referenced metrics
  if (metric.type === 'derived') {
    const referencedMetrics = metric.type_params?.metrics || [];
    if (referencedMetrics.length === 0) {
      return { metric, semanticModel: null };
    }

    // Get semantic model from first referenced metric
    const firstRef = referencedMetrics[0];
    const { semanticModel } = findSemanticModelForMetric(catalog, firstRef.name);
    return { metric, semanticModel };
  }

  return { metric, semanticModel: null };
}

// GET /api/metrics/dbt/catalog - Load metrics catalog
app.get('/api/metrics/dbt/catalog', async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === 'true';
    const catalog = await loadDbtCatalog(forceRefresh);

    // Enrich metrics with their semantic model info
    const enrichedMetrics = (catalog.metrics || []).map(metric => {
      const { semanticModel } = findSemanticModelForMetric(catalog, metric.name);
      return {
        ...metric,
        semanticModelName: semanticModel?.name || null,
        dimensions: semanticModel?.dimensions || [],
        timeDimension: semanticModel?.defaults?.agg_time_dimension || null
      };
    });

    res.json({
      metrics: enrichedMetrics,
      semanticModels: catalog.semanticModels || [],
      models: catalog.models || [],
      cachedAt: new Date(dbtCatalogCacheTime).toISOString(),
      source: DBT_PROJECT_ROOT ? 'local' : 'github'
    });
  } catch (error) {
    console.error('dbt catalog error:', error);
    res.status(500).json({ error: error.message });
  }
});

// POST /api/metrics/dbt/query - Generate SQL without executing
app.post('/api/metrics/dbt/query', async (req, res) => {
  try {
    const { metricName, dimensions, timeGrain, dateRange, filters } = req.body;

    if (!metricName) {
      return res.status(400).json({ error: 'metricName is required' });
    }

    const catalog = await loadDbtCatalog();
    const { metric, semanticModel } = findSemanticModelForMetric(catalog, metricName);

    if (!metric) {
      return res.status(404).json({ error: `Metric '${metricName}' not found` });
    }

    if (!semanticModel) {
      return res.status(400).json({ error: `No semantic model found for metric '${metricName}'` });
    }

    // Validate dimensions
    const validDimensions = semanticModel.dimensions?.map(d => d.name) || [];
    const invalidDimensions = (dimensions || []).filter(d => !validDimensions.includes(d));
    if (invalidDimensions.length > 0) {
      return res.status(400).json({
        error: `Invalid dimensions: ${invalidDimensions.join(', ')}. Valid options: ${validDimensions.join(', ')}`
      });
    }

    const sql = generateDbtSql(metric, semanticModel, {
      dimensions,
      timeGrain,
      dateRange,
      filters
    }, catalog);

    res.json({
      sql,
      metric: metric.name,
      semanticModel: semanticModel.name,
      dimensions: dimensions || [],
      timeGrain: timeGrain || 'month',
      dateRange: dateRange || 'last_12_months'
    });
  } catch (error) {
    console.error('dbt query generation error:', error);
    res.status(500).json({ error: error.message });
  }
});

// POST /api/metrics/dbt/execute - Generate and execute SQL
app.post('/api/metrics/dbt/execute', async (req, res) => {
  try {
    const { metricName, dimensions, timeGrain, dateRange, filters } = req.body;

    if (!metricName) {
      return res.status(400).json({ error: 'metricName is required' });
    }

    const catalog = await loadDbtCatalog();
    const { metric, semanticModel } = findSemanticModelForMetric(catalog, metricName);

    if (!metric) {
      return res.status(404).json({ error: `Metric '${metricName}' not found` });
    }

    if (!semanticModel) {
      return res.status(400).json({ error: `No semantic model found for metric '${metricName}'` });
    }

    const sql = generateDbtSql(metric, semanticModel, {
      dimensions,
      timeGrain,
      dateRange,
      filters
    }, catalog);

    // Execute against BigQuery
    const bigquery = new BigQuery({
      projectId: getConfig('gcpProject')
    });

    const options = {
      query: sql,
      location: 'EU',
      maximumBytesBilled: '10000000000', // 10GB limit for safety
    };

    const [rows] = await bigquery.query(options);

    // Get column names from the first row
    const columns = rows.length > 0 ? Object.keys(rows[0]) : [];

    // Detect column types for chart suggestions
    const columnTypes = {};
    if (rows.length > 0) {
      for (const col of columns) {
        const sample = rows[0][col];
        if (typeof sample === 'number') {
          columnTypes[col] = 'number';
        } else if (sample instanceof Date || (typeof sample === 'string' && /^\d{4}-\d{2}-\d{2}/.test(sample))) {
          columnTypes[col] = 'date';
        } else {
          columnTypes[col] = 'string';
        }
      }
    }

    res.json({
      rows: rows.slice(0, 1000),
      columns,
      columnTypes,
      totalRows: rows.length,
      truncated: rows.length > 1000,
      sql,
      metric: metric.name,
      semanticModel: semanticModel.name
    });
  } catch (error) {
    console.error('dbt execute error:', error);
    res.status(500).json({ error: error.message });
  }
});

// GET /api/metrics/dbt/latest - Get metric value at a specific date or latest
app.get('/api/metrics/dbt/latest', async (req, res) => {
  try {
    const { metricName, date } = req.query;

    if (!metricName) {
      return res.status(400).json({ error: 'metricName is required' });
    }

    const catalog = await loadDbtCatalog();
    const { metric, semanticModel } = findSemanticModelForMetric(catalog, metricName);

    if (!metric) {
      return res.status(404).json({ error: `Metric '${metricName}' not found` });
    }

    if (!semanticModel) {
      return res.status(400).json({ error: `No semantic model found for metric '${metricName}'` });
    }

    // If a date is provided, query up to that date; otherwise get all data
    const dateRange = date
      ? { start: null, end: date }
      : 'all_time';

    // Generate SQL to get the metric value (at specified date or latest)
    const sql = generateDbtSql(metric, semanticModel, {
      dimensions: [],
      timeGrain: 'day',
      dateRange,
      filters: []
    }, catalog);

    // Execute against BigQuery
    const bigquery = new BigQuery({
      projectId: getConfig('gcpProject')
    });

    const options = {
      query: sql,
      location: 'EU',
      maximumBytesBilled: '10000000000', // 10GB limit for safety
    };

    const [rows] = await bigquery.query(options);

    if (rows.length === 0) {
      return res.json({
        metricName,
        value: null,
        rows: rows,
        error: 'No data found for metric'
      });
    }

    // Extract the metric value from the last row (latest period)
    // The SQL aliases the metric column as the metric name
    const lastRow = rows[rows.length - 1];
    const value = lastRow[metricName] !== undefined
      ? lastRow[metricName]
      : Object.values(lastRow).find(v => typeof v === 'number');

    res.json({
      metricName,
      value,
      data: lastRow,
      sql
    });
  } catch (error) {
    console.error('dbt latest error:', error);
    res.status(500).json({ error: error.message });
  }
});

// Sent Messages Tracking API
// Record a sent message
app.post('/api/messages/record', async (req, res) => {
  try {
    const { type, destination, content, betName, domain, user } = req.body;

    if (!type || !destination || !content) {
      return res.status(400).json({ error: 'type, destination, and content are required' });
    }

    const data = await loadSentMessages();

    const record = {
      id: Date.now().toString(36) + Math.random().toString(36).substr(2, 5),
      type, // 'slack-update', 'slack-freeform', 'slack-tl', 'jira-comment'
      destination, // channel ID or Jira ticket
      contentHash: hashContent(content),
      contentPreview: content.substring(0, 200),
      betName: betName || null,
      domain: domain || null,
      user: user || null,
      timestamp: Date.now()
    };

    data.messages.push(record);

    // Keep only last 500 messages
    if (data.messages.length > 500) {
      data.messages = data.messages.slice(-500);
    }

    await saveSentMessages(data);
    res.json({ success: true, id: record.id });
  } catch (e) {
    console.error('Error recording message:', e);
    res.status(500).json({ error: e.message });
  }
});

// Check for recent similar messages
app.get('/api/messages/check', async (req, res) => {
  try {
    const { type, destination, content, hoursBack } = req.query;

    if (!content) {
      return res.status(400).json({ error: 'content is required' });
    }

    const data = await loadSentMessages();
    const contentHash = hashContent(content);
    const cutoff = Date.now() - (parseInt(hoursBack) || 24) * 60 * 60 * 1000;

    // Find similar messages
    const similar = data.messages.filter(msg => {
      // Must be recent
      if (msg.timestamp < cutoff) return false;

      // Check type and destination if provided
      if (type && msg.type !== type) return false;
      if (destination && msg.destination !== destination) return false;

      // Check content similarity (exact hash match)
      return msg.contentHash === contentHash;
    });

    res.json({
      hasSimilar: similar.length > 0,
      similarMessages: similar.map(m => ({
        id: m.id,
        timestamp: m.timestamp,
        contentPreview: m.contentPreview,
        destination: m.destination,
        user: m.user
      }))
    });
  } catch (e) {
    console.error('Error checking messages:', e);
    res.status(500).json({ error: e.message });
  }
});

// Get recent sent messages (for display)
app.get('/api/messages/recent', async (req, res) => {
  try {
    const { type, destination, limit } = req.query;
    const data = await loadSentMessages();

    let messages = data.messages;

    // Filter by type if provided
    if (type) {
      messages = messages.filter(m => m.type === type);
    }

    // Filter by destination if provided
    if (destination) {
      messages = messages.filter(m => m.destination === destination);
    }

    // Sort by timestamp descending and limit
    messages = messages
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, parseInt(limit) || 20);

    res.json({ messages });
  } catch (e) {
    console.error('Error getting recent messages:', e);
    res.status(500).json({ error: e.message });
  }
});

// Get bets for Slack updates (includes problem context for external readers)
app.get('/api/slack/bets', async (req, res) => {
  try {
    const bets = [];
    const domainsPath = path.join(WORKSPACE_ROOT, 'domains');
    const domains = await fs.readdir(domainsPath);

    for (const domain of domains) {
      const domainPath = path.join(domainsPath, domain);
      try {
        const items = await fs.readdir(domainPath);
        for (const itemDir of items) {
          const itemPath = path.join(domainPath, itemDir);
          const stat = await fs.stat(itemPath);

          // Skip if not a directory or is a special folder
          if (!stat.isDirectory() || itemDir.startsWith('.') || itemDir.startsWith('_')) {
            continue;
          }

          const statusPath = path.join(itemPath, 'status.md');
          const problemPath = path.join(itemPath, 'problem_frame.md');
          try {
            const statusContent = await fs.readFile(statusPath, 'utf-8');
            let problemContent = '';
            try {
              problemContent = await fs.readFile(problemPath, 'utf-8');
            } catch (e) {
              // No problem_frame.md, that's ok
            }
            const updateText = await generateSlackUpdateText(itemDir, domain, statusContent, problemContent);
            bets.push({
              bet: itemDir,
              domain,
              updateText,
              statusPath: `/domains/${domain}/${itemDir}/status.md`
            });
          } catch (e) {
            // No status.md file, not a bet
          }
        }
      } catch (e) {
        // Domain doesn't exist or can't be read
      }
    }

    res.json({ bets });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create HTTP server and WebSocket server
const server = http.createServer(app);
const wss = new WebSocket.Server({ noServer: true });

// Handle WebSocket upgrade for /terminal path
server.on('upgrade', (request, socket, head) => {
  const url = new URL(request.url, `http://localhost:${PORT}`);

  if (url.pathname === '/terminal') {
    // Authenticate WebSocket connections in non-dev mode
    if (!isDev && !isElectron) {
      const authHeader = request.headers.authorization;
      const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
      if (!PM_OS_TOKEN || token !== PM_OS_TOKEN) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  } else {
    socket.destroy();
  }
});

// Terminal session counter for unique workspace directories
let terminalSessionId = 0;

// Handle terminal WebSocket connections
wss.on('connection', async (ws) => {
  const sessionId = ++terminalSessionId;
  logger.info('Terminal session opened', { sessionId });
  const workingDir = WORKSPACE_ROOT;

  // Determine shell - prefer zsh on macOS, fall back to bash
  const fs = require('fs');
  let shell = process.env.SHELL;
  if (!shell) {
    // Try common shell paths
    for (const s of ['/bin/zsh', '/bin/bash', '/bin/sh']) {
      if (fs.existsSync(s)) {
        shell = s;
        break;
      }
    }
  }
  shell = shell || '/bin/sh';

  // Ensure PATH includes standard directories (important for ELECTRON_RUN_AS_NODE)
  const basePath = '/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin';
  const homePath = process.env.HOME ? `${process.env.HOME}/.local/bin` : '';
  const nvmPath = process.env.HOME ? `${process.env.HOME}/.nvm/versions/node` : '';
  const brewPath = '/opt/homebrew/bin';
  const currentPath = process.env.PATH || '';
  const fullPath = [brewPath, homePath, currentPath, basePath].filter(Boolean).join(':');

  console.log(`[Terminal ${sessionId}] Starting shell: ${shell}, cwd: ${workingDir}`);

  // Spawn PTY process with try-catch for better error handling
  let ptyProcess;
  try {
    ptyProcess = pty.spawn(shell, [], {
    name: 'xterm-256color',
    cols: 80,
    rows: 24,
    cwd: workingDir,
    env: {
      ...process.env,
      CLAUDECODE: undefined, // Unset to allow Claude Code to run inside the embedded terminal
      PATH: fullPath,
      TERM: 'xterm-256color',
      SHELL: shell,
      HOME: process.env.HOME || '/Users/' + (process.env.USER || 'user'),
      USER: process.env.USER || 'user',
      // Set Google Application Default Credentials for Vertex AI
      GOOGLE_APPLICATION_CREDENTIALS: process.env.GOOGLE_APPLICATION_CREDENTIALS || `${process.env.HOME}/.config/gcloud/application_default_credentials.json`,
      // Set ANTHROPIC_API_KEY if available for Claude CLI
      ...(process.env.ANTHROPIC_API_KEY ? { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY } : {})
    }
  });
  } catch (spawnError) {
    console.error(`[Terminal ${sessionId}] Failed to spawn PTY:`, spawnError.message);
    console.error(`[Terminal ${sessionId}] Shell: ${shell}, CWD: ${workingDir}`);
    console.error(`[Terminal ${sessionId}] ELECTRON_RUN_AS_NODE: ${process.env.ELECTRON_RUN_AS_NODE}`);

    // Provide specific error messages based on the error type
    let errorType = 'unknown';
    let errorMessage = spawnError.message;
    let hint = null;

    if (spawnError.message.includes('ENOENT') || spawnError.message.includes('spawn')) {
      if (spawnError.message.includes(shell)) {
        errorType = 'shell_not_found';
        errorMessage = `Shell not found: ${shell}`;
        hint = 'The configured shell does not exist. Try setting SHELL environment variable to /bin/bash or /bin/zsh.';
      } else if (spawnError.message.includes('posix_spawnp')) {
        errorType = 'spawn_helper_failed';
        errorMessage = 'Terminal spawn helper failed';
        hint = 'This is often caused by node-pty path issues in packaged apps. Check that app.asar.unpacked contains node-pty.';
      } else {
        errorType = 'spawn_failed';
        hint = 'Could not spawn the terminal process. Check system permissions.';
      }
    } else if (spawnError.message.includes('EACCES') || spawnError.message.includes('permission')) {
      errorType = 'permission_denied';
      errorMessage = 'Permission denied';
      hint = `Cannot execute shell at ${shell}. Check file permissions.`;
    } else if (spawnError.message.includes('ENOTDIR') || spawnError.message.includes('not a directory')) {
      errorType = 'invalid_directory';
      errorMessage = `Working directory not accessible: ${workingDir}`;
      hint = 'The workspace directory does not exist or is not accessible.';
    }

    ws.send(JSON.stringify({
      type: 'error',
      errorType,
      error: errorMessage,
      hint,
      shell,
      cwd: workingDir
    }));
    ws.close();
    return;
  }

  console.log(`[Session ${sessionId}] Terminal started (PID: ${ptyProcess.pid}, cwd: ${workingDir})`);

  // Note: Claude CLI auto-start is handled by the client when opening via tasks/prepare
  // The client sends startupCommand='claude' which is more reliable

  // Send PTY output to WebSocket
  ptyProcess.onData((data) => {
    try {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(data);
      }
    } catch (e) {
      console.error('Error sending data to WebSocket:', e);
    }
  });

  // Handle PTY exit
  ptyProcess.onExit(({ exitCode, signal }) => {
    console.log(`[Session ${sessionId}] Terminal ended (exit: ${exitCode}, signal: ${signal})`);
    if (ws.readyState === WebSocket.OPEN) {
      ws.close();
    }
  });

  // Handle WebSocket messages
  ws.on('message', (message) => {
    try {
      const msg = JSON.parse(message.toString());

      if (msg.type === 'input') {
        ptyProcess.write(msg.data);
      } else if (msg.type === 'resize' && msg.cols && msg.rows) {
        ptyProcess.resize(msg.cols, msg.rows);
      }
      // Ignore other message types silently
    } catch (e) {
      // If not JSON, treat as raw input (fallback)
      ptyProcess.write(message.toString());
    }
  });

  // Clean up on WebSocket close
  ws.on('close', () => {
    logger.info('Terminal session closed', { sessionId });
    ptyProcess.kill();
  });

  // Handle WebSocket errors
  ws.on('error', (err) => {
    logger.error('Terminal WebSocket error', { sessionId, error: err.message });
    ptyProcess.kill();
  });
});

// Serve static files in production or Electron mode
const shouldServeStatic = process.env.NODE_ENV === 'production' || process.env.ELECTRON_MODE === 'true';
console.log(`Static file serving: ${shouldServeStatic ? 'enabled' : 'disabled'} (NODE_ENV=${process.env.NODE_ENV}, ELECTRON_MODE=${process.env.ELECTRON_MODE})`);

// Always serve downloads folder (for DMG distribution)
const downloadsPath = path.join(__dirname, 'public', 'downloads');
app.use('/downloads', express.static(downloadsPath));

if (shouldServeStatic) {
  const distPath = path.join(__dirname, 'dist');
  console.log(`Serving static files from: ${distPath}`);
  app.use(express.static(distPath));

  // Fallback to index.html for SPA routing (Express 5 uses {*splat} instead of *)
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/terminal')) {
      return next();
    }
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

// Initialize secrets and start server
async function startServer() {
  // Sync workspace repo first (clone or pull) - but don't block on failure
  try {
    await syncWorkspaceRepo();
  } catch (e) {
    console.warn('Workspace sync failed (continuing anyway):', e.message);
  }

  // Start server immediately - don't block on dbt or secrets
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`PM OS API running at http://localhost:${PORT}`);
    console.log(`Terminal WebSocket available at ws://localhost:${PORT}/terminal`);
    console.log(`Workspace: ${WORKSPACE_ROOT || 'not configured'}`);
    console.log(`dbt Project: ${DBT_PROJECT_ROOT || 'not configured'}`);

    // Notify parent process (Electron) that server is ready
    if (process.send) {
      process.send({ type: 'server-ready', port: PORT });
    }
  });

  // Sync dbt project repo in background (non-blocking)
  console.log('Syncing dbt project (background)...');
  syncDbtRepo().then(() => {
    console.log('dbt project sync complete');
  }).catch(e => {
    console.warn('dbt repo sync failed (metrics may be stale):', e.message);
  });

  // Load secrets in background (non-blocking with timeouts)
  console.log('Loading secrets from Secret Manager (background)...');
  Promise.all([
    loadGoogleClientSecret(),
    loadSlackSecrets(),
    loadOpenAiSecret()
  ]).then(() => {
    // Initialize OAuth client if secret was loaded
    if (googleClientSecret) {
      initializeOAuthClient();
    }
    console.log('Secret loading complete');
  }).catch(e => {
    console.log('Some secrets failed to load:', e.message);
  });
}

startServer().catch(err => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
