import { useState, useEffect, useCallback } from 'react'
import { BarChart3, RefreshCw, AlertCircle, Loader2, Play, Table, TrendingUp, Target, ChevronDown, ChevronUp, ExternalLink } from 'lucide-react'
import { BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'

function MetricsPage() {
  const [catalog, setCatalog] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    loadCatalog()
  }, [])

  const loadCatalog = async () => {
    setLoading(true)
    setError(null)
    try {
      const response = await fetch('/api/metrics/dbt/catalog')
      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.error || 'Failed to load metrics')
      }
      setCatalog(data)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  if (loading) {
    return (
      <div className="metrics-page">
        <div className="metrics-loading">
          <Loader2 className="spin" size={24} />
          Loading metrics catalog...
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="metrics-page">
        <div className="metrics-error">
          <AlertCircle size={20} />
          {error}
          <button className="btn-small" onClick={loadCatalog}>Retry</button>
        </div>
      </div>
    )
  }

  const simpleMetrics = catalog?.metrics?.filter(m => m.type === 'simple') || []

  return (
    <div className="metrics-page">
      <div className="metrics-header">
        <div className="metrics-title">
          <BarChart3 size={24} />
          <h1>Metrics</h1>
        </div>
        <p className="metrics-subtitle">
          {simpleMetrics.length} metrics from{' '}
          <a
            href="https://ghe.spotify.net/jamals/pm-os-dbt"
            target="_blank"
            rel="noopener noreferrer"
            className="metrics-link"
          >
            dbt semantic layer
          </a>
        </p>
        <button className="metrics-refresh" onClick={loadCatalog}>
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>

      <div className="metrics-grid">
        {simpleMetrics.map(metric => (
          <MetricCard key={metric.name} metric={metric} />
        ))}
      </div>
    </div>
  )
}

