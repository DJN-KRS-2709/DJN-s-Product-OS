import { useState, useEffect, useRef } from 'react'
import { BarChart3, RefreshCw, AlertCircle, Loader2, Play, Table, TrendingUp, TrendingDown, Target, ChevronDown, ChevronUp, Search, Download, Image, Star } from 'lucide-react'
import { BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts'

function MetricsPage() {
  const [catalog, setCatalog] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [previews, setPreviews] = useState({})
  const [favorites, setFavorites] = useState(() => {
    try { return JSON.parse(localStorage.getItem('pm-os-favorite-metrics') || '[]') } catch { return [] }
  })
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false)

  const toggleFavorite = (metricName) => {
    setFavorites(prev => {
      const next = prev.includes(metricName)
        ? prev.filter(n => n !== metricName)
        : [...prev, metricName]
      try { localStorage.setItem('pm-os-favorite-metrics', JSON.stringify(next)) } catch {}
      return next
    })
  }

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
      // Load previews for sparklines
      loadPreviews(data.metrics || [])
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  const loadPreviews = async (metrics) => {
    // Load preview data for each metric (for sparklines)
    const newPreviews = {}

    // Load in batches to avoid overwhelming the server
    for (const metric of metrics) {
      try {
        const response = await fetch('/api/metrics/dbt/execute', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            metricName: metric.name,
            dimensions: [],
            timeGrain: 'month',
            dateRange: 'last_12_months',
            filters: []
          })
        })

        if (response.ok) {
          const data = await response.json()
          newPreviews[metric.name] = data
          setPreviews(prev => ({ ...prev, [metric.name]: data }))
        }
      } catch (e) {
        // Silently fail for previews
      }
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

  const allMetrics = catalog?.metrics || []

  // Filter by favorites and search query, sort favorites to top
  const filteredMetrics = allMetrics
    .filter(m => {
      if (showFavoritesOnly && !favorites.includes(m.name)) return false
      if (!searchQuery) return true
      const query = searchQuery.toLowerCase()
      return (
        m.name.toLowerCase().includes(query) ||
        (m.label && m.label.toLowerCase().includes(query)) ||
        (m.description && m.description.toLowerCase().includes(query))
      )
    })
    .sort((a, b) => {
      const aFav = favorites.includes(a.name) ? 0 : 1
      const bFav = favorites.includes(b.name) ? 0 : 1
      return aFav - bFav
    })

  return (
    <div className="metrics-page">
      <div className="metrics-header">
        <div className="metrics-title">
          <BarChart3 size={24} />
          <h1>Metrics</h1>
        </div>
        <p className="metrics-subtitle">
          {allMetrics.length} metrics from{' '}
          <a
            href="https://ghe.spotify.net/pm-os/metrics"
            target="_blank"
            rel="noopener noreferrer"
            className="metrics-link"
          >
            dbt semantic layer
          </a>
        </p>
        <div className="metrics-toolbar">
          <div className="metrics-search">
            <Search size={16} />
            <input
              type="text"
              placeholder="Search metrics..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
            />
          </div>
          <button
            className={`metrics-favorite-filter${showFavoritesOnly ? ' active' : ''}`}
            onClick={() => setShowFavoritesOnly(!showFavoritesOnly)}
          >
            <Star size={16} />
            Favorites{favorites.length > 0 ? ` (${favorites.length})` : ''}
          </button>
          <button className="metrics-refresh" onClick={loadCatalog}>
            <RefreshCw size={16} />
            Refresh
          </button>
        </div>
      </div>

      <div className="metrics-grid">
        {filteredMetrics.map(metric => (
          <MetricCard
            key={metric.name}
            metric={metric}
            preview={previews[metric.name]}
            isFavorite={favorites.includes(metric.name)}
            onToggleFavorite={toggleFavorite}
          />
        ))}
        {filteredMetrics.length === 0 && (
          <div className="metrics-empty">
            No metrics match "{searchQuery}"
          </div>
        )}
      </div>
    </div>
  )
}

