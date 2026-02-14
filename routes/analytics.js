const path = require('path');
const fs = require('fs').promises;
const { BigQuery } = require('@google-cloud/bigquery');
const {
  getConfig, isExcludedAnalyticsUser,
  ANALYTICS_DIR, ANALYTICS_EVENTS_FILE,
  ensurePmOsDir, GCP_PROJECT
} = require('../lib/shared');
const { sanitizeError } = require('../middleware/security');

// BigQuery analytics configuration
// Analytics always uses pm-os-shared (shared across all teams), not team-specific GCP_PROJECT
const ANALYTICS_BQ_PROJECT = 'pm-os-shared';
const ANALYTICS_BQ_DATASET = 'pm_os_analytics';
const ANALYTICS_BQ_TABLE = 'events';
let bigqueryClient = null;

// Analytics event buffer for batching writes
let analyticsEventBuffer = [];
let analyticsFlushTimeout = null;
const ANALYTICS_FLUSH_INTERVAL = 5000; // 5 seconds

// Analytics directory and data helpers
async function ensureAnalyticsDir() {
  try {
    await fs.mkdir(ANALYTICS_DIR, { recursive: true });
  } catch (e) {
    // Directory already exists
  }
}

async function loadAnalyticsEvents() {
  try {
    await ensureAnalyticsDir();
    const content = await fs.readFile(ANALYTICS_EVENTS_FILE, 'utf-8');
    return JSON.parse(content);
  } catch (e) {
    return { events: [] };
  }
}

