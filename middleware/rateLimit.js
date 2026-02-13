// Simple in-memory rate limiter using token bucket algorithm
// Sufficient for single-user / small team deployment

class RateLimiter {
  constructor() {
    this.buckets = new Map(); // key -> { tokens, lastRefill, limit, windowMs }
  }

  /**
   * Check if a request is allowed under the rate limit.
   * @param {string} key - Unique key (e.g. userId:endpoint)
   * @param {number} limit - Max requests per window
   * @param {number} windowMs - Window duration in milliseconds
   * @returns {{ allowed: boolean, remaining: number, limit: number, resetMs: number }}
   */
  check(key, limit, windowMs) {
    const now = Date.now();
    let bucket = this.buckets.get(key);

    if (!bucket) {
      bucket = { tokens: limit - 1, lastRefill: now, limit, windowMs };
      this.buckets.set(key, bucket);
      return { allowed: true, remaining: limit - 1, limit, resetMs: windowMs };
    }

    // Refill tokens based on elapsed time
    const elapsed = now - bucket.lastRefill;
    const refillRate = limit / windowMs;
    const refill = Math.floor(elapsed * refillRate);

    if (refill > 0) {
      bucket.tokens = Math.min(limit, bucket.tokens + refill);
      bucket.lastRefill = now;
    }

    if (bucket.tokens > 0) {
      bucket.tokens--;
      return { allowed: true, remaining: bucket.tokens, limit, resetMs: windowMs - elapsed };
    }

    const resetMs = Math.ceil((1 - bucket.tokens) / refillRate);
    return { allowed: false, remaining: 0, limit, resetMs };
  }

  // Periodic cleanup of stale buckets (call on interval)
  cleanup(maxAgeMs = 300000) {
    const now = Date.now();
    for (const [key, bucket] of this.buckets) {
      if (now - bucket.lastRefill > maxAgeMs) {
        this.buckets.delete(key);
      }
    }
  }
}

const limiter = new RateLimiter();

// Cleanup stale buckets every 5 minutes
setInterval(() => limiter.cleanup(), 300000).unref();

/**
 * Create rate limit middleware for a specific category.
 * @param {string} category - Category name for bucketing
 * @param {number} limit - Max requests per window
 * @param {number} windowMs - Window in milliseconds
 */
function createRateLimitMiddleware(category, limit, windowMs) {
  return (req, res, next) => {
    const userId = req.user || req.query.user || req.headers['x-pm-user'] || req.ip || 'anonymous';
    const key = `${userId}:${category}`;
    const result = limiter.check(key, limit, windowMs);

    // Set standard rate limit headers
    res.set('RateLimit-Limit', String(result.limit));
    res.set('RateLimit-Remaining', String(result.remaining));
    res.set('RateLimit-Reset', String(Math.ceil(result.resetMs / 1000)));

    if (!result.allowed) {
      return res.status(429).json({
        error: 'Too many requests',
        retryAfter: Math.ceil(result.resetMs / 1000)
      });
    }

    next();
  };
}

// Pre-configured rate limiters for different endpoint categories
const rateLimiters = {
  fileOps: createRateLimitMiddleware('fileOps', 10, 60000),
  terminal: createRateLimitMiddleware('terminal', 5, 60000),
  externalApi: createRateLimitMiddleware('externalApi', 20, 60000),
  aiGeneration: createRateLimitMiddleware('aiGeneration', 10, 60000),
};

module.exports = { createRateLimitMiddleware, rateLimiters, limiter };