function MetricCard({ metric, preview, isFavorite, onToggleFavorite }) {
  const [expanded, setExpanded] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [results, setResults] = useState(null)
  const [viewMode, setViewMode] = useState('line')
  const chartRef = useRef(null)

  // Config state
  const [selectedDimension, setSelectedDimension] = useState('')
  const [timeGrain, setTimeGrain] = useState('month')
  const [dateRange, setDateRange] = useState('last_12_months')

  const categoricalDimensions = metric.dimensions?.filter(d => d.type === 'categorical') || []
  const isDerived = metric.type === 'derived'

  // Calculate trend from preview data
  const trend = calculateTrend(preview, metric.name)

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

  const exportCSV = () => {
    if (!results || !results.rows?.length) return

    const headers = results.columns.join(',')
    const rows = results.rows.map(row =>
      results.columns.map(col => {
        const val = row[col]
        if (val && typeof val === 'object' && val.value) return val.value
        if (typeof val === 'string' && val.includes(',')) return `"${val}"`
        return val ?? ''
      }).join(',')
    )

    const csv = [headers, ...rows].join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${metric.name}_${dateRange}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const exportPNG = async () => {
    if (!chartRef.current) return

    try {
      // Dynamic import to avoid bundling if not used
      const html2canvas = (await import('html2canvas')).default
      const canvas = await html2canvas(chartRef.current, {
        backgroundColor: '#1a1a1a',
        scale: 2
      })

      const url = canvas.toDataURL('image/png')
      const a = document.createElement('a')
      a.href = url
      a.download = `${metric.name}_${dateRange}.png`
      a.click()
    } catch (e) {
      console.error('Failed to export PNG:', e)
    }
  }

  const normalizeChartData = (rows) => {
    return rows.slice(0, 100).map(row => {
      const normalized = { ...row }
      if (normalized.period && typeof normalized.period === 'object' && normalized.period.value) {
        normalized.period = normalized.period.value
      }
      return normalized
    })
  }

  // Color palette for multiple series
  const CHART_COLORS = [
    '#1db954', '#e74c3c', '#3498db', '#f39c12', '#9b59b6',
    '#1abc9c', '#e91e63', '#00bcd4', '#ff5722', '#607d8b'
  ]

  // Get unique values for the selected dimension
  const getUniqueGroups = (rows, dimensionCol) => {
    const groups = new Set()
    rows.forEach(row => {
      let val = row[dimensionCol]
      if (val && typeof val === 'object' && val.value) val = val.value
      if (val !== null && val !== undefined) groups.add(String(val))
    })
    return Array.from(groups).sort()
  }

  // Pivot data for grouped charts: { period: 'Jan', group1: 10, group2: 20, ... }
  const pivotDataForChart = (rows, periodCol, metricCol, dimensionCol) => {
    const pivoted = {}
    rows.forEach(row => {
      let period = row[periodCol]
      if (period && typeof period === 'object' && period.value) period = period.value

      let group = row[dimensionCol]
      if (group && typeof group === 'object' && group.value) group = group.value
      group = String(group ?? 'Unknown')

      const value = row[metricCol]

      if (!pivoted[period]) {
        pivoted[period] = { [periodCol]: period }
      }
      pivoted[period][group] = typeof value === 'number' ? value : (parseFloat(value) || 0)
    })
    return Object.values(pivoted).sort((a, b) => String(a[periodCol]).localeCompare(String(b[periodCol])))
  }

  // Pivot data for table: periods as rows, groups as columns
  const pivotDataForTable = (rows, periodCol, metricCol, dimensionCol) => {
    const groups = getUniqueGroups(rows, dimensionCol)
    const pivotedData = pivotDataForChart(rows, periodCol, metricCol, dimensionCol)
    return { groups, pivotedData }
  }

  const renderChart = () => {
    if (!results || !results.rows?.length) return null

    const metricCol = metric.name
    const periodCol = 'period'
    const hasGrouping = !!selectedDimension

    // For grouped data, pivot the rows
    if (hasGrouping) {
      const normalizedRows = normalizeChartData(results.rows)
      const groups = getUniqueGroups(normalizedRows, selectedDimension)
      const chartData = pivotDataForChart(normalizedRows, periodCol, metricCol, selectedDimension)

      if (viewMode === 'bar') {
        // Stacked bar chart
        return (
          <ResponsiveContainer width="100%" height={300}>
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
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {groups.map((group, i) => (
                <Bar
                  key={group}
                  dataKey={group}
                  stackId="stack"
                  fill={CHART_COLORS[i % CHART_COLORS.length]}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        )
      }

      // Multi-line chart
      return (
        <ResponsiveContainer width="100%" height={300}>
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
            <Legend wrapperStyle={{ fontSize: 11 }} />
            {groups.map((group, i) => (
              <Line
                key={group}
                type="monotone"
                dataKey={group}
                stroke={CHART_COLORS[i % CHART_COLORS.length]}
                strokeWidth={2}
                dot={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      )
    }

    // Non-grouped: single line/bar
    const chartData = normalizeChartData(results.rows)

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

    const metricCol = metric.name
    const periodCol = 'period'
    const hasGrouping = !!selectedDimension

    // Pivot table when grouped
    if (hasGrouping) {
      const normalizedRows = normalizeChartData(results.rows)
      const { groups, pivotedData } = pivotDataForTable(normalizedRows, periodCol, metricCol, selectedDimension)

      return (
        <div className="results-table-container">
          <table className="results-table pivot-table">
            <thead>
              <tr>
                <th>{periodCol}</th>
                {groups.map(group => (
                  <th key={group} className="pivot-header">{group}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pivotedData.slice(0, 50).map((row, i) => (
                <tr key={i}>
                  <td className="pivot-row-header">{formatPeriod(row[periodCol])}</td>
                  {groups.map(group => (
                    <td key={group} className="pivot-value">
                      {row[group] !== undefined ? formatValue(row[group]) : '-'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    }

    // Standard table when no grouping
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

  // Render sparkline from preview data
  const renderSparkline = () => {
    if (!preview || !preview.rows?.length) return null

    const data = normalizeChartData(preview.rows)
    const metricCol = metric.name

    return (
      <div className="metric-sparkline">
        <ResponsiveContainer width={80} height={32}>
          <LineChart data={data}>
            <Line
              type="monotone"
              dataKey={metricCol}
              stroke="#1db954"
              strokeWidth={1.5}
              dot={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    )
  }

  return (
    <div className={`metric-card ${expanded ? 'expanded' : ''} ${isDerived ? 'derived' : ''}`}>
      <div className="metric-card-header" onClick={() => setExpanded(!expanded)}>
        <button
          className={`metric-favorite-btn${isFavorite ? ' active' : ''}`}
          onClick={(e) => { e.stopPropagation(); onToggleFavorite(metric.name) }}
          title={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
        >
          <Star size={16} fill={isFavorite ? 'currentColor' : 'none'} />
        </button>
        <div className="metric-card-icon">
          <Target size={18} />
        </div>
        <div className="metric-card-info">
          <div className="metric-card-title-row">
            <h3>{metric.label || metric.name}</h3>
            {isDerived && <span className="metric-badge derived">Derived</span>}
            {trend && (
              <span className={`metric-trend ${trend.direction}`}>
                {trend.direction === 'up' ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
                {trend.percent}%
              </span>
            )}
          </div>
          <p>{metric.description}</p>
          {isDerived && metric.type_params?.expr && (
            <p className="metric-formula">
              <code>{metric.type_params.expr}</code>
            </p>
          )}
        </div>
        {renderSparkline()}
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
                <div className="results-actions">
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
                  <div className="export-buttons">
                    <button onClick={exportCSV} title="Export CSV">
                      <Download size={14} />
                      CSV
                    </button>
                    {viewMode !== 'table' && (
                      <button onClick={exportPNG} title="Export PNG">
                        <Image size={14} />
                        PNG
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <div className="results-chart" ref={chartRef}>
                {viewMode === 'table' ? renderTable() : renderChart()}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function calculateTrend(preview, metricName) {
  if (!preview || !preview.rows || preview.rows.length < 2) return null

  const rows = preview.rows
  const latest = rows[rows.length - 1]?.[metricName]
  const previous = rows[rows.length - 2]?.[metricName]

  if (typeof latest !== 'number' || typeof previous !== 'number' || previous === 0) {
    return null
  }

  const change = ((latest - previous) / previous) * 100
  return {
    direction: change >= 0 ? 'up' : 'down',
    percent: Math.abs(change).toFixed(1)
  }
}

function formatPeriod(value) {
  if (!value) return ''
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
  margin-bottom: 24px;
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

.metrics-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
}

.metrics-search {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  background: var(--bg-secondary, #f5f5f5);
  border: 1px solid var(--border-color, #e0e0e0);
  border-radius: 6px;
  flex: 1;
  max-width: 300px;
}

.metrics-search svg {
  color: var(--text-tertiary, #999);
  flex-shrink: 0;
}

.metrics-search input {
  border: none;
  background: transparent;
  outline: none;
  font-size: 13px;
  color: var(--text-primary, #1a1a1a);
  width: 100%;
}

.metrics-search input::placeholder {
  color: var(--text-tertiary, #999);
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

.metrics-empty {
  padding: 48px;
  text-align: center;
  color: var(--text-tertiary, #999);
  font-size: 14px;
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

.metric-card.derived {
  border-left: 3px solid #9b59b6;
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

.metric-card.derived .metric-card-icon {
  background: rgba(155, 89, 182, 0.1);
  color: #9b59b6;
}

.metric-card-info {
  flex: 1;
  min-width: 0;
}

.metric-card-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.metric-card-info h3 {
  font-size: 14px;
  font-weight: 600;
  margin: 0;
  color: var(--text-primary, #1a1a1a);
}

.metric-card-info p {
  font-size: 12px;
  color: var(--text-tertiary, #999);
  margin: 4px 0 0 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.metric-formula {
  margin-top: 6px !important;
  white-space: normal !important;
  overflow: visible !important;
}

.metric-formula code {
  font-family: 'SF Mono', Monaco, 'Courier New', monospace;
  font-size: 11px;
  background: rgba(155, 89, 182, 0.1);
  color: #9b59b6;
  padding: 2px 6px;
  border-radius: 3px;
}

.metric-badge {
  font-size: 10px;
  padding: 2px 6px;
  border-radius: 4px;
  font-weight: 500;
  text-transform: uppercase;
}

.metric-badge.derived {
  background: rgba(155, 89, 182, 0.15);
  color: #9b59b6;
}

.metric-trend {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: 11px;
  font-weight: 500;
  padding: 2px 6px;
  border-radius: 4px;
}

.metric-trend.up {
  background: rgba(29, 185, 84, 0.15);
  color: #1db954;
}

.metric-trend.down {
  background: rgba(231, 76, 60, 0.15);
  color: #e74c3c;
}

.metric-sparkline {
  flex-shrink: 0;
  opacity: 0.8;
}

.metric-card-toggle {
  background: none;
  border: none;
  color: var(--text-tertiary, #999);
  padding: 4px;
  cursor: pointer;
}

.metric-card-body {
  padding: 0 16px 16px 16px;
  border-top: 1px solid var(--border-color, #e0e0e0);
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
  color: var(--text-tertiary, #999);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.config-field select {
  padding: 8px 12px;
  border: 1px solid var(--border-color, #e0e0e0);
  border-radius: 4px;
  background: var(--bg-primary, #fff);
  color: var(--text-primary, #1a1a1a);
  font-size: 13px;
  min-width: 140px;
}

.config-field select:focus {
  outline: none;
  border-color: #1db954;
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
  background: var(--bg-primary, #fff);
  border: 1px solid var(--border-color, #e0e0e0);
  border-radius: 6px;
  overflow: hidden;
}

.results-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  border-bottom: 1px solid var(--border-color, #e0e0e0);
  flex-wrap: wrap;
  gap: 8px;
}

.results-count {
  font-size: 12px;
  color: var(--text-tertiary, #999);
}

.results-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}

.view-toggle {
  display: flex;
  gap: 4px;
}

.view-toggle button {
  background: var(--bg-secondary, #f5f5f5);
  border: 1px solid var(--border-color, #e0e0e0);
  padding: 6px 8px;
  border-radius: 4px;
  color: var(--text-tertiary, #999);
  cursor: pointer;
  display: flex;
  align-items: center;
}

.view-toggle button:hover {
  color: var(--text-primary, #1a1a1a);
}

.view-toggle button.active {
  background: rgba(29, 185, 84, 0.1);
  border-color: #1db954;
  color: #1db954;
}

.export-buttons {
  display: flex;
  gap: 4px;
}

.export-buttons button {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 10px;
  background: var(--bg-secondary, #f5f5f5);
  border: 1px solid var(--border-color, #e0e0e0);
  border-radius: 4px;
  color: var(--text-secondary, #666);
  font-size: 11px;
  cursor: pointer;
}

.export-buttons button:hover {
  background: var(--bg-hover, #eaeaea);
  color: var(--text-primary, #1a1a1a);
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
  border-bottom: 1px solid var(--border-color, #e0e0e0);
}

.results-table th {
  background: var(--bg-secondary, #f5f5f5);
  font-weight: 600;
  color: var(--text-primary, #1a1a1a);
  position: sticky;
  top: 0;
}

.results-table td {
  color: var(--text-secondary, #666);
}

.pivot-table .pivot-header {
  text-align: right;
  min-width: 80px;
}

.pivot-table .pivot-row-header {
  font-weight: 500;
  color: var(--text-primary, #1a1a1a);
  background: var(--bg-secondary, #f5f5f5);
  position: sticky;
  left: 0;
}

.pivot-table .pivot-value {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.metric-favorite-btn {
  background: none;
  border: none;
  color: var(--text-tertiary, #999);
  padding: 4px;
  cursor: pointer;
  display: flex;
  align-items: center;
  border-radius: 4px;
  flex-shrink: 0;
  transition: color 0.15s;
}

.metric-favorite-btn:hover {
  color: #f5a623;
}

.metric-favorite-btn.active {
  color: #f5a623;
}

.metrics-favorite-filter {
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

.metrics-favorite-filter:hover {
  background: var(--bg-hover, #eaeaea);
  color: var(--text-primary, #1a1a1a);
}

.metrics-favorite-filter.active {
  background: rgba(245, 166, 35, 0.1);
  border-color: #f5a623;
  color: #f5a623;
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
  background: var(--bg-secondary, #f5f5f5);
  border: 1px solid var(--border-color, #e0e0e0);
  border-radius: 4px;
  color: var(--text-primary, #1a1a1a);
  font-size: 12px;
  cursor: pointer;
}

.btn-small:hover {
  background: var(--bg-hover, #eaeaea);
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
