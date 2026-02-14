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
const cookieParser = require('cookie-parser');
const fs = require('fs').promises;
const path = require('path');
const http = require('http');
const chokidar = require('chokidar');
const { exec } = require('child_process');

// Shared config and helpers
const {
  PORT, FRONTEND_URL, BACKEND_URL,
  WORKSPACE_REPO, WORKSPACE_ROOT,
  isExcludedAnalyticsUser
} = require('./lib/shared');

// Secrets management
const secrets = require('./lib/secrets');

// Route modules
const { registerRoutes: registerAnalyticsRoutes, bufferAnalyticsEvent } = require('./routes/analytics');
const { registerRoutes: registerMetricsRoutes, syncDbtRepo, getMetricsState } = require('./routes/metrics');
const { registerRoutes: registerIntegrationRoutes, queryGroove, getGrooveClient, resetGrooveClient } = require('./routes/integrations');
const setupAuthRoutes = require('./routes/auth');
const setupExcalidrawRoutes = require('./routes/excalidraw');
const setupOkrRoutes = require('./routes/okrs');
const setupTerminal = require('./routes/terminal');
const { registerRoutes: registerWrappedRoutes } = require('./routes/wrapped');
const setupContradictionRoutes = require('./routes/contradictions');

// Shared security middleware
const { sanitizeUsername, sanitizeError, isDev } = require('./middleware/security');

// ============================================
// Express app setup
// ============================================

const app = express();

// Electron mode detection
const isElectron = process.env.ELECTRON_MODE === 'true';

