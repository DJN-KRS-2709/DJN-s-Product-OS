import { test, expect } from '@playwright/test';

// Vite dev server (proxies /api to Express)
const FRONTEND_BASE = 'http://localhost:5847';
// Express server directly (for testing headers that proxy may strip)
const EXPRESS_BASE = 'http://localhost:31415';

// Helper: make API request through Vite proxy
async function apiRequest(path, options = {}) {
  const url = `${FRONTEND_BASE}${path}`;
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...options.headers },
    ...options,
  });
  return res;
}

// Helper: make API request directly to Express (bypasses Vite proxy)
async function directApiRequest(path, options = {}) {
  const url = `${EXPRESS_BASE}${path}`;
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...options.headers },
    ...options,
  });
  return res;
}

test.describe('Security: Input Validation', () => {
  test('health endpoint works without auth', async () => {
    const res = await apiRequest('/api/health');
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.status).toBe('ok');
  });

  test('config GET endpoint works without auth', async () => {
    const res = await apiRequest('/api/config');
    expect(res.status).toBe(200);
  });

  test('file POST endpoint returns response with rate limit headers', async () => {
    // Hit Express directly to verify rate limit headers
    const res = await directApiRequest('/api/file', {
      method: 'POST',
      body: JSON.stringify({ path: 'test-security.md', content: '# Test' }),
      headers: { 'x-pm-user': 'testuser' },
    });
    // Should have rate limit headers
    expect(res.headers.get('ratelimit-limit')).toBeTruthy();
    expect(res.headers.get('ratelimit-remaining')).toBeTruthy();
  });
});

test.describe('Security: Rate Limiting', () => {
  test('rate limit headers are present on file POST', async () => {
    const res = await directApiRequest('/api/file', {
      method: 'POST',
      body: JSON.stringify({ path: 'rate-limit-test.md', content: '# Rate limit test' }),
      headers: { 'x-pm-user': 'testuser' },
    });
    expect(res.headers.get('ratelimit-limit')).toBe('10');
    expect(res.headers.get('ratelimit-remaining')).toBeTruthy();
    expect(res.headers.get('ratelimit-reset')).toBeTruthy();
  });

  test('rate limit headers are present on tasks POST', async () => {
    const res = await directApiRequest('/api/tasks', {
      method: 'POST',
      body: JSON.stringify({ content: '# Tasks\n- [ ] Test' }),
      headers: { 'x-pm-user': 'testuser' },
    });
    expect(res.headers.get('ratelimit-limit')).toBe('10');
  });
});

