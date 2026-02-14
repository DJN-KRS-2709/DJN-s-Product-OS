// In-memory session management for SSO authentication
const crypto = require('crypto');

const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000; // 1 hour

// Session store: sessionId -> { username, email, name, picture, createdAt, expiresAt }
const sessions = new Map();

// Pending SSO auth store for Electron polling: nonce -> session data (once completed)
const pendingAuth = new Map();

function createSession(userData) {
  const sessionId = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const session = {
    username: userData.username,
    email: userData.email,
    name: userData.name,
    picture: userData.picture,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS
  };
  sessions.set(sessionId, session);
  return sessionId;
}

function getSession(sessionId) {
  if (!sessionId) return null;
  const session = sessions.get(sessionId);
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    sessions.delete(sessionId);
    return null;
  }
  return session;
}

function destroySession(sessionId) {
  sessions.delete(sessionId);
}

function setPendingAuth(nonce, sessionData) {
  pendingAuth.set(nonce, sessionData);
}

function getPendingAuth(nonce) {
  return pendingAuth.get(nonce) || null;
}

function clearPendingAuth(nonce) {
  pendingAuth.delete(nonce);
}

function cleanExpiredSessions() {
  const now = Date.now();
  for (const [id, session] of sessions) {
    if (now > session.expiresAt) {
      sessions.delete(id);
    }
  }
  // Clean pending auth older than 10 minutes
  for (const [nonce, data] of pendingAuth) {
    if (data.createdAt && now - data.createdAt > 10 * 60 * 1000) {
      pendingAuth.delete(nonce);
    }
  }
}

// Periodic cleanup
const cleanupInterval = setInterval(cleanExpiredSessions, CLEANUP_INTERVAL_MS);
cleanupInterval.unref();

module.exports = {
  createSession,
  getSession,
  destroySession,
  setPendingAuth,
  getPendingAuth,
  clearPendingAuth,
  cleanExpiredSessions
};
