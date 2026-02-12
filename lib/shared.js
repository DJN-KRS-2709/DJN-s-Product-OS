// Shared utilities and configuration for all routes
const path = require('path');
const fs = require('fs').promises;
const os = require('os');

// Configuration
const PORT = process.env.PORT || 31415;
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5847';
const BACKEND_URL = process.env.BACKEND_URL || `http://localhost:${PORT}`;

// Workspace configuration
const WORKSPACE_REPO = process.env.WORKSPACE_REPO;
const WORKSPACE_ROOT = WORKSPACE_REPO
  ? path.join(__dirname, '..', 'workspace-data')
  : process.env.WORKSPACE_ROOT;

// Google OAuth
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '789210833395-smp4r6e3e45kk03oqejdmset646kikqn.apps.googleusercontent.com';
const REDIRECT_URI = process.env.GOOGLE_REDIRECT_URI || `${BACKEND_URL}/api/auth/google/callback`;

// Slack OAuth
const SLACK_REDIRECT_URI = process.env.SLACK_REDIRECT_URI || `${BACKEND_URL}/api/auth/slack/callback`;

// OpenAI
const OPENAI_BASE_URL = 'https://api.openai.com/v1';

// Analytics exclusions
const ANALYTICS_EXCLUDED_USERS = ['anonymous', 'demo-user', 'testuser'];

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
  return path.join(__dirname, `..`, `.slack-tokens-${username}.json`);
}

async function isExcludedAnalyticsUser(user) {
  if (!user) return true;
  const lowerUser = user.toLowerCase();
  return ANALYTICS_EXCLUDED_USERS.some(excluded => lowerUser === excluded || lowerUser.startsWith('test'));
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
  ANALYTICS_EXCLUDED_USERS,

  // Helpers
  safePath,
  getFileContent,
  listDirectory,
  isDirectory,
  getTokensPath,
  getSlackTokensPath,
  isExcludedAnalyticsUser
};