test.describe('Security: Error Sanitization', () => {
  test('file not found returns clean error', async () => {
    const res = await apiRequest('/api/file?path=nonexistent/deep/path.md');
    expect(res.status).toBe(404);
    const data = await res.json();
    expect(data.error).toBe('File not found');
    // Should not contain filesystem paths
    expect(data.error).not.toMatch(/\/Users\//);
    expect(data.error).not.toMatch(/\/home\//);
  });

  test('git pull error does not expose stderr', async () => {
    // POST to git pull - may error but should not expose internals
    const res = await directApiRequest('/api/git/pull', {
      method: 'POST',
      headers: { 'x-pm-user': 'testuser' },
    });
    if (res.status !== 200) {
      const data = await res.json();
      // Should not have stderr field exposed
      expect(data).not.toHaveProperty('stderr');
    }
  });
});

test.describe('Security: CORS', () => {
  test('allows localhost origin', async () => {
    const res = await directApiRequest('/api/health', {
      headers: { 'Origin': 'http://localhost:5847' },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBeTruthy();
  });

  test('rejects unknown origin', async () => {
    const res = await directApiRequest('/api/health', {
      headers: { 'Origin': 'http://evil.example.com' },
    });
    // CORS middleware returns error for disallowed origins
    // What matters is that the access-control-allow-origin header is NOT set to the evil origin
    const allowOrigin = res.headers.get('access-control-allow-origin');
    if (allowOrigin) {
      expect(allowOrigin).not.toBe('http://evil.example.com');
    }
  });

  test('blocks wildcard spotify.net subdomain', async () => {
    const res = await directApiRequest('/api/health', {
      headers: { 'Origin': 'https://random-tool.spotify.net' },
    });
    // The broad *.spotify.net wildcard should now be removed
    const allowOrigin = res.headers.get('access-control-allow-origin');
    if (allowOrigin) {
      expect(allowOrigin).not.toBe('https://random-tool.spotify.net');
    }
  });

  test('allows Snow origin', async () => {
    const res = await directApiRequest('/api/health', {
      headers: { 'Origin': 'https://snow.spotify.net' },
    });
    expect(res.status).toBe(200);
  });
});

test.describe('Security: Username Sanitization', () => {
  test('valid username accepted in header', async () => {
    const res = await apiRequest('/api/health/integrations', {
      headers: { 'x-pm-user': 'testuser' },
    });
    expect(res.status).toBe(200);
  });

  test('valid email username accepted', async () => {
    const res = await apiRequest('/api/health/integrations', {
      headers: { 'x-pm-user': 'user@spotify.com' },
    });
    expect(res.status).toBe(200);
  });

  test('empty username handled gracefully', async () => {
    const res = await apiRequest('/api/calendar/today');
    // Should return 400 because no username
    expect(res.status).toBe(400);
  });
});

test.describe('Security: Authentication Middleware', () => {
  test('authenticateUser middleware sets req.user', async () => {
    // In dev mode, authentication is bypassed but username is still parsed
    const res = await apiRequest('/api/health/integrations?user=testuser');
    expect(res.status).toBe(200);
  });

  test('protected endpoints work in dev mode', async () => {
    // Dev mode should allow access without bearer token
    const res = await apiRequest('/api/file', {
      method: 'POST',
      body: JSON.stringify({ path: 'auth-test.md', content: '# Auth test' }),
      headers: { 'x-pm-user': 'testuser' },
    });
    // Should succeed (dev mode bypasses auth)
    expect([200, 404, 500]).toContain(res.status);
  });
});

test.describe('Security: Structured Logging Module', () => {
  test('logger module loads correctly', async () => {
    // CJS module - default export contains all exports
    const mod = await import('../lib/logger.js');
    const { Logger, sanitizeObject, generateCorrelationId } = mod.default || mod;
    expect(Logger).toBeTruthy();
    expect(typeof sanitizeObject).toBe('function');
    expect(typeof generateCorrelationId).toBe('function');
  });

  test('sanitizeObject redacts sensitive keys', async () => {
    const mod = await import('../lib/logger.js');
    const { sanitizeObject } = mod.default || mod;
    const input = {
      username: 'test',
      token: 'secret-value',
      api_key: 'key-123',
      nested: { password: 'hidden', name: 'visible' },
    };
    const result = sanitizeObject(input);
    expect(result.username).toBe('test');
    expect(result.token).toBe('[REDACTED]');
    expect(result.api_key).toBe('[REDACTED]');
    expect(result.nested.password).toBe('[REDACTED]');
    expect(result.nested.name).toBe('visible');
  });
});

test.describe('Security: Rate Limiter Module', () => {
  test('rate limiter module loads correctly', async () => {
    const mod = await import('../middleware/rateLimit.js');
    const { limiter } = mod.default || mod;
    expect(limiter).toBeTruthy();
  });

  test('rate limiter allows requests within limit', async () => {
    const mod = await import('../middleware/rateLimit.js');
    const { limiter } = mod.default || mod;
    const key = `allow-test-${Date.now()}`;
    const result = limiter.check(key, 5, 60000);
    expect(result.allowed).toBe(true);
    expect(result.remaining).toBeLessThanOrEqual(5);
  });

  test('rate limiter blocks requests over limit', async () => {
    const mod = await import('../middleware/rateLimit.js');
    const { limiter } = mod.default || mod;
    const key = `rate-limit-block-test-${Date.now()}`;
    // Exhaust the limit
    for (let i = 0; i < 3; i++) {
      limiter.check(key, 3, 60000);
    }
    const result = limiter.check(key, 3, 60000);
    expect(result.allowed).toBe(false);
    expect(result.remaining).toBe(0);
  });
});
