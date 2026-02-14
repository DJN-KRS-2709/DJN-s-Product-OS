// Metrics & dbt Semantic Layer routes
const path = require('path');
const fs = require('fs').promises;
const { BigQuery } = require('@google-cloud/bigquery');
const {
  getConfig, ensurePmOsDir, METRICS_PRODUCTS_FILE, GCP_PROJECT
} = require('../lib/shared');
const { requireAuth, sanitizeError } = require('../middleware/security');
const { rateLimiters } = require('../middleware/rateLimit');

// dbt project configuration: use DBT_PROJECT_ROOT to override, otherwise clone from Git
const DBT_PROJECT_ROOT = process.env.DBT_PROJECT_ROOT || path.join(__dirname, '..', 'dbt-project-data');
const DBT_METRICS_PATH = 'metric-manager-ui/public/data/metrics.json';

// Cache for dbt catalog
let dbtCatalogCache = null;
let dbtCatalogCacheTime = 0;
const DBT_CACHE_TTL = 5 * 60 * 1000; // 5 minutes

// Track dbt sync status
let dbtSyncInProgress = false;
let dbtLastSyncTime = 0;
let dbtLastSyncError = null;

// Sync dbt project repo on startup (clone if missing, pull if exists)
async function syncDbtRepo() {
  // If DBT_PROJECT_ROOT is explicitly set, use that directly (no sync)
  if (process.env.DBT_PROJECT_ROOT) {
    console.log(`Using dbt project: ${process.env.DBT_PROJECT_ROOT}`);
    dbtLastSyncTime = Date.now();
    dbtLastSyncError = null;
    return;
  }

  if (dbtSyncInProgress) {
    console.log('dbt project sync already in progress, skipping...');
    return;
  }

  dbtSyncInProgress = true;
  dbtLastSyncError = null;

  const { execSync } = require('child_process');
  const dbtDir = path.join(__dirname, '..', 'dbt-project-data');

  try {
    try {
      await fs.access(path.join(dbtDir, '.git'));
      // Repo exists, pull latest
      console.log('Pulling latest dbt project...');
      execSync('git pull', { cwd: dbtDir, stdio: 'pipe' });
    } catch (error) {
      // .git doesn't exist or pull failed - remove directory if it exists and clone fresh
      try {
        await fs.rm(dbtDir, { recursive: true, force: true });
      } catch {
        // Directory doesn't exist, that's fine
      }
      console.log(`Cloning dbt repo: ${getConfig('dbtRepo')}`);
      execSync(`git clone ${getConfig('dbtRepo')} dbt-project-data`, {
        cwd: path.join(__dirname, '..'),
        stdio: 'pipe'
      });
    }
    console.log(`dbt project synced: ${dbtDir}`);
  } catch (error) {
    dbtLastSyncError = error.message;
    console.error('dbt project sync failed:', error.message);
    throw error;
  } finally {
    dbtSyncInProgress = false;
    dbtLastSyncTime = Date.now();
  }
}

// Load dbt catalog from local file
async function loadDbtCatalog(forceRefresh = false) {
  // Check cache (unless forcing refresh)
  if (!forceRefresh && dbtCatalogCache && Date.now() - dbtCatalogCacheTime < DBT_CACHE_TTL) {
    return dbtCatalogCache;
  }

  if (!DBT_PROJECT_ROOT) {
    // If we have cached data, return it even if dbt is not configured
    if (dbtCatalogCache) {
      console.log('dbt project not configured, using cached catalog');
      return dbtCatalogCache;
    }
    throw new Error('dbt project not configured. Set DBT_REPO or DBT_PROJECT_ROOT environment variable.');
  }

  const metricsPath = path.join(DBT_PROJECT_ROOT, DBT_METRICS_PATH);
  try {
    const content = await fs.readFile(metricsPath, 'utf-8');
    const catalog = JSON.parse(content);
    console.log('Loaded dbt catalog from:', metricsPath);

    dbtCatalogCache = catalog;
    dbtCatalogCacheTime = Date.now();
    return catalog;
  } catch (e) {
    // If we have cached data from before, return it instead of failing
    if (dbtCatalogCache) {
      console.warn(`Failed to load fresh dbt catalog (${e.message}), using cached version`);
      return dbtCatalogCache;
    }
    throw new Error(`Failed to load dbt catalog from ${metricsPath}: ${e.message}`);
  }
}

