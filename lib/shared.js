// Shared utilities and configuration for all routes
const path = require('path');
const fs = require('fs').promises;
const os = require('os');
const crypto = require('crypto');

// Configuration
const PORT = process.env.PORT || 31415;
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5847';
const BACKEND_URL = process.env.BACKEND_URL || `http://localhost:${PORT}`;

// Workspace configuration
const WORKSPACE_REPO = process.env.WORKSPACE_REPO;

function resolveWorkspaceRoot() {
  if (WORKSPACE_REPO) {
    return path.join(__dirname, '..', 'workspace-data');
  }
  if (process.env.WORKSPACE_ROOT) {
    return process.env.WORKSPACE_ROOT;
  }
  // Auto-detect: check ~/workspace for expected structure
  const candidate = path.join(os.homedir(), 'workspace');
  try {
    const stat = require('fs').statSync(path.join(candidate, 'domains'));
    if (stat.isDirectory()) {
      console.log(`Auto-detected workspace: ${candidate}`);
      return candidate;
    }
  } catch {
    // domains/ doesn't exist — not a valid workspace
  }
  return undefined;
}

const WORKSPACE_ROOT = resolveWorkspaceRoot();

// Google OAuth
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '789210833395-smp4r6e3e45kk03oqejdmset646kikqn.apps.googleusercontent.com';
const REDIRECT_URI = process.env.GOOGLE_REDIRECT_URI || `${BACKEND_URL}/api/auth/google/callback`;

// Slack OAuth
const SLACK_REDIRECT_URI = process.env.SLACK_REDIRECT_URI || `${BACKEND_URL.replace(/^http:/, 'https:')}/api/auth/slack/callback`;

// OpenAI
const OPENAI_BASE_URL = 'https://api.openai.com/v1';

// GCP
const GCP_PROJECT = process.env.GCP_PROJECT || 'pm-os-shared';

// Analytics exclusions
const ANALYTICS_EXCLUDED_USERS = ['anonymous', 'demo-user', 'testuser'];

// PM OS config directory - stored with the app, not the workspace
const PM_OS_DIR = path.join(__dirname, '..', '.pm-os');
const METRICS_PRODUCTS_FILE = path.join(PM_OS_DIR, 'metrics-products.json');
const SENT_MESSAGES_FILE = path.join(PM_OS_DIR, 'sent-messages.json');
const ANALYTICS_DIR = path.join(PM_OS_DIR, 'analytics');
const ANALYTICS_EVENTS_FILE = path.join(ANALYTICS_DIR, 'events.json');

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

function getConfigCache() {
  return configCache;
}

// Load config at startup
loadConfigFileSync();

// Capped Map helper to prevent unbounded growth
const MAX_MAP_SIZE = 1000;
function cappedSet(map, key, value) {
  if (map.size >= MAX_MAP_SIZE && !map.has(key)) {
    const firstKey = map.keys().next().value;
    map.delete(firstKey);
  }
  map.set(key, value);
}

// Path safety helper - prevents directory traversal
function safePath(root, userPath) {
  const cleanPath = userPath.replace(/^\/+/, '');
  const resolved = path.resolve(root, cleanPath);
  if (!resolved.startsWith(path.resolve(root))) {
    throw Object.assign(new Error('Access denied'), { status: 403 });
  }
  return resolved;
}

// File helpers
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

// Token management helpers
function getTokensPath(username) {
  if (!username) return null;
  const homeDir = process.env.HOME || process.env.USERPROFILE || os.homedir();
  const configDir = path.join(homeDir, '.pm-os');
  try {
    require('fs').mkdirSync(configDir, { recursive: true });
  } catch (e) {
    // Directory may already exist
  }
  return path.join(configDir, `google-tokens-${username}.json`);
}

function getSlackTokensPath(username) {
  if (!username) return null;
  return path.join(__dirname, '..', `.slack-tokens-${username}.json`);
}

function isExcludedAnalyticsUser(user) {
  if (!user) return true;
  const lowerUser = user.toLowerCase();
  return ANALYTICS_EXCLUDED_USERS.some(excluded => lowerUser === excluded || lowerUser.startsWith('test'));
}

// Ensure PM OS config directory exists
async function ensurePmOsDir() {
  try {
    await fs.mkdir(PM_OS_DIR, { recursive: true });
  } catch (e) {
    // Directory already exists
  }
}

// Content hashing for duplicate detection
function hashContent(text) {
  return crypto.createHash('md5').update(text.toLowerCase().trim()).digest('hex');
}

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

module.exports = {
  // Configuration
  PORT,
  FRONTEND_URL,
  BACKEND_URL,
  WORKSPACE_REPO,
  WORKSPACE_ROOT,
  GOOGLE_CLIENT_ID,
  REDIRECT_URI,
  SLACK_REDIRECT_URI,
  OPENAI_BASE_URL,
  GCP_PROJECT,
  ANALYTICS_EXCLUDED_USERS,

  // Config management
  CONFIG_SCHEMA,
  CONFIG_FILE,
  getConfig,
  isEnvOverridden,
  loadConfigFileSync,
  saveConfigFile,
  configCache,
  getConfigCache,

  // PM OS directories
  PM_OS_DIR,
  METRICS_PRODUCTS_FILE,
  SENT_MESSAGES_FILE,
  ANALYTICS_DIR,
  ANALYTICS_EVENTS_FILE,

  // Helpers
  safePath,
  getFileContent,
  listDirectory,
  isDirectory,
  getTokensPath,
  getSlackTokensPath,
  isExcludedAnalyticsUser,
  ensurePmOsDir,
  cappedSet,
  MAX_MAP_SIZE,
  hashContent,
  loadSentMessages,
  saveSentMessages,
  scheduleCommitAndPush
};
