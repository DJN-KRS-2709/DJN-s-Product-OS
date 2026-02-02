// Credentials management for Electron
// Uses keytar for secure storage in macOS Keychain

const SERVICE_NAME = 'pm-os';

let keytar = null;

// Lazy load keytar (it requires native modules)
function getKeytar() {
  if (!keytar) {
    try {
      keytar = require('keytar');
    } catch (e) {
      console.warn('keytar not available, credentials will not be securely stored:', e.message);
      return null;
    }
  }
  return keytar;
}

// In-memory fallback for when keytar is unavailable
const memoryStore = new Map();

async function setCredential(key, value) {
  const kt = getKeytar();
  if (kt) {
    await kt.setPassword(SERVICE_NAME, key, value);
  } else {
    memoryStore.set(key, value);
  }
}

async function getCredential(key) {
  const kt = getKeytar();
  if (kt) {
    return await kt.getPassword(SERVICE_NAME, key);
  } else {
    return memoryStore.get(key) || null;
  }
}

async function deleteCredential(key) {
  const kt = getKeytar();
  if (kt) {
    await kt.deletePassword(SERVICE_NAME, key);
  } else {
    memoryStore.delete(key);
  }
}

async function getAllCredentials() {
  const kt = getKeytar();
  if (kt) {
    return await kt.findCredentials(SERVICE_NAME);
  } else {
    return Array.from(memoryStore.entries()).map(([account, password]) => ({
      account,
      password
    }));
  }
}

// Credential keys
const CREDENTIAL_KEYS = {
  JIRA_EMAIL: 'jira-email',
  JIRA_API_TOKEN: 'jira-api-token',
  GOOGLE_CLIENT_SECRET: 'google-client-secret',
  SLACK_USER_TOKEN: 'slack-user-token',
  SLACK_CLIENT_SECRET: 'slack-client-secret',
  OPENAI_API_KEY: 'openai-api-key'
};

module.exports = {
  setCredential,
  getCredential,
  deleteCredential,
  getAllCredentials,
  CREDENTIAL_KEYS
};
