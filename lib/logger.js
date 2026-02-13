// Structured logging with sensitive parameter redaction

const SENSITIVE_KEYS = [
  'password', 'token', 'secret', 'api_key', 'apikey',
  'auth', 'authorization', 'credential', 'key', 'private',
  'access_token', 'refresh_token', 'client_secret'
];

const SENSITIVE_PATTERN = new RegExp(
  SENSITIVE_KEYS.map(k => k.replace(/_/g, '[_-]?')).join('|'),
  'i'
);

let correlationCounter = 0;

function generateCorrelationId() {
  return `${Date.now().toString(36)}-${(++correlationCounter).toString(36)}`;
}

function isSensitiveKey(key) {
  return SENSITIVE_PATTERN.test(key);
}

function sanitizeValue(key, value) {
  if (isSensitiveKey(key)) {
    if (typeof value === 'string' && value.length > 0) {
      return '[REDACTED]';
    }
    return '[REDACTED]';
  }
  return value;
}

function sanitizeObject(obj, depth = 0) {
  if (depth > 5 || obj === null || obj === undefined) return obj;
  if (typeof obj !== 'object') return obj;

  if (Array.isArray(obj)) {
    return obj.map(item => sanitizeObject(item, depth + 1));
  }

  const sanitized = {};
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value === 'object' && value !== null) {
      sanitized[key] = isSensitiveKey(key) ? '[REDACTED]' : sanitizeObject(value, depth + 1);
    } else {
      sanitized[key] = sanitizeValue(key, value);
    }
  }
  return sanitized;
}

class Logger {
  log(level, message, context = {}) {
    const sanitized = sanitizeObject(context);
    const logEntry = {
      timestamp: new Date().toISOString(),
      level,
      message,
      ...sanitized
    };

    if (context.correlationId) {
      logEntry.correlationId = context.correlationId;
    }

    const output = JSON.stringify(logEntry);
    if (level === 'error') {
      console.error(output);
    } else if (level === 'warn') {
      console.warn(output);
    } else {
      console.log(output);
    }
  }

  info(message, context = {}) {
    this.log('info', message, context);
  }

  warn(message, context = {}) {
    this.log('warn', message, context);
  }

  error(message, context = {}) {
    this.log('error', message, context);
  }

  // Create a child logger with preset context (e.g. correlationId)
  child(baseContext) {
    const parent = this;
    return {
      info: (msg, ctx = {}) => parent.info(msg, { ...baseContext, ...ctx }),
      warn: (msg, ctx = {}) => parent.warn(msg, { ...baseContext, ...ctx }),
      error: (msg, ctx = {}) => parent.error(msg, { ...baseContext, ...ctx }),
    };
  }
}

module.exports = { Logger: new Logger(), sanitizeObject, generateCorrelationId };
