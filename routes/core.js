const path = require('path');
const fs = require('fs').promises;
const matter = require('gray-matter');
const { exec } = require('child_process');
const { BigQuery } = require('@google-cloud/bigquery');
const {
  WORKSPACE_ROOT, FRONTEND_URL, BACKEND_URL, PORT,
  safePath, getFileContent, listDirectory, isDirectory,
  getConfig, isEnvOverridden, CONFIG_SCHEMA, saveConfigFile,
  getConfigCache,
  PM_OS_DIR, METRICS_PRODUCTS_FILE, ensurePmOsDir,
  scheduleCommitAndPush, GCP_PROJECT
} = require('../lib/shared');
const secrets = require('../lib/secrets');
const { requireAuth, sanitizeError } = require('../middleware/security');
const { rateLimiters } = require('../middleware/rateLimit');

// Structure cache (local to this module)
let structureCache = null;
let structureCacheTime = 0;
const STRUCTURE_CACHE_TTL = 5000; // 5 second TTL

function invalidateStructureCache() {
  structureCache = null;
  structureCacheTime = 0;
}

// Git sync - pull changes from remote every 30 seconds
const GIT_SYNC_INTERVAL = 30000; // 30 seconds
let lastGitPull = Date.now();

function gitPullWorkspace(broadcast) {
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

module.exports = function(app, { broadcast, getServerState }) {
  // Start git sync interval
  setInterval(() => gitPullWorkspace(broadcast), GIT_SYNC_INTERVAL);
  console.log(`Git sync enabled: pulling workspace changes every ${GIT_SYNC_INTERVAL / 1000}s`);

  // --- Manual git pull endpoint ---
  app.post('/api/git/pull', requireAuth, rateLimiters.fileOps, async (req, res) => {
    exec('git pull --ff-only', { cwd: WORKSPACE_ROOT }, (error, stdout, stderr) => {
      if (error) {
        return res.status(500).json({ error: sanitizeError(error) });
      }
      res.json({ success: true, output: stdout.trim() });
    });
  });

  // --- Git status endpoint ---
  app.get('/api/git/status', async (req, res) => {
    exec('git status --porcelain', { cwd: WORKSPACE_ROOT }, (error, stdout, stderr) => {
      if (error) {
        return res.status(500).json({ error: sanitizeError(error) });
      }
      const hasChanges = stdout.trim().length > 0;
      res.json({
        hasChanges,
        files: stdout.trim().split('\n').filter(Boolean),
        lastPull: lastGitPull
      });
    });
  });

  // --- Refresh endpoint - triggers UI refresh ---
  app.post('/api/refresh', requireAuth, rateLimiters.fileOps, async (req, res) => {
    try {
      broadcast('refresh', { timestamp: Date.now() });
      res.json({ success: true, message: 'Refresh triggered' });
    } catch (error) {
      res.status(500).json({ error: sanitizeError(error) });
    }
  });

  // --- Health check endpoint ---
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', mode: 'local' });
  });

  // --- Integrations health/diagnostics endpoint ---
  app.get('/api/health/integrations', async (req, res) => {
    const username = req.user;
    const integrations = {};

    const {
      secretManagerAvailable, secretManagerCooldownUntil,
      googleClientSecret, googleSecretLoadError,
      slackUserToken, slackClientId, slackClientSecret,
      slackAuthMode, openaiApiKey
    } = getServerState();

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
        secrets.loadTokens(username).catch(() => null),
        secrets.loadSlackTokens(username).catch(() => null),
        secrets.loadJiraToken(username).catch(() => null)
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

  // --- Integrations status - single endpoint returning real status of all connections (parallel) ---
  app.get('/api/integrations/status', async (req, res) => {
    const username = req.user;

    const {
      slackUserToken, slackAuthMode,
      queryGroove, getGrooveClient, getSecretManagerClient
    } = getServerState();

    const TIMEOUT = 5000;

    async function checkIntegration(meta, checkFn) {
      try {
        const result = await secrets.withTimeout(checkFn(), TIMEOUT);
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
          const client = username ? await secrets.getAuthenticatedClient(username) : null;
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
            const tokens = await secrets.loadSlackTokens(username);
            authenticated = !!tokens?.access_token;
          }
          return { status: authenticated ? 'connected' : 'disconnected', type: tokenAvailable ? 'API' : 'OAuth' };
        }
      ),
      checkIntegration(
        { id: 'jira', name: 'Jira', type: 'API', description: 'Post progress updates to epics and tickets, with AI-generated summaries of bet status and milestones', endpoint: getConfig('jiraBaseUrl').replace(/^https?:\/\//, ''), isAutoConfigured: false },
        async () => {
          const token = username ? await secrets.loadJiraToken(username) : null;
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

  // --- dbt metrics sync status endpoint ---
  app.get('/api/health/dbt-sync', (req, res) => {
    const {
      dbtSyncInProgress, dbtLastSyncTime, dbtLastSyncError,
      dbtCatalogCache, dbtCatalogCacheTime, DBT_CACHE_TTL
    } = getServerState();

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

  // --- Configuration management endpoints ---
  app.get('/api/config', (req, res) => {
    const configCache = getConfigCache();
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

  app.post('/api/config', requireAuth, rateLimiters.fileOps, require('express').json(), async (req, res) => {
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
      const configCache = getConfigCache();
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
      const { resetGrooveClient, resetSecretManagerClient } = getServerState();
      if (changed.includes('grooveServiceAccount')) {
        resetGrooveClient();
      }
      if (changed.includes('gcpProject')) {
        resetSecretManagerClient();
      }

      // Broadcast config change to SSE clients
      broadcast('configChange', { changed, timestamp: Date.now() });

      res.json({ success: true, changed, needsRestart, restartKeys });
    } catch (e) {
      console.error('Failed to save config:', e);
      res.status(500).json({ error: 'Failed to save configuration' });
    }
  });

  // --- Version check endpoint - reads pm-os-version.json from workspace ---
  app.get('/api/version-check', async (req, res) => {
    try {
      const packageJson = require('../package.json');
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
      res.status(500).json({ error: sanitizeError(error) });
    }
  });

  // --- Get workspace structure (with caching) ---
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
      res.status(500).json({ error: sanitizeError(error) });
    }
  });

  // --- Get file content ---
  app.get('/api/file', async (req, res) => {
    try {
      const content = await getFileContent(req.query.path);
      res.json({ content, path: req.query.path });
    } catch (error) {
      res.status(404).json({ error: 'File not found' });
    }
  });

  // --- Save file content ---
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

  // --- Get tasks ---
  app.get('/api/tasks', async (req, res) => {
    try {
      const content = await getFileContent('tasks.md');
      res.json({ content, path: '/tasks.md' });
    } catch (error) {
      res.status(404).json({ error: 'Tasks file not found' });
    }
  });

  // --- Save tasks ---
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

  // --- Get all bets with status (parallelized I/O) ---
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
                  // Extract from YAML frontmatter first, fall back to bold markdown patterns
                  const priorityVal = parsed.data.priority ?? content.match(/\*\*Priority:\*\*\s*(\d+)/)?.[1];
                  const ownerVal = parsed.data.owner ?? content.match(/\*\*Owner:\*\*\s*(\S+)/)?.[1];
                  const goalVal = parsed.data.goal ?? content.match(/\*\*Goal:\*\*\s*(\S+)/)?.[1];
                  if (priorityVal !== undefined && priorityVal !== null) bet.priority = Number(priorityVal);
                  if (ownerVal) bet.owner = ownerVal;
                  if (goalVal) {
                    bet.goalId = goalVal;
                    const goals = domainGoals[domain] || [];
                    const goal = goals.find(g => g.id === goalVal);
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
      res.status(500).json({ error: sanitizeError(error) });
    }
  });

  // --- Update bet priorities ---
  app.post('/api/bets/priorities', requireAuth, rateLimiters.fileOps, async (req, res) => {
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
      res.status(500).json({ error: sanitizeError(error) });
    }
  });

  // --- Get recently completed epics from Groove and Jira (shipped features) ---
  app.get('/api/recent-wins', async (req, res) => {
    try {
      const wins = [];

      const { queryGroove } = getServerState();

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
          const user = req.user;
          let jiraData = user ? await secrets.loadJiraToken(user) : null;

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
      res.status(500).json({ error: sanitizeError(error) });
    }
  });

  // --- Update bet goal link ---
  app.post('/api/bets/goal', requireAuth, rateLimiters.fileOps, async (req, res) => {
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
      res.status(500).json({ error: sanitizeError(error) });
    }
  });

  // --- Get contradictions ---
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
      res.status(500).json({ error: sanitizeError(error) });
    }
  });

  // --- Get folder contents ---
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

  // --- Get goals for a domain ---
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
      res.status(500).json({ error: sanitizeError(error) });
    }
  });

  // --- Save goals for a domain ---
  app.post('/api/domains/:domain/goals', requireAuth, rateLimiters.fileOps, async (req, res) => {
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
      res.status(500).json({ error: sanitizeError(error) });
    }
  });

  // Return invalidateStructureCache so server.js can call it from its file watcher
  return { invalidateStructureCache };
};