// CORS configuration - restrict to known origins
const corsOptions = {
  origin: function (origin, callback) {
    // Allow requests with no origin (like mobile apps, curl, or Electron)
    if (!origin) return callback(null, true);

    const allowedOrigins = [
      FRONTEND_URL,
      'http://localhost:5847',  // Local dev
      'http://localhost:3001',  // Local backend
    ];

    // Allow Electron file:// protocol and app:// protocol
    if (origin.startsWith('file://') || origin.startsWith('app://')) {
      return callback(null, true);
    }

    // Allow specific *.spotify.net subdomains (not wildcard)
    const allowedSpotifySubdomains = [
      'https://snow.spotify.net',
      'https://backstage.spotify.net',
      'https://groove.spotify.net',
    ];
    if (allowedSpotifySubdomains.some(d => origin === d || origin.startsWith(d + '/'))) {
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
app.use(cookieParser());

// --- Security: Authentication middleware ---
const PM_OS_TOKEN = process.env.PM_OS_TOKEN;
const { getSession } = require('./lib/sessions');

function authenticateUser(req, res, next) {
  // 1. Check SSO session cookie
  const sessionId = req.cookies?.pm_os_session;
  if (sessionId) {
    const session = getSession(sessionId);
    if (session) {
      req.user = session.username;
      req.authenticated = true;
      req.ssoSession = session;
      return next();
    }
  }

  // 2. Extract bearer token
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7);
    if (PM_OS_TOKEN && token === PM_OS_TOKEN) {
      req.authenticated = true;
    }
  }

  // 3. Extract and validate username from header, query param, or body
  const rawUser = req.query.user || req.headers['x-pm-user'] || req.body?.user;
  req.user = sanitizeUsername(rawUser) || null;

  // In development / Electron mode, allow unauthenticated access
  if (isDev || isElectron) {
    req.authenticated = true;
  }

  next();
}

// Apply authentication middleware to all API routes
app.use('/api', authenticateUser);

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
    const user = req.user || 'anonymous';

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

// Workspace guard — return clear error for workspace-dependent endpoints
const WORKSPACE_FREE_PATHS = ['/api/health', '/api/config', '/api/events', '/api/analytics', '/api/actions', '/api/wrapped', '/api/auth'];
app.use('/api', (req, res, next) => {
  if (WORKSPACE_ROOT) return next();
  if (WORKSPACE_FREE_PATHS.some(p => req.baseUrl + req.path === p || (req.baseUrl + req.path).startsWith(p + '/'))) {
    return next();
  }
  res.status(503).json({
    error: 'No workspace configured',
    hint: 'Set WORKSPACE_ROOT or WORKSPACE_REPO in .env.local. See .env.local.example for details.'
  });
});

// ============================================
// SSE (Server-Sent Events) for live updates
// ============================================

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

// ============================================
// Workspace repo sync
// ============================================

async function syncWorkspaceRepo() {
  if (!WORKSPACE_REPO) {
    // Using WORKSPACE_ROOT directly, no sync needed
    if (!WORKSPACE_ROOT) {
      console.error('\n========================================');
      console.error('ERROR: No workspace configured.');
      console.error('');
      console.error('Set one of these in .env.local:');
      console.error('  WORKSPACE_ROOT=/path/to/your/workspace');
      console.error('  WORKSPACE_REPO=git@host:org/repo.git');
      console.error('');
      console.error('Or create a workspace at ~/workspace with a domains/ directory.');
      console.error('========================================\n');
      throw new Error('No workspace configured. Set WORKSPACE_ROOT or WORKSPACE_REPO in .env.local, or create ~/workspace/domains/');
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

// ============================================
// getServerState - provides state to core.js
// ============================================

function getServerState() {
  const { slackUserToken, slackClientId, slackClientSecret } = secrets.getSlackSecrets();
  const metricsState = getMetricsState();

  return {
    // Secrets state
    secretManagerAvailable: secrets.secretManagerAvailable,
    secretManagerCooldownUntil: secrets.secretManagerCooldownUntil,
    googleClientSecret: secrets.googleClientSecret,
    googleSecretLoadError: secrets.googleSecretLoadError,
    slackUserToken,
    slackClientId,
    slackClientSecret,
    slackAuthMode: secrets.slackAuthMode,
    openaiApiKey: secrets.getOpenAiApiKey(),

    // Metrics state
    ...metricsState,

    // Groove helpers
    queryGroove,
    getGrooveClient,
    getSecretManagerClient: secrets.getSecretManagerClient,

    // Reset functions for config changes
    resetGrooveClient,
    resetSecretManagerClient: () => {
      // Secret Manager client is managed by lib/secrets.js
      // A restart is needed to fully reset it
    }
  };
}

// ============================================
// Register routes
// ============================================

// Core routes (health, config, structure, bets, tasks, git)
const setupCoreRoutes = require('./routes/core');
const { invalidateStructureCache } = setupCoreRoutes(app, { broadcast, getServerState });

// Auth routes (Google, Slack, Jira OAuth)
setupAuthRoutes(app);

// Metrics routes (dbt, BigQuery, bet metrics)
registerMetricsRoutes(app);

// Analytics routes (event tracking, sessions, performance)
registerAnalyticsRoutes(app);

// Excalidraw routes (diagrams)
setupExcalidrawRoutes(app);

// OKR routes
setupOkrRoutes(app);

// Chronicle routes (timeline)
const setupChronicleRoutes = require('./routes/chronicle');
const { invalidateChronicleCache } = setupChronicleRoutes(app, { broadcast, getServerState });

// Integration routes (Slack messaging, Groove, Jira reports, users, messages)
registerIntegrationRoutes(app);

// Wrapped routes (periodic activity recap)
registerWrappedRoutes(app);

// Action Queue routes (approval queue, triggers, SSE events)
const setupActionQueueRoutes = require('./routes/action-queue');
setupActionQueueRoutes(app, { broadcast, getServerState });

// Contradiction detection routes (uses action queue for inbox integration)
const actionQueue = require('./lib/action-queue');
setupContradictionRoutes(app, { broadcast, actionQueue });

// ============================================
// Global error handler (must be after all routes)
// ============================================
app.use((err, req, res, _next) => {
  console.error('Unhandled error:', err);
  res.status(err.status || 500).json({ error: sanitizeError(err) });
});

// ============================================
// Global error handler (must be after all routes)
// ============================================
app.use((err, req, res, _next) => {
  console.error('Unhandled error:', err);
  res.status(err.status || 500).json({ error: sanitizeError(err) });
});

// ============================================
// File watcher for live updates
// ============================================

if (WORKSPACE_ROOT) {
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

  let fileChangeTimeout = null;
  watcher.on('all', (event, filePath) => {
    // Invalidate caches on file changes
    invalidateStructureCache();
    invalidateChronicleCache();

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
}

// ============================================
// HTTP server, terminal WebSocket, static files
// ============================================

const server = http.createServer(app);

// Terminal WebSocket
setupTerminal(server, { isDev, isElectron, token: PM_OS_TOKEN });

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

// ============================================
// Startup
// ============================================

async function startServer() {
  // Sync workspace repo first (clone or pull) - but don't block on failure
  try {
    await syncWorkspaceRepo();
  } catch (e) {
    console.warn('Workspace sync failed (continuing anyway):', e.message);
  }

  const { DBT_PROJECT_ROOT } = getMetricsState();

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
    secrets.loadGoogleClientSecret(),
    secrets.loadSlackSecrets(),
    secrets.loadOpenAiSecret()
  ]).then(() => {
    // Initialize OAuth client if secret was loaded
    if (secrets.googleClientSecret) {
      secrets.initializeOAuthClient();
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