// Generate SQL from metric and semantic model definition
function generateDbtSql(metric, semanticModel, options = {}, catalog = null) {
  const {
    dimensions = [],
    timeGrain = 'month',
    dateRange = 'last_12_months',
    filters = []
  } = options;

  // Get the time dimension from semantic model defaults, resolving to the actual column expr
  const timeDimName = semanticModel.defaults?.agg_time_dimension || 'created_date';
  const timeDimDef = semanticModel.dimensions?.find(d => d.name === timeDimName);
  const timeDimension = timeDimDef?.expr || timeDimName;

  // Resolve the model name from ref() syntax
  let tableName = semanticModel.model || '';
  const refMatch = tableName.match(/ref\(['"](.+)['"]\)/);
  if (refMatch) {
    tableName = refMatch[1];
  }

  // Map aggregation types
  const aggMap = {
    'count': 'COUNT',
    'count_distinct': 'COUNT(DISTINCT',
    'sum': 'SUM',
    'avg': 'AVG',
    'min': 'MIN',
    'max': 'MAX'
  };

  // Helper to generate aggregation expression for a measure
  const getAggExpr = (measure) => {
    const aggFunc = aggMap[measure.agg] || 'COUNT';
    if (measure.agg === 'count_distinct') {
      return `COUNT(DISTINCT ${measure.expr})`;
    }
    return `${aggFunc}(${measure.expr})`;
  };

  // Map time grain to BigQuery functions
  const grainMap = {
    'day': `DATE(${timeDimension})`,
    'week': `DATE_TRUNC(${timeDimension}, WEEK)`,
    'month': `DATE_TRUNC(${timeDimension}, MONTH)`,
    'quarter': `DATE_TRUNC(${timeDimension}, QUARTER)`,
    'year': `DATE_TRUNC(${timeDimension}, YEAR)`
  };

  const periodExpr = grainMap[timeGrain] || grainMap['month'];

  // Map date range to WHERE clause
  const dateRangeMap = {
    'last_7_days': `${timeDimension} >= DATE_SUB(CURRENT_DATE(), INTERVAL 7 DAY)`,
    'last_30_days': `${timeDimension} >= DATE_SUB(CURRENT_DATE(), INTERVAL 30 DAY)`,
    'last_90_days': `${timeDimension} >= DATE_SUB(CURRENT_DATE(), INTERVAL 90 DAY)`,
    'last_12_months': `${timeDimension} >= DATE_SUB(CURRENT_DATE(), INTERVAL 12 MONTH)`,
    'last_24_months': `${timeDimension} >= DATE_SUB(CURRENT_DATE(), INTERVAL 24 MONTH)`,
    'ytd': `EXTRACT(YEAR FROM ${timeDimension}) = EXTRACT(YEAR FROM CURRENT_DATE())`,
    'all_time': '1=1'
  };

  let dateFilter;
  if (typeof dateRange === 'object' && dateRange !== null) {
    // Object form: { start, end } for custom date ranges
    const parts = [];
    if (dateRange.start) parts.push(`${timeDimension} >= '${dateRange.start}'`);
    if (dateRange.end) parts.push(`${timeDimension} <= '${dateRange.end}'`);
    dateFilter = parts.length > 0 ? parts.join(' AND ') : '1=1';
  } else {
    dateFilter = dateRangeMap[dateRange] || dateRangeMap['last_12_months'];
  }

  // Build SELECT clause
  const selectParts = [`  ${periodExpr} AS period`];

  // Add dimensions
  for (const dim of dimensions) {
    const dimDef = semanticModel.dimensions?.find(d => d.name === dim);
    if (dimDef) {
      selectParts.push(`  ${dim}`);
    }
  }

  // Handle derived metrics vs simple metrics
  if (metric.type === 'derived' && catalog) {
    // Derived metrics: get all referenced metrics and their measures
    const referencedMetrics = metric.type_params?.metrics || [];
    const measureAggregations = {};

    let crossModelWarning = false;
    for (const refMetric of referencedMetrics) {
      const refMetricDef = catalog.metrics?.find(m => m.name === refMetric.name);
      if (refMetricDef && refMetricDef.type === 'simple') {
        const measureName = refMetricDef.type_params?.measure;
        // First check the current semantic model
        let measure = semanticModel.measures?.find(m => m.name === measureName);
        if (!measure) {
          // Search across all semantic models for this measure
          for (const sm of catalog.semanticModels || []) {
            measure = sm.measures?.find(m => m.name === measureName);
            if (measure) {
              if (sm.name !== semanticModel.name) crossModelWarning = true;
              break;
            }
          }
        }
        if (measure) {
          measureAggregations[refMetric.name] = getAggExpr(measure);
        }
      }
    }
    if (crossModelWarning) {
      // Derived metric references measures from multiple tables - can't generate a single query
      throw new Error(`Derived metric '${metric.name}' references measures across multiple tables. Cross-model derived metrics are not yet supported.`);
    }

    // Build the derived expression by replacing metric names with their aggregations
    let derivedExpr = metric.type_params?.expr || '';
    for (const [metricName, aggExpr] of Object.entries(measureAggregations)) {
      derivedExpr = derivedExpr.replace(new RegExp(`\\b${metricName}\\b`, 'g'), aggExpr);
    }

    selectParts.push(`  ${derivedExpr} AS ${metric.name}`);
  } else {
    // Simple metrics: single measure
    const measureName = metric.type_params?.measure;
    if (!measureName) {
      throw new Error(`Metric ${metric.name} does not have a measure defined`);
    }

    const measure = semanticModel.measures?.find(m => m.name === measureName);
    if (!measure) {
      throw new Error(`Measure ${measureName} not found in semantic model ${semanticModel.name}`);
    }

    selectParts.push(`  ${getAggExpr(measure)} AS ${metric.name}`);
  }

  // Build WHERE clause
  const allowedOperators = ['=', '!=', '<', '>', '<=', '>=', 'LIKE', 'NOT LIKE', 'IN', 'NOT IN'];
  const whereParts = [dateFilter];
  for (const filter of filters) {
    if (filter.dimension && filter.value) {
      // Validate dimension is a known column
      const dimDef = semanticModel.dimensions?.find(d => d.name === filter.dimension);
      if (!dimDef) continue;
      // Validate operator
      const operator = allowedOperators.includes((filter.operator || '=').toUpperCase())
        ? filter.operator.toUpperCase()
        : '=';
      // Escape single quotes in value
      const safeValue = String(filter.value).replace(/'/g, "\\'");
      whereParts.push(`${filter.dimension} ${operator} '${safeValue}'`);
    }
  }

  // Build GROUP BY clause
  const groupByParts = ['1']; // period is always first
  for (let i = 0; i < dimensions.length; i++) {
    groupByParts.push(String(i + 2));
  }

  // Build ORDER BY clause
  const orderByParts = ['1']; // order by period
  for (let i = 0; i < dimensions.length; i++) {
    orderByParts.push(String(i + 2));
  }

  // Construct SQL
  const sql = `SELECT
${selectParts.join(',\n')}
FROM \`${getConfig('gcpProject')}.pm_metrics.${tableName}\`
WHERE ${whereParts.join('\n  AND ')}
GROUP BY ${groupByParts.join(', ')}
ORDER BY ${orderByParts.join(', ')}`;

  return sql;
}

// Find semantic model for a metric (handles both simple and derived)
function findSemanticModelForMetric(catalog, metricName) {
  const metric = catalog.metrics?.find(m => m.name === metricName);
  if (!metric) {
    return { metric: null, semanticModel: null };
  }

  // Simple metrics have a measure that maps to a semantic model
  if (metric.type === 'simple') {
    const measureName = metric.type_params?.measure;
    if (!measureName) {
      return { metric, semanticModel: null };
    }

    // Find the semantic model that contains this measure
    for (const sm of catalog.semanticModels || []) {
      if (sm.measures?.some(m => m.name === measureName)) {
        return { metric, semanticModel: sm };
      }
    }
    return { metric, semanticModel: null };
  }

  // Derived metrics reference other metrics - find the semantic model from referenced metrics
  if (metric.type === 'derived') {
    const referencedMetrics = metric.type_params?.metrics || [];
    if (referencedMetrics.length === 0) {
      return { metric, semanticModel: null };
    }

    // Get semantic model from first referenced metric
    const firstRef = referencedMetrics[0];
    const { semanticModel } = findSemanticModelForMetric(catalog, firstRef.name);
    return { metric, semanticModel };
  }

  return { metric, semanticModel: null };
}

// Register all metrics routes
function registerRoutes(app) {

  // ============================================
  // Metrics Products API
  // ============================================

  app.get('/api/metrics/products', async (req, res) => {
    try {
      await ensurePmOsDir();
      const content = await fs.readFile(METRICS_PRODUCTS_FILE, 'utf-8');
      res.json(JSON.parse(content));
    } catch (e) {
      // File doesn't exist yet, return empty state
      res.json({ products: [], activeProductId: null });
    }
  });

  app.post('/api/metrics/products', requireAuth, rateLimiters.fileOps, async (req, res) => {
    try {
      await ensurePmOsDir();
      await fs.writeFile(METRICS_PRODUCTS_FILE, JSON.stringify(req.body, null, 2), 'utf-8');
      res.json({ success: true });
    } catch (e) {
      console.error('Failed to save metrics products:', e);
      res.status(500).json({ error: e.message });
    }
  });

  // ============================================
  // Netsuite Gateway Metrics API
  // ============================================

  app.get('/api/metrics/netsuite-exports', async (req, res) => {
    try {
      const { execSync } = require('child_process');

      // Service account for Netsuite Gateway
      const SERVICE_ACCOUNT = getConfig('netsuiteServiceAccount') || 'test-netsuite-gateway@netsuite-gateway-prod.iam.gserviceaccount.com';
      const AUDIENCE = 'http://netsuite-gateway-core';

      // Get identity token via impersonation
      const getToken = () => {
        return execSync(
          `gcloud auth print-identity-token --impersonate-service-account="${SERVICE_ACCOUNT}" --audiences="${AUDIENCE}" 2>/dev/null`,
          { encoding: 'utf-8' }
        ).trim();
      };

      // Discover service endpoint
      const discoveryOutput = execSync(
        'dig +short SRV _grpc._tcp.netsuite-gateway-core.spotify.net 2>/dev/null',
        { encoding: 'utf-8' }
      );
      const parts = discoveryOutput.trim().split(/\s+/);
      const host = parts[3]?.replace(/\.$/, '') || 'netsuite-gateway-core.spotify.net';
      const port = parts[2] || '443';
      const endpoint = `${host}:${port}`;

      const allExports = [];
      let pageToken = '';
      const pageSize = 500;
      let page = 0;
      const maxPages = 20; // Safety limit

      while (page < maxPages) {
        page++;
        const token = getToken(); // Fresh token for each request

        const pageArg = pageToken ? `, "page_token": "${pageToken}"` : '';
        const grpcCmd = `grpcurl -H "authorization: Bearer ${token}" -d '{"page_size": ${pageSize}${pageArg}}' ${endpoint} spotify.netsuite.gateway.v1.NetsuiteGateway/ListExports 2>/dev/null`;

        try {
          const output = execSync(grpcCmd, { encoding: 'utf-8', maxBuffer: 50 * 1024 * 1024 });
          const data = JSON.parse(output);

          if (data.exports && data.exports.length > 0) {
            allExports.push(...data.exports);
          }

          if (!data.nextPageToken) {
            break;
          }
          pageToken = data.nextPageToken;
        } catch (e) {
          // If a page fails, break and return what we have
          console.error(`Page ${page} failed:`, e.message);
          break;
        }
      }

      res.json({ exports: allExports, count: allExports.length });
    } catch (error) {
      console.error('Netsuite exports error:', error);
      res.status(500).json({ error: sanitizeError(error) });
    }
  });

  // ============================================
  // BigQuery Query Execution API
  // ============================================

  app.post('/api/metrics/bigquery', requireAuth, rateLimiters.externalApi, async (req, res) => {
    try {
      const { query, project } = req.body;

      if (!query) {
        return res.status(400).json({ error: 'Query is required' });
      }

      const bigquery = new BigQuery({
        projectId: project || getConfig('gcpProject')
      });

      // Run the query with a timeout
      const options = {
        query: query,
        location: 'EU',
        maximumBytesBilled: '10000000000', // 10GB limit for safety
      };

      const [rows] = await bigquery.query(options);

      // Get column names from the first row
      const columns = rows.length > 0 ? Object.keys(rows[0]) : [];

      // Detect column types for chart suggestions
      const columnTypes = {};
      if (rows.length > 0) {
        for (const col of columns) {
          const sample = rows[0][col];
          if (typeof sample === 'number') {
            columnTypes[col] = 'number';
          } else if (sample instanceof Date || (typeof sample === 'string' && /^\d{4}-\d{2}-\d{2}/.test(sample))) {
            columnTypes[col] = 'date';
          } else {
            columnTypes[col] = 'string';
          }
        }
      }

      res.json({
        rows: rows.slice(0, 1000), // Limit to 1000 rows
        columns,
        columnTypes,
        totalRows: rows.length,
        truncated: rows.length > 1000
      });
    } catch (error) {
      console.error('BigQuery error:', error);
      res.status(500).json({ error: sanitizeError(error) });
    }
  });

  // ============================================================================
  // dbt Semantic Layer API
  // ============================================================================

  // GET /api/metrics/dbt/catalog - Load metrics catalog
  app.get('/api/metrics/dbt/catalog', async (req, res) => {
    try {
      const forceRefresh = req.query.refresh === 'true';
      const catalog = await loadDbtCatalog(forceRefresh);

      // Enrich metrics with their semantic model info
      const enrichedMetrics = (catalog.metrics || []).map(metric => {
        const { semanticModel } = findSemanticModelForMetric(catalog, metric.name);
        return {
          ...metric,
          semanticModelName: semanticModel?.name || null,
          dimensions: semanticModel?.dimensions || [],
          timeDimension: semanticModel?.defaults?.agg_time_dimension || null
        };
      });

      res.json({
        metrics: enrichedMetrics,
        semanticModels: catalog.semanticModels || [],
        models: catalog.models || [],
        cachedAt: new Date(dbtCatalogCacheTime).toISOString(),
        source: DBT_PROJECT_ROOT ? 'local' : 'github'
      });
    } catch (error) {
      console.error('dbt catalog error:', error);
      res.status(500).json({ error: sanitizeError(error) });
    }
  });

  // POST /api/metrics/dbt/query - Generate SQL without executing
  app.post('/api/metrics/dbt/query', requireAuth, rateLimiters.externalApi, async (req, res) => {
    try {
      const { metricName, dimensions, timeGrain, dateRange, filters } = req.body;

      if (!metricName) {
        return res.status(400).json({ error: 'metricName is required' });
      }

      const catalog = await loadDbtCatalog();
      const { metric, semanticModel } = findSemanticModelForMetric(catalog, metricName);

      if (!metric) {
        return res.status(404).json({ error: `Metric '${metricName}' not found` });
      }

      if (!semanticModel) {
        return res.status(400).json({ error: `No semantic model found for metric '${metricName}'` });
      }

      // Validate dimensions
      const validDimensions = semanticModel.dimensions?.map(d => d.name) || [];
      const invalidDimensions = (dimensions || []).filter(d => !validDimensions.includes(d));
      if (invalidDimensions.length > 0) {
        return res.status(400).json({
          error: `Invalid dimensions: ${invalidDimensions.join(', ')}. Valid options: ${validDimensions.join(', ')}`
        });
      }

      const sql = generateDbtSql(metric, semanticModel, {
        dimensions,
        timeGrain,
        dateRange,
        filters
      }, catalog);

      res.json({
        sql,
        metric: metric.name,
        semanticModel: semanticModel.name,
        dimensions: dimensions || [],
        timeGrain: timeGrain || 'month',
        dateRange: dateRange || 'last_12_months'
      });
    } catch (error) {
      console.error('dbt query generation error:', error);
      res.status(500).json({ error: sanitizeError(error) });
    }
  });

  // POST /api/metrics/dbt/execute - Generate and execute SQL
  app.post('/api/metrics/dbt/execute', requireAuth, rateLimiters.externalApi, async (req, res) => {
    try {
      const { metricName, dimensions, timeGrain, dateRange, filters } = req.body;

      if (!metricName) {
        return res.status(400).json({ error: 'metricName is required' });
      }

      const catalog = await loadDbtCatalog();
      const { metric, semanticModel } = findSemanticModelForMetric(catalog, metricName);

      if (!metric) {
        return res.status(404).json({ error: `Metric '${metricName}' not found` });
      }

      if (!semanticModel) {
        return res.status(400).json({ error: `No semantic model found for metric '${metricName}'` });
      }

      const sql = generateDbtSql(metric, semanticModel, {
        dimensions,
        timeGrain,
        dateRange,
        filters
      }, catalog);

      // Execute against BigQuery
      const bigquery = new BigQuery({
        projectId: getConfig('gcpProject')
      });

      const options = {
        query: sql,
        location: 'EU',
        maximumBytesBilled: '10000000000', // 10GB limit for safety
      };

      const [rows] = await bigquery.query(options);

      // Get column names from the first row
      const columns = rows.length > 0 ? Object.keys(rows[0]) : [];

      // Detect column types for chart suggestions
      const columnTypes = {};
      if (rows.length > 0) {
        for (const col of columns) {
          const sample = rows[0][col];
          if (typeof sample === 'number') {
            columnTypes[col] = 'number';
          } else if (sample instanceof Date || (typeof sample === 'string' && /^\d{4}-\d{2}-\d{2}/.test(sample))) {
            columnTypes[col] = 'date';
          } else {
            columnTypes[col] = 'string';
          }
        }
      }

      res.json({
        rows: rows.slice(0, 1000),
        columns,
        columnTypes,
        totalRows: rows.length,
        truncated: rows.length > 1000,
        sql,
        metric: metric.name,
        semanticModel: semanticModel.name
      });
    } catch (error) {
      console.error('dbt execute error:', error);
      res.status(500).json({ error: sanitizeError(error) });
    }
  });

  // GET /api/metrics/dbt/latest - Get metric value at a specific date or latest
  app.get('/api/metrics/dbt/latest', async (req, res) => {
    try {
      const { metricName, date } = req.query;

      if (!metricName) {
        return res.status(400).json({ error: 'metricName is required' });
      }

      const catalog = await loadDbtCatalog();
      const { metric, semanticModel } = findSemanticModelForMetric(catalog, metricName);

      if (!metric) {
        return res.status(404).json({ error: `Metric '${metricName}' not found` });
      }

      if (!semanticModel) {
        return res.status(400).json({ error: `No semantic model found for metric '${metricName}'` });
      }

      // If a date is provided, query up to that date; otherwise get all data
      const dateRange = date
        ? { start: null, end: date }
        : 'all_time';

      // Generate SQL to get the metric value (at specified date or latest)
      const sql = generateDbtSql(metric, semanticModel, {
        dimensions: [],
        timeGrain: 'day',
        dateRange,
        filters: []
      }, catalog);

      // Execute against BigQuery
      const bigquery = new BigQuery({
        projectId: getConfig('gcpProject')
      });

      const options = {
        query: sql,
        location: 'EU',
        maximumBytesBilled: '10000000000', // 10GB limit for safety
      };

      const [rows] = await bigquery.query(options);

      if (rows.length === 0) {
        return res.json({
          metricName,
          value: null,
          rows: rows,
          error: 'No data found for metric'
        });
      }

      // Extract the metric value from the last row (latest period)
      // The SQL aliases the metric column as the metric name
      const lastRow = rows[rows.length - 1];
      const value = lastRow[metricName] !== undefined
        ? lastRow[metricName]
        : Object.values(lastRow).find(v => typeof v === 'number');

      res.json({
        metricName,
        value,
        data: lastRow,
        sql
      });
    } catch (error) {
      console.error('dbt latest error:', error);
      res.status(500).json({ error: sanitizeError(error) });
    }
  });
}

function getMetricsState() {
  return {
    dbtSyncInProgress,
    dbtLastSyncTime,
    dbtLastSyncError,
    dbtCatalogCache,
    dbtCatalogCacheTime,
    DBT_CACHE_TTL,
    DBT_PROJECT_ROOT
  };
}

module.exports = { registerRoutes, syncDbtRepo, getMetricsState };
