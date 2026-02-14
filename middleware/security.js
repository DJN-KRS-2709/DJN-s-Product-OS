// Shared security middleware for route modules
// Extracted from server.js to be importable by route files

const isDev = process.env.NODE_ENV !== 'production';

function sanitizeUsername(input) {
  if (!input) return null;
  if (typeof input !== 'string') return null;
  // Allow alphanumeric, underscore, hyphen, dot, @ (email format), max 256 chars
  return input.match(/^[a-zA-Z0-9._@-]{1,256}$/) ? input : null;
}

// Require authentication for sensitive endpoints
function requireAuth(req, res, next) {
  if (!req.authenticated) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  next();
}

// Error sanitization - strips internal details in production
function sanitizeError(error) {
  const message = error.message || 'Internal server error';
  if (!isDev) {
    const cleaned = message
      .replace(/\/[^\s:]+\.(js|ts|json|mjs)/g, '[path]')
      .replace(/at\s+.+\(.+\)/g, '')
      .replace(/Error:\s*/g, '');
    return cleaned.length > 200 ? cleaned.slice(0, 200) + '...' : cleaned;
  }
  return message;
}

module.exports = { requireAuth, sanitizeError, sanitizeUsername, isDev };