function MetricCard({ metric }) {
  const [expanded, setExpanded] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [results, setResults] = useState(null)
  const [viewMode, setViewMode] = useState('line')

  // Config state
  const [selectedDimension, setSelectedDimension] = useState('')
  const [timeGrain, setTimeGrain] = useState('month')
  const [dateRange, setDateRange] = useState('last_12_months')

  const categoricalDimensions = metric.dimensions?.filter(d => d.type === 'categorical') || []

  const runQuery = async () => {
    setLoading(true)
    setError(null)

    try {
      const response = await fetch('/api/metrics/dbt/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          metricName: metric.name,
          dimensions: selectedDimension ? [selectedDimension] : [],
          timeGrain,
          dateRange,
          filters: []
        })
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || 'Query failed')
      }

      setResults(data)
      setExpanded(true)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  const renderChart = () => {
    if (!results || !results.rows?.length) return null

    // Normalize data - flatten BigQuery date objects
    const chartData = results.rows.slice(0, 100).map(row => {
      const normalized = { ...row }
      // Flatten period if it's an object
      if (normalized.period && typeof normalized.period === 'object' && normalized.period.value) {
        normalized.period = normalized.period.value
      }
      return normalized
    })
    const metricCol = metric.name
    const periodCol = 'period'

    if (viewMode === 'bar') {
      return (
        <ResponsiveContainer width="100%" height={250}>
          <BarChart data={chartData}>
            <CartesianGrid strokeDasharray="3 3" stroke="#333" />
            <XAxis
              dataKey={periodCol}
              tick={{ fill: '#999', fontSize: 11 }}
              tickFormatter={formatPeriod}
            />
            <YAxis tick={{ fill: '#999', fontSize: 11 }} />
            <Tooltip
              contentStyle={{ background: '#1a1a1a', border: '1px solid #333' }}
              labelFormatter={formatPeriod}
            />
            <Bar dataKey={metricCol} fill="#1db954" />
          </BarChart>
        </ResponsiveContainer>
      )
    }

    // Line chart (default)
    return (
      <ResponsiveContainer width="100%" height={250}>
        <LineChart data={chartData}>
          <CartesianGrid strokeDasharray="3 3" stroke="#333" />
          <XAxis
            dataKey={periodCol}
            tick={{ fill: '#999', fontSize: 11 }}
            tickFormatter={formatPeriod}
          />
          <YAxis tick={{ fill: '#999', fontSize: 11 }} />
          <Tooltip
            contentStyle={{ background: '#1a1a1a', border: '1px solid #333' }}
            labelFormatter={formatPeriod}
          />
          <Line
            type="monotone"
            dataKey={metricCol}
            stroke="#1db954"
            strokeWidth={2}
            dot={false}
          />
        </LineChart>
      </ResponsiveContainer>
    )
  }

  const renderTable = () => {
    if (!results || !results.rows?.length) return null

    return (
      <div className="results-table-container">
        <table className="results-table">
          <thead>
            <tr>
              {results.columns.map(col => (
                <th key={col}>{col}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {results.rows.slice(0, 50).map((row, i) => (
              <tr key={i}>
                {results.columns.map(col => (
                  <td key={col}>{formatValue(row[col])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }

  return (
    <div className={`metric-card ${expanded ? 'expanded' : ''}`}>
      <div className="metric-card-header" onClick={() => setExpanded(!expanded)}>
        <div className="metric-card-icon">
          <Target size={18} />
        </div>
        <div className="metric-card-info">
          <h3>{metric.label || metric.name}</h3>
          <p>{metric.description}</p>
        </div>
        <button className="metric-card-toggle">
          {expanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </button>
      </div>

      {expanded && (
        <div className="metric-card-body">
          <div className="metric-config">
            {categoricalDimensions.length > 0 && (
              <div className="config-field">
                <label>Group by</label>
                <select
                  value={selectedDimension}
                  onChange={e => setSelectedDimension(e.target.value)}
                >
                  <option value="">No grouping</option>
                  {categoricalDimensions.map(dim => (
                    <option key={dim.name} value={dim.name}>{dim.name}</option>
                  ))}
                </select>
              </div>
            )}
            <div className="config-field">
              <label>Time grain</label>
              <select value={timeGrain} onChange={e => setTimeGrain(e.target.value)}>
                <option value="day">Day</option>
                <option value="week">Week</option>
                <option value="month">Month</option>
                <option value="quarter">Quarter</option>
              </select>
            </div>
            <div className="config-field">
              <label>Date range</label>
              <select value={dateRange} onChange={e => setDateRange(e.target.value)}>
                <option value="last_30_days">Last 30 days</option>
                <option value="last_90_days">Last 90 days</option>
                <option value="last_12_months">Last 12 months</option>
                <option value="last_24_months">Last 24 months</option>
                <option value="all_time">All time</option>
              </select>
            </div>
            <button
              className="btn-run"
              onClick={runQuery}
              disabled={loading}
            >
              {loading ? <Loader2 size={14} className="spin" /> : <Play size={14} />}
              {loading ? 'Running...' : 'Run'}
            </button>
          </div>

          {error && (
            <div className="metric-error">
              <AlertCircle size={14} />
              {error}
            </div>
          )}

          {results && (
            <div className="metric-results">
              <div className="results-header">
                <span className="results-count">{results.totalRows} rows</span>
                <div className="view-toggle">
                  <button
                    className={viewMode === 'line' ? 'active' : ''}
                    onClick={() => setViewMode('line')}
                    title="Line Chart"
                  >
                    <TrendingUp size={14} />
                  </button>
                  <button
                    className={viewMode === 'bar' ? 'active' : ''}
                    onClick={() => setViewMode('bar')}
                    title="Bar Chart"
                  >
                    <BarChart3 size={14} />
                  </button>
                  <button
                    className={viewMode === 'table' ? 'active' : ''}
                    onClick={() => setViewMode('table')}
                    title="Table"
                  >
                    <Table size={14} />
                  </button>
                </div>
              </div>
              <div className="results-chart">
                {viewMode === 'table' ? renderTable() : renderChart()}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function formatPeriod(value) {
  if (!value) return ''
  // Handle BigQuery date objects
  if (typeof value === 'object' && value.value) {
    return value.value.substring(0, 10)
  }
  return String(value).substring(0, 10)
}

function formatValue(value) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'object' && value.value) {
    return value.value
  }
  if (typeof value === 'number') {
    return value.toLocaleString()
  }
  return String(value)
}

// Styles
const styles = `
.metrics-page {
  padding: 24px;
  max-width: 1400px;
  margin: 0 auto;
}

.metrics-loading,
.metrics-error {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 64px;
  color: var(--text-secondary, #666);
}

.metrics-error {
  color: #e74c3c;
}

.metrics-header {
  margin-bottom: 32px;
}

.metrics-title {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 8px;
}

.metrics-title h1 {
  font-size: 24px;
  font-weight: 600;
  margin: 0;
  color: var(--text-primary, #1a1a1a);
}

.metrics-title svg {
  color: #1db954;
}

.metrics-subtitle {
  color: var(--text-secondary, #666);
  font-size: 14px;
  margin: 0 0 16px 0;
}

.metrics-link {
  color: #1db954;
  text-decoration: none;
}

.metrics-link:hover {
  text-decoration: underline;
}

.metrics-refresh {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  background: var(--bg-secondary, #f5f5f5);
  border: 1px solid var(--border-color, #e0e0e0);
  border-radius: 6px;
  color: var(--text-secondary, #666);
  font-size: 13px;
  cursor: pointer;
}

.metrics-refresh:hover {
  background: var(--bg-hover, #eaeaea);
  color: var(--text-primary, #1a1a1a);
}

.metrics-grid {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.metric-card {
  background: var(--bg-secondary, #f5f5f5);
  border: 1px solid var(--border-color, #e0e0e0);
  border-radius: 8px;
  overflow: hidden;
}

.metric-card.expanded {
  border-color: #1db954;
}

.metric-card-header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px;
  cursor: pointer;
  transition: background 0.15s;
}

.metric-card-header:hover {
  background: var(--bg-hover, #eaeaea);
}

.metric-card-icon {
  width: 36px;
  height: 36px;
  background: rgba(29, 185, 84, 0.1);
  color: #1db954;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.metric-card-info {
  flex: 1;
  min-width: 0;
}

.metric-card-info h3 {
  font-size: 14px;
  font-weight: 600;
  margin: 0;
  color: var(--text-primary);
}

.metric-card-info p {
  font-size: 12px;
  color: var(--text-tertiary);
  margin: 4px 0 0 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.metric-card-toggle {
  background: none;
  border: none;
  color: var(--text-tertiary);
  padding: 4px;
  cursor: pointer;
}

.metric-card-body {
  padding: 0 16px 16px 16px;
  border-top: 1px solid var(--border-color);
}

.metric-config {
  display: flex;
  align-items: flex-end;
  gap: 12px;
  padding: 16px 0;
  flex-wrap: wrap;
}

.config-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.config-field label {
  font-size: 11px;
  color: var(--text-tertiary);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.config-field select {
  padding: 8px 12px;
  border: 1px solid var(--border-color);
  border-radius: 4px;
  background: var(--bg-primary);
  color: var(--text-primary);
  font-size: 13px;
  min-width: 140px;
}

.config-field select:focus {
  outline: none;
  border-color: var(--accent-color);
}

.btn-run {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 16px;
  background: #1db954;
  color: white;
  border: none;
  border-radius: 4px;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}

.btn-run:hover:not(:disabled) {
  background: #1ed760;
}

.btn-run:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.metric-error {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px;
  background: rgba(231, 76, 60, 0.1);
  color: #e74c3c;
  font-size: 13px;
  border-radius: 4px;
  margin-bottom: 12px;
}

.metric-results {
  background: var(--bg-primary);
  border: 1px solid var(--border-color);
  border-radius: 6px;
  overflow: hidden;
}

.results-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  border-bottom: 1px solid var(--border-color);
}

.results-count {
  font-size: 12px;
  color: var(--text-tertiary);
}

.view-toggle {
  display: flex;
  gap: 4px;
}

.view-toggle button {
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
  padding: 6px 8px;
  border-radius: 4px;
  color: var(--text-tertiary);
  cursor: pointer;
  display: flex;
  align-items: center;
}

.view-toggle button:hover {
  color: var(--text-primary);
}

.view-toggle button.active {
  background: rgba(29, 185, 84, 0.1);
  border-color: #1db954;
  color: #1db954;
}

.results-chart {
  padding: 16px;
}

.results-table-container {
  max-height: 300px;
  overflow: auto;
}

.results-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

.results-table th,
.results-table td {
  padding: 8px 12px;
  text-align: left;
  border-bottom: 1px solid var(--border-color);
}

.results-table th {
  background: var(--bg-secondary);
  font-weight: 600;
  color: var(--text-primary);
  position: sticky;
  top: 0;
}

.results-table td {
  color: var(--text-secondary);
}

.spin {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

.btn-small {
  padding: 6px 12px;
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
  border-radius: 4px;
  color: var(--text-primary);
  font-size: 12px;
  cursor: pointer;
}

.btn-small:hover {
  background: var(--bg-hover);
}
`

// Inject styles
if (typeof document !== 'undefined') {
  const styleId = 'metrics-page-styles'
  if (!document.getElementById(styleId)) {
    const styleEl = document.createElement('style')
    styleEl.id = styleId
    styleEl.textContent = styles
    document.head.appendChild(styleEl)
  }
}

export default MetricsPage
