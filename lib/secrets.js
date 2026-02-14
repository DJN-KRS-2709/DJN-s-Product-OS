// Secret management - Secret Manager client, credential loading, and token management
const path = require('path');
const fs = require('fs').promises;
const { SecretManagerServiceClient } = require('@google-cloud/secret-manager');
const { OAuth2Client } = require('google-auth-library');
const { WebClient } = require('@slack/web-api');
const { getConfig, getTokensPath, getSlackTokensPath, cappedSet } = require('./shared');

// Secret Manager configuration
let secretManagerClient = null;
let secretManagerAvailable = true;
let secretManagerCooldownUntil = 0;
const SECRET_MANAGER_COOLDOWN_MS = 30000;

function getSecretManagerClient() {
  if (!secretManagerAvailable) {
    if (Date.now() < secretManagerCooldownUntil) {
      return null;
    }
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

// --- Google OAuth secrets ---
let { GOOGLE_CLIENT_ID, REDIRECT_URI } = require('./shared');
let googleClientSecret = process.env.GOOGLE_CLIENT_SECRET || null;
let googleSecretLoadError = null;
const GOOGLE_SECRET_LOCAL_PATH = path.join(__dirname, '..', '.google-oauth-secret');

let oauth2Client = new OAuth2Client(GOOGLE_CLIENT_ID, googleClientSecret, REDIRECT_URI);

function initializeOAuthClient() {
  oauth2Client = new OAuth2Client(GOOGLE_CLIENT_ID, googleClientSecret, REDIRECT_URI);
}

function getOAuth2Client() {
  return oauth2Client;
}

async function loadGoogleClientId() {
  if (process.env.GOOGLE_CLIENT_ID) return; // env var takes precedence
  const client = getSecretManagerClient();
  if (!client) return;
  try {
    const secretName = `projects/${getConfig('gcpProject')}/secrets/google-oauth-client-id/versions/latest`;
    const result = await withTimeout(
      client.accessSecretVersion({ name: secretName }),
      8000
    );
    if (result) {
      const [version] = result;
      GOOGLE_CLIENT_ID = version.payload.data.toString('utf8');
      console.log('Loaded Google client ID from Secret Manager');
      initializeOAuthClient();
    }
  } catch (e) {
    console.log('Could not load Google client ID from Secret Manager:', e.message);
  }
}

async function loadGoogleClientSecret(forceRetry = false) {
  // Also load client ID from Secret Manager if not set via env
  await loadGoogleClientId();

  if (googleClientSecret) return googleClientSecret;

  if (forceRetry && !secretManagerAvailable) {
    console.log('Force retry: resetting Secret Manager cooldown');
    secretManagerAvailable = true;
  }

  const client = getSecretManagerClient();
  if (client) {
    try {
      const secretName = `projects/${getConfig('gcpProject')}/secrets/google-oauth-client-secret/versions/latest`;
      const result = await withTimeout(
        client.accessSecretVersion({ name: secretName }),
        8000
      );
      if (result) {
        const [version] = result;
        googleClientSecret = version.payload.data.toString('utf8');
        googleSecretLoadError = null;
        console.log('Loaded Google client secret from Secret Manager');
        try { await fs.writeFile(GOOGLE_SECRET_LOCAL_PATH, googleClientSecret, 'utf8'); } catch {}
        return googleClientSecret;
      }
    } catch (e) {
      googleSecretLoadError = `Secret Manager: ${e.message}`;
      console.log('Could not load Google client secret from Secret Manager:', e.message);
    }
  } else {
    googleSecretLoadError = 'Secret Manager client not available';
  }

  try {
    const localSecret = await fs.readFile(GOOGLE_SECRET_LOCAL_PATH, 'utf8');
    if (localSecret && localSecret.trim()) {
      googleClientSecret = localSecret.trim();
      googleSecretLoadError = null;
      console.log('Loaded Google client secret from local file');
      return googleClientSecret;
    }
  } catch (e) {
    // No local file
  }

  return null;
}

// --- Google token management ---
async function loadTokens(username) {
  const tokensPath = getTokensPath(username);
  if (!tokensPath) return null;
  try {
    const data = await fs.readFile(tokensPath, 'utf-8');
    return JSON.parse(data);
  } catch (e) {
    // Migration: check legacy locations
    const legacyPaths = [
      path.join(__dirname, '..', `.google-tokens-${username}.json`),
      path.join(__dirname, '..', '.google-tokens.json'),
    ];

    for (const legacyPath of legacyPaths) {
      try {
        const legacyData = await fs.readFile(legacyPath, 'utf-8');
        const tokens = JSON.parse(legacyData);
        await saveTokens(username, tokens);
        console.log(`Migrated tokens from ${legacyPath} to ${tokensPath}`);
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

  const client = new OAuth2Client(GOOGLE_CLIENT_ID, googleClientSecret, REDIRECT_URI);
  client.setCredentials(tokens);

  if (tokens.expiry_date && Date.now() >= tokens.expiry_date - 60000) {
    try {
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

// --- Slack secrets ---
let slackUserToken = process.env.SLACK_USER_TOKEN || null;
let slackClientId = process.env.SLACK_CLIENT_ID || null;
let slackClientSecret = process.env.SLACK_CLIENT_SECRET || null;

const slackAuthMode = new Map();

const SLACK_TOKEN_LOCAL_PATH = path.join(__dirname, '..', '.slack-bot-token');
const SLACK_CLIENT_ID_LOCAL_PATH = path.join(__dirname, '..', '.slack-client-id');
const SLACK_CLIENT_SECRET_LOCAL_PATH = path.join(__dirname, '..', '.slack-client-secret');

async function loadSlackSecrets(forceRetry = false) {
  if (forceRetry && !secretManagerAvailable) {
    console.log('Slack secrets: Force retry, resetting Secret Manager cooldown');
    secretManagerAvailable = true;
  }

  const client = getSecretManagerClient();

  // Load Slack Bot User Token (for token mode)
  if (!slackUserToken) {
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
          try { await fs.writeFile(SLACK_TOKEN_LOCAL_PATH, slackUserToken, 'utf8'); } catch {}
        }
      } catch (e) {
        if (e.code !== 5) console.log('Could not load Slack bot user token:', e.message);
      }
    }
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
    return new WebClient(slackUserToken);
  }

  const tokens = await loadSlackTokens(username);
  if (!tokens || !tokens.access_token) return null;
  return new WebClient(tokens.access_token);
}

function getSlackSecrets() {
  return { slackUserToken, slackClientId, slackClientSecret };
}

// --- OpenAI secret ---
let openaiApiKey = process.env.OPENAI_API_KEY || null;

async function loadOpenAiSecret() {
  if (openaiApiKey) return;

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

function getOpenAiApiKey() {
  return openaiApiKey;
}

// --- Jira token management ---
function getJiraSecretName(username) {
  return `projects/${getConfig('gcpProject')}/secrets/jira-token-${username}`;
}

async function loadJiraToken(username) {
  if (!username) return null;

  const parseTokenData = (raw) => {
    const trimmed = raw.trim();
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed.token) return { token: parsed.token.trim(), email: parsed.email ? parsed.email.trim() : null };
    } catch {}
    return { token: trimmed, email: null };
  };

  const client = getSecretManagerClient();
  if (client) {
    try {
      const secretName = `${getJiraSecretName(username)}/versions/latest`;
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
      if (e.code === 5) return null;
      console.log('Secret Manager error, trying local fallback:', e.message);
    }
  }

  const tokenPath = path.join(__dirname, '..', `.jira-token-${username}.json`);
  try {
    const data = await fs.readFile(tokenPath, 'utf8');
    return parseTokenData(data);
  } catch (e) {
    return null;
  }
}

async function saveJiraToken(username, token, email) {
  if (!username) return false;

  const payload = email ? JSON.stringify({ token, email }) : token;

  const client = getSecretManagerClient();
  if (client) {
    try {
      const secretName = getJiraSecretName(username);
      const parent = `projects/${getConfig('gcpProject')}`;

      try {
        await client.createSecret({
          parent,
          secretId: `jira-token-${username}`,
          secret: { replication: { automatic: {} } }
        });
      } catch (e) {
        if (e.code !== 6) throw e; // ALREADY_EXISTS is ok
      }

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

  const tokenPath = path.join(__dirname, '..', `.jira-token-${username}.json`);
  try {
    await fs.writeFile(tokenPath, JSON.stringify({ token, email }, null, 2));
    return true;
  } catch (e) {
    console.error('Error saving Jira token:', e);
    return false;
  }
}

async function deleteJiraToken(username) {
  if (!username) return;

  const client = getSecretManagerClient();
  if (client) {
    try {
      await client.deleteSecret({ name: getJiraSecretName(username) });
      console.log(`Deleted Jira token from Secret Manager for ${username}`);
      return;
    } catch (e) {
      if (e.code !== 5) console.log('Secret Manager delete error:', e.message);
    }
  }

  const tokenPath = path.join(__dirname, '..', `.jira-token-${username}.json`);
  try {
    await fs.unlink(tokenPath);
  } catch (e) {
    // File may not exist
  }
}

module.exports = {
  // Secret Manager
  getSecretManagerClient,
  withTimeout,
  get secretManagerAvailable() { return secretManagerAvailable; },
  get secretManagerCooldownUntil() { return secretManagerCooldownUntil; },

  // Google OAuth
  loadGoogleClientSecret,
  initializeOAuthClient,
  getOAuth2Client,
  get googleClientSecret() { return googleClientSecret; },
  get googleSecretLoadError() { return googleSecretLoadError; },

  // Google tokens
  loadTokens,
  saveTokens,
  clearTokens,
  getAuthenticatedClient,

  // Slack secrets
  loadSlackSecrets,
  getSlackSecrets,
  slackAuthMode,

  // Slack tokens
  loadSlackTokens,
  saveSlackTokens,
  clearSlackTokens,
  getSlackClient,

  // OpenAI
  loadOpenAiSecret,
  getOpenAiApiKey,

  // Jira
  loadJiraToken,
  saveJiraToken,
  deleteJiraToken
};