async function saveAnalyticsEvents(data) {
  await ensureAnalyticsDir();
  await fs.writeFile(ANALYTICS_EVENTS_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

async function appendAnalyticsEvents(newEvents) {
  const data = await loadAnalyticsEvents();
  data.events.push(...newEvents);
  // Keep only last 30 days of events to prevent unbounded growth
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  data.events = data.events.filter(e => e.timestamp > cutoff);
  await saveAnalyticsEvents(data);
}

async function streamEventsToBigQuery(events) {
  try {
    if (!bigqueryClient) {
      bigqueryClient = new BigQuery({ projectId: ANALYTICS_BQ_PROJECT });
    }

    const rows = events.map(e => ({
      id: e.id,
      type: e.type,
      action: e.action,
      target: e.target,
      metadata: JSON.stringify(e.metadata || {}),
      user: e.user,
      session_id: e.sessionId,
      timestamp: new Date(e.timestamp).toISOString(),
      date: e.date
    }));

    await bigqueryClient
      .dataset(ANALYTICS_BQ_DATASET)
      .table(ANALYTICS_BQ_TABLE)
      .insert(rows);

    console.log(`Streamed ${rows.length} events to BigQuery`);
  } catch (error) {
    // Log but don't throw - BigQuery failures shouldn't block local storage
    console.error('Failed to stream to BigQuery:', error.message);
  }
}

async function queryAnalyticsFromBigQuery(query, params = {}) {
  try {
    if (!bigqueryClient) {
      bigqueryClient = new BigQuery({ projectId: ANALYTICS_BQ_PROJECT });
    }

    const options = {
      query: query,
      params: params,
      location: 'EU',
      maximumBytesBilled: '1000000000', // 1GB limit for analytics queries
      timeoutMs: 30000  // 30 second timeout
    };

    const [rows] = await bigqueryClient.query(options);
    return { success: true, rows };
  } catch (error) {
    console.error('BigQuery analytics query failed:', error.message);
    return { success: false, error: error.message };
  }
}

function flushAnalyticsBuffer() {
  if (analyticsEventBuffer.length === 0) return;
  const eventsToFlush = [...analyticsEventBuffer];
  analyticsEventBuffer = [];

  // Write to local JSON (existing behavior)
  appendAnalyticsEvents(eventsToFlush).catch(e => {
    console.error('Failed to flush analytics events:', e);
  });

  // Stream to BigQuery (new behavior)
  streamEventsToBigQuery(eventsToFlush);
}

function scheduleAnalyticsFlush() {
  if (analyticsFlushTimeout) return;
  analyticsFlushTimeout = setTimeout(() => {
    analyticsFlushTimeout = null;
    flushAnalyticsBuffer();
  }, ANALYTICS_FLUSH_INTERVAL);
}

function bufferAnalyticsEvent(event) {
  analyticsEventBuffer.push(event);
  scheduleAnalyticsFlush();
}

function registerRoutes(app) {

  // ============================================
  // Analytics API
  // ============================================

  // Record a single analytics event
  app.post('/api/analytics/event', async (req, res) => {
    try {
      const { type, action, target, metadata, sessionId } = req.body;
      const user = req.user || 'anonymous';

      // Skip excluded users
      if (await isExcludedAnalyticsUser(user)) {
        return res.json({ success: true, id: 'skipped', excluded: true });
      }

      const event = {
        id: Date.now().toString(36) + Math.random().toString(36).substr(2, 5),
        type: type || 'custom',
        action: action || 'unknown',
        target: target || '',
        metadata: metadata || {},
        user,
        sessionId: sessionId || null,
        timestamp: Date.now(),
        date: new Date().toISOString().split('T')[0]
      };

      bufferAnalyticsEvent(event);
      res.json({ success: true, id: event.id });
    } catch (e) {
      console.error('Error recording analytics event:', e);
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // Record batch of analytics events
  app.post('/api/analytics/events', async (req, res) => {
    try {
      const events = req.body?.events || [];
      const user = req.user || 'anonymous';

      // Skip excluded users
      if (await isExcludedAnalyticsUser(user)) {
        return res.json({ success: true, count: 0, excluded: true });
      }

      if (!Array.isArray(events)) {
        // Silently ignore, don't fail
        return res.json({ success: true, count: 0 });
      }

      try {
        const processedEvents = events.map(e => ({
          id: Date.now().toString(36) + Math.random().toString(36).substr(2, 5),
          type: e.type || 'custom',
          action: e.action || 'unknown',
          target: e.target || '',
          metadata: e.metadata || {},
          user: e.user || user,
          sessionId: e.sessionId || null,
          timestamp: e.timestamp || Date.now(),
          date: e.date || new Date().toISOString().split('T')[0]
        }));

        processedEvents.forEach(e => bufferAnalyticsEvent(e));
        res.json({ success: true, count: processedEvents.length });
      } catch (mapErr) {
        console.error('Error processing analytics events:', mapErr);
        res.json({ success: true, count: 0 }); // Still return 200 to not break client
      }
    } catch (e) {
      console.error('Error in analytics events endpoint:', e);
      // Always return 200 to avoid blocking the client
      res.json({ success: true, count: 0 });
    }
  });

  // Session tracking
  app.post('/api/analytics/session', async (req, res) => {
    try {
      const { action, sessionId } = req.body || {};
      const user = req.user || 'anonymous';

      // Skip excluded users
      if (await isExcludedAnalyticsUser(user)) {
        return res.json({ success: true, excluded: true });
      }

      if (!action || !['start', 'heartbeat', 'end'].includes(action)) {
        // Silently accept, don't fail
        return res.json({ success: true });
      }

      try {
        const event = {
          id: Date.now().toString(36) + Math.random().toString(36).substr(2, 5),
          type: 'session',
          action,
          target: sessionId || '',
          metadata: {},
          user,
          sessionId,
          timestamp: Date.now(),
          date: new Date().toISOString().split('T')[0]
        };

        bufferAnalyticsEvent(event);
        res.json({ success: true });
      } catch (bufferErr) {
        console.error('Error buffering session event:', bufferErr);
        res.json({ success: true }); // Still return 200
      }
    } catch (e) {
      console.error('Error in analytics session endpoint:', e);
      // Always return 200 to avoid blocking the client
      res.json({ success: true });
    }
  });

  // Get analytics summary
  app.get('/api/analytics/summary', async (req, res) => {
    try {
      const days = parseInt(req.query.days) || 7;

      // Flush buffer first to include recent events
      flushAnalyticsBuffer();
      await new Promise(resolve => setTimeout(resolve, 100));

      // Try BigQuery first
      const query = `
        SELECT
          COUNT(CASE WHEN type = 'page_view' THEN 1 END) as page_views,
          COUNT(CASE WHEN type IN ('feature_usage', 'click') THEN 1 END) as interactions,
          COUNT(CASE WHEN type = 'api_call' THEN 1 END) as api_calls,
          COUNT(DISTINCT user) as unique_users,
          COUNT(CASE WHEN type = 'session' AND action = 'start' THEN 1 END) as sessions,
          AVG(CASE WHEN type = 'api_call' THEN CAST(JSON_EXTRACT_SCALAR(metadata, '$.duration') AS FLOAT64) END) as avg_latency,
          COUNTIF(type = 'api_call' AND CAST(JSON_EXTRACT_SCALAR(metadata, '$.statusCode') AS INT64) >= 400) as error_count
        FROM \`${ANALYTICS_BQ_PROJECT}.${ANALYTICS_BQ_DATASET}.${ANALYTICS_BQ_TABLE}\`
        WHERE TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY) <= timestamp
          AND user NOT IN ('anonymous', 'demo-user', 'testuser')
          AND NOT STARTS_WITH(user, 'test')
      `;

      const result = await queryAnalyticsFromBigQuery(query, { days });

      if (result.success && result.rows.length > 0) {
        const row = result.rows[0];
        res.json({
          days,
          pageViews: parseInt(row.page_views) || 0,
          interactions: parseInt(row.interactions) || 0,
          apiCalls: parseInt(row.api_calls) || 0,
          uniqueUsers: parseInt(row.unique_users) || 0,
          sessions: parseInt(row.sessions) || 0,
          avgLatency: Math.round(parseFloat(row.avg_latency) || 0),
          errorRate: parseInt(row.api_calls) > 0
            ? ((parseInt(row.error_count) / parseInt(row.api_calls)) * 100).toFixed(1)
            : 0
        });
      } else {
        // Fallback to local JSON
        console.log('Falling back to local analytics data for summary');
        const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
        const data = await loadAnalyticsEvents();
        const events = data.events.filter(e => e.timestamp >= cutoff);

        // Calculate summary stats
        const pageViews = events.filter(e => e.type === 'page_view').length;
        const interactions = events.filter(e => e.type === 'feature_usage' || e.type === 'click').length;
        const apiCalls = events.filter(e => e.type === 'api_call').length;
        const uniqueUsers = new Set(events.map(e => e.user)).size;
        const sessions = events.filter(e => e.type === 'session' && e.action === 'start').length;

        // API stats
        const apiEvents = events.filter(e => e.type === 'api_call');
        const avgLatency = apiEvents.length > 0
          ? Math.round(apiEvents.reduce((sum, e) => sum + (e.metadata?.duration || 0), 0) / apiEvents.length)
          : 0;
        const errorCount = apiEvents.filter(e => (e.metadata?.statusCode || 200) >= 400).length;

        res.json({
          days,
          pageViews,
          interactions,
          apiCalls,
          uniqueUsers,
          sessions,
          avgLatency,
          errorRate: apiCalls > 0 ? ((errorCount / apiCalls) * 100).toFixed(1) : 0
        });
      }
    } catch (e) {
      console.error('Error getting analytics summary:', e);
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // Get page view breakdown
  app.get('/api/analytics/pageviews', async (req, res) => {
    try {
      const days = parseInt(req.query.days) || 7;

      // Try BigQuery first
      const query = `
        WITH page_views AS (
          SELECT
            DATE(timestamp) as date,
            target as page
          FROM \`${ANALYTICS_BQ_PROJECT}.${ANALYTICS_BQ_DATASET}.${ANALYTICS_BQ_TABLE}\`
          WHERE type = 'page_view'
            AND TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY) <= timestamp
            AND user NOT IN ('anonymous', 'demo-user', 'testuser')
            AND NOT STARTS_WITH(user, 'test')
        ),
        by_date AS (
          SELECT date, COUNT(*) as count
          FROM page_views
          GROUP BY date
          ORDER BY date
        ),
        by_page AS (
          SELECT page, COUNT(*) as count
          FROM page_views
          GROUP BY page
          ORDER BY count DESC
          LIMIT 10
        )
        SELECT 'date' as type, CAST(date AS STRING) as key, count
        FROM by_date
        UNION ALL
        SELECT 'page' as type, page as key, count
        FROM by_page
      `;

      const result = await queryAnalyticsFromBigQuery(query, { days });

      if (result.success) {
        const byDate = result.rows
          .filter(r => r.type === 'date')
          .map(r => ({ date: r.key, count: parseInt(r.count) }));
        const byPage = result.rows
          .filter(r => r.type === 'page')
          .map(r => ({ page: r.key, count: parseInt(r.count) }));
        res.json({ byDate, byPage });
      } else {
        // Fallback to local JSON
        console.log('Falling back to local analytics data for pageviews');
        const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
        const data = await loadAnalyticsEvents();
        const pageViews = data.events.filter(e => e.type === 'page_view' && e.timestamp >= cutoff);

        // Group by date
        const byDate = {};
        pageViews.forEach(e => {
          const date = e.date || new Date(e.timestamp).toISOString().split('T')[0];
          byDate[date] = (byDate[date] || 0) + 1;
        });

        // Group by page
        const byPage = {};
        pageViews.forEach(e => {
          const page = e.target || 'unknown';
          byPage[page] = (byPage[page] || 0) + 1;
        });

        // Sort by date
        const dateData = Object.entries(byDate)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([date, count]) => ({ date, count }));

        // Sort pages by count (descending)
        const pageData = Object.entries(byPage)
          .sort(([, a], [, b]) => b - a)
          .slice(0, 10)
          .map(([page, count]) => ({ page, count }));

        res.json({ byDate: dateData, byPage: pageData });
      }
    } catch (e) {
      console.error('Error getting pageviews:', e);
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // Get API performance stats
  app.get('/api/analytics/api-performance', async (req, res) => {
    try {
      const days = parseInt(req.query.days) || 7;

      // Try BigQuery first
      const query = `
        WITH api_calls AS (
          SELECT
            target as endpoint,
            CAST(JSON_EXTRACT_SCALAR(metadata, '$.duration') AS FLOAT64) as duration,
            CAST(JSON_EXTRACT_SCALAR(metadata, '$.statusCode') AS INT64) as status_code
          FROM \`${ANALYTICS_BQ_PROJECT}.${ANALYTICS_BQ_DATASET}.${ANALYTICS_BQ_TABLE}\`
          WHERE type = 'api_call'
            AND TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY) <= timestamp
            AND user NOT IN ('anonymous', 'demo-user', 'testuser')
            AND NOT STARTS_WITH(user, 'test')
        )
        SELECT
          endpoint,
          COUNT(*) as count,
          ROUND(AVG(duration)) as avg_latency,
          ROUND(APPROX_QUANTILES(duration, 100)[OFFSET(95)]) as p95_latency,
          ROUND(COUNTIF(status_code >= 400) * 100.0 / COUNT(*), 1) as error_rate
        FROM api_calls
        WHERE endpoint IS NOT NULL
        GROUP BY endpoint
        ORDER BY count DESC
        LIMIT 20
      `;

      const result = await queryAnalyticsFromBigQuery(query, { days });

      if (result.success) {
        const endpoints = result.rows.map(r => ({
          endpoint: r.endpoint,
          count: parseInt(r.count),
          avgLatency: Math.round(parseFloat(r.avg_latency) || 0),
          p95Latency: Math.round(parseFloat(r.p95_latency) || 0),
          errorRate: (parseFloat(r.error_rate) || 0).toFixed(1)
        }));
        res.json({ endpoints });
      } else {
        // Fallback to local JSON
        console.log('Falling back to local analytics data for API performance');
        const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
        const data = await loadAnalyticsEvents();
        const apiCalls = data.events.filter(e => e.type === 'api_call' && e.timestamp >= cutoff);

        // Group by endpoint
        const byEndpoint = {};
        apiCalls.forEach(e => {
          const endpoint = e.target || 'unknown';
          if (!byEndpoint[endpoint]) {
            byEndpoint[endpoint] = { durations: [], errors: 0, count: 0 };
          }
          byEndpoint[endpoint].count++;
          byEndpoint[endpoint].durations.push(e.metadata?.duration || 0);
          if ((e.metadata?.statusCode || 200) >= 400) {
            byEndpoint[endpoint].errors++;
          }
        });

        // Calculate stats per endpoint
        const endpoints = Object.entries(byEndpoint)
          .map(([endpoint, stats]) => {
            const durations = stats.durations.sort((a, b) => a - b);
            const avg = Math.round(durations.reduce((a, b) => a + b, 0) / durations.length);
            const p95Index = Math.floor(durations.length * 0.95);
            const p95 = durations[p95Index] || avg;

            return {
              endpoint,
              count: stats.count,
              avgLatency: avg,
              p95Latency: p95,
              errorRate: ((stats.errors / stats.count) * 100).toFixed(1)
            };
          })
          .sort((a, b) => b.count - a.count)
          .slice(0, 20);

        res.json({ endpoints });
      }
    } catch (e) {
      console.error('Error getting API performance:', e);
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // Get feature usage stats
  app.get('/api/analytics/features', async (req, res) => {
    try {
      const days = parseInt(req.query.days) || 7;

      // Try BigQuery first
      const query = `
        SELECT
          target as feature,
          COUNT(*) as count
        FROM \`${ANALYTICS_BQ_PROJECT}.${ANALYTICS_BQ_DATASET}.${ANALYTICS_BQ_TABLE}\`
        WHERE type IN ('feature_usage', 'click')
          AND TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY) <= timestamp
          AND user NOT IN ('anonymous', 'demo-user', 'testuser')
          AND NOT STARTS_WITH(user, 'test')
        GROUP BY target
        ORDER BY count DESC
        LIMIT 15
      `;

      const result = await queryAnalyticsFromBigQuery(query, { days });

      if (result.success) {
        const features = result.rows.map(r => ({
          feature: r.feature || 'unknown',
          count: parseInt(r.count)
        }));
        res.json({ features });
      } else {
        // Fallback to local JSON
        console.log('Falling back to local analytics data for features');
        const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
        const data = await loadAnalyticsEvents();
        const featureEvents = data.events.filter(e =>
          (e.type === 'feature_usage' || e.type === 'click') && e.timestamp >= cutoff
        );

        // Group by feature name
        const byFeature = {};
        featureEvents.forEach(e => {
          const feature = e.target || 'unknown';
          byFeature[feature] = (byFeature[feature] || 0) + 1;
        });

        // Sort by count (descending)
        const features = Object.entries(byFeature)
          .sort(([, a], [, b]) => b - a)
          .slice(0, 15)
          .map(([feature, count]) => ({ feature, count }));

        res.json({ features });
      }
    } catch (e) {
      console.error('Error getting feature usage:', e);
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

}

module.exports = { registerRoutes, bufferAnalyticsEvent };
