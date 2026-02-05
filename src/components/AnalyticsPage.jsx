import { useState, useEffect } from 'react'
import { BarChart3, RefreshCw, AlertCircle, Loader2, Eye, MousePointer, Zap, Users, Clock, TrendingUp } from 'lucide-react'
import { AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts'

function AnalyticsPage({ currentUser }) {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [days, setDays] = useState(7)
  const [summary, setSummary] = useState(null)
  const [pageViews, setPageViews] = useState({ byDate: [], byPage: [] })
  const [apiPerformance, setApiPerformance] = useState({ endpoints: [] })
  const [features, setFeatures] = useState({ features: [] })

  const loadData = async () => {
    setLoading(true)
    setError(null)

    try {
      const [summaryRes, pageViewsRes, apiPerfRes, featuresRes] = await Promise.all([
        fetch(`/api/analytics/summary?days=${days}`),
        fetch(`/api/analytics/pageviews?days=${days}`),
        fetch(`/api/analytics/api-performance?days=${days}`),
        fetch(`/api/analytics/features?days=${days}`)
      ])

      if (!summaryRes.ok || !pageViewsRes.ok || !apiPerfRes.ok || !featuresRes.ok) {
        throw new Error('Failed to load analytics data')
      }

      const [summaryData, pageViewsData, apiPerfData, featuresData] = await Promise.all([
        summaryRes.json(),
        pageViewsRes.json(),
        apiPerfRes.json(),
        featuresRes.json()
      ])

      setSummary(summaryData)
      setPageViews(pageViewsData)
      setApiPerformance(apiPerfData)
      setFeatures(featuresData)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [days])

  if (loading && !summary) {
    return (
      <div className="analytics-page">
        <div className="analytics-loading">
          <Loader2 className="spin" size={24} />
          Loading analytics...
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="analytics-page">
        <div className="analytics-error">
          <AlertCircle size={20} />
          {error}
          <button className="btn-small" onClick={loadData}>Retry</button>
        </div>
      </div>
    )
  }

  const maxFeatureCount = Math.max(...features.features.map(f => f.count), 1)

  return (
    <div className="analytics-page">
      <div className="analytics-header">
        <div className="analytics-title">
          <BarChart3 size={24} />
          <h1>Analytics</h1>
        </div>
        <p className="analytics-subtitle">
          Usage insights and performance metrics
        </p>
        <div className="analytics-toolbar">
          <div className="time-range-selector">
            <select value={days} onChange={e => setDays(parseInt(e.target.value))}>
              <option value={7}>Last 7 days</option>
              <option value={30}>Last 30 days</option>
              <option value={90}>Last 90 days</option>
            </select>
          </div>
          <button className="analytics-refresh" onClick={loadData} disabled={loading}>
            <RefreshCw size={16} className={loading ? 'spin' : ''} />
            Refresh
          </button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="analytics-summary-grid">
        <SummaryCard
          icon={Eye}
          label="Page Views"
          value={summary?.pageViews || 0}
          color="blue"
        />
        <SummaryCard
          icon={MousePointer}
          label="Interactions"
          value={summary?.interactions || 0}
          color="green"
        />
        <SummaryCard
          icon={Zap}
          label="API Calls"
          value={summary?.apiCalls || 0}
          color="purple"
        />
        <SummaryCard
          icon={Users}
          label="Unique Users"
          value={summary?.uniqueUsers || 0}
          color="amber"
        />
        <SummaryCard
          icon={Clock}
          label="Avg Latency"
          value={`${summary?.avgLatency || 0}ms`}
          color="cyan"
        />
        <SummaryCard
          icon={TrendingUp}
          label="Error Rate"
          value={`${summary?.errorRate || 0}%`}
          color={parseFloat(summary?.errorRate || 0) > 5 ? 'red' : 'green'}
        />
      </div>

      {/* Charts Row */}
      <div className="analytics-charts-row">
        {/* Page Views Over Time */}
        <div className="analytics-chart-card">
          <h3>Page Views Over Time</h3>
          {pageViews.byDate.length > 0 ? (
            <ResponsiveContainer width="100%" height={220}>
              <AreaChart data={pageViews.byDate}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
                <XAxis
                  dataKey="date"
                  tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}
                  tickFormatter={d => d.slice(5)}
                />
                <YAxis tick={{ fill: 'var(--text-secondary)', fontSize: 11 }} />
                <Tooltip
                  contentStyle={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-color)',
                    borderRadius: 6
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="count"
                  stroke="var(--accent-blue)"
                  fill="var(--accent-blue)"
                  fillOpacity={0.2}
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="analytics-empty-chart">No data available</div>
          )}
        </div>

        {/* Page Views by Page */}
        <div className="analytics-chart-card">
          <h3>Top Pages</h3>
          {pageViews.byPage.length > 0 ? (
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={pageViews.byPage} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
                <XAxis type="number" tick={{ fill: 'var(--text-secondary)', fontSize: 11 }} />
                <YAxis
                  dataKey="page"
                  type="category"
                  tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}
                  width={100}
                  tickFormatter={p => p.length > 15 ? p.slice(0, 15) + '...' : p}
                />
                <Tooltip
                  contentStyle={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-color)',
                    borderRadius: 6
                  }}
                />
                <Bar dataKey="count" fill="var(--accent-green)" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="analytics-empty-chart">No data available</div>
          )}
        </div>
      </div>

      {/* Feature Usage */}
      <div className="analytics-section">
        <h3>Feature Usage</h3>
        {features.features.length > 0 ? (
          <div className="feature-bars">
            {features.features.map((f, i) => (
              <div key={f.feature} className="feature-bar-row">
                <div className="feature-name">{f.feature}</div>
                <div className="feature-bar-container">
                  <div
                    className="feature-bar-fill"
                    style={{ width: `${(f.count / maxFeatureCount) * 100}%` }}
                  />
                </div>
                <div className="feature-count">{f.count}</div>
              </div>
            ))}
          </div>
        ) : (
          <div className="analytics-empty">No feature usage data yet</div>
        )}
      </div>

      {/* API Performance Table */}
      <div className="analytics-section">
        <h3>API Performance</h3>
        {apiPerformance.endpoints.length > 0 ? (
          <div className="api-table-container">
            <table className="api-table">
              <thead>
                <tr>
                  <th>Endpoint</th>
                  <th>Calls</th>
                  <th>Avg Latency</th>
                  <th>P95 Latency</th>
                  <th>Error Rate</th>
                </tr>
              </thead>
              <tbody>
                {apiPerformance.endpoints.map(ep => (
                  <tr key={ep.endpoint}>
                    <td className="endpoint-cell">{ep.endpoint}</td>
                    <td>{ep.count.toLocaleString()}</td>
                    <td>{ep.avgLatency}ms</td>
                    <td>{ep.p95Latency}ms</td>
                    <td className={parseFloat(ep.errorRate) > 5 ? 'error-high' : ''}>
                      {ep.errorRate}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="analytics-empty">No API calls recorded yet</div>
        )}
      </div>
    </div>
  )
}

function SummaryCard({ icon: Icon, label, value, color }) {
  return (
    <div className={`analytics-summary-card ${color}`}>
      <div className="summary-icon">
        <Icon size={20} />
      </div>
      <div className="summary-content">
        <div className="summary-value">{typeof value === 'number' ? value.toLocaleString() : value}</div>
        <div className="summary-label">{label}</div>
      </div>
    </div>
  )
}

// Styles
const styles = `
.analytics-page {
  padding: 24px;
  max-width: 1400px;
  margin: 0 auto;
}

.analytics-loading,
.analytics-error {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 64px;
  color: var(--text-secondary);
}

.analytics-error {
  color: var(--accent-red);
}

.analytics-header {
  margin-bottom: 24px;
}

.analytics-title {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 8px;
}

.analytics-title h1 {
  font-size: 24px;
  font-weight: 600;
  margin: 0;
  color: var(--text-primary);
}

.analytics-title svg {
  color: var(--accent-purple);
}

.analytics-subtitle {
  color: var(--text-secondary);
  font-size: 14px;
  margin: 0 0 16px 0;
}

.analytics-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
}

.time-range-selector select {
  padding: 8px 12px;
  border: 1px solid var(--border-color);
  border-radius: 6px;
  background: var(--bg-secondary);
  color: var(--text-primary);
  font-size: 13px;
  cursor: pointer;
}

.time-range-selector select:focus {
  outline: none;
  border-color: var(--accent-blue);
}

.analytics-refresh {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
  border-radius: 6px;
  color: var(--text-secondary);
  font-size: 13px;
  cursor: pointer;
}

.analytics-refresh:hover:not(:disabled) {
  background: var(--bg-tertiary);
  color: var(--text-primary);
}

.analytics-refresh:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

/* Summary Cards Grid */
.analytics-summary-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 16px;
  margin-bottom: 24px;
}

.analytics-summary-card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px;
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
  border-radius: 8px;
}

.analytics-summary-card .summary-icon {
  width: 40px;
  height: 40px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.analytics-summary-card.blue .summary-icon {
  background: rgba(9, 105, 218, 0.1);
  color: var(--accent-blue);
}

.analytics-summary-card.green .summary-icon {
  background: rgba(26, 127, 55, 0.1);
  color: var(--accent-green);
}

.analytics-summary-card.purple .summary-icon {
  background: rgba(130, 80, 223, 0.1);
  color: var(--accent-purple);
}

.analytics-summary-card.amber .summary-icon {
  background: rgba(207, 106, 0, 0.1);
  color: var(--accent-amber);
}

.analytics-summary-card.cyan .summary-icon {
  background: rgba(0, 150, 199, 0.1);
  color: #0096c7;
}

.analytics-summary-card.red .summary-icon {
  background: rgba(207, 34, 46, 0.1);
  color: var(--accent-red);
}

.summary-content {
  flex: 1;
  min-width: 0;
}

.summary-value {
  font-size: 20px;
  font-weight: 600;
  color: var(--text-primary);
  line-height: 1.2;
}

.summary-label {
  font-size: 12px;
  color: var(--text-secondary);
  margin-top: 2px;
}

/* Charts Row */
.analytics-charts-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(400px, 1fr));
  gap: 16px;
  margin-bottom: 24px;
}

.analytics-chart-card {
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
  border-radius: 8px;
  padding: 16px;
}

.analytics-chart-card h3 {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0 0 16px 0;
}

.analytics-empty-chart {
  height: 220px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-muted);
  font-size: 13px;
}

/* Feature Usage */
.analytics-section {
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
  border-radius: 8px;
  padding: 16px;
  margin-bottom: 16px;
}

.analytics-section h3 {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0 0 16px 0;
}

.feature-bars {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.feature-bar-row {
  display: flex;
  align-items: center;
  gap: 12px;
}

.feature-name {
  width: 140px;
  font-size: 12px;
  color: var(--text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.feature-bar-container {
  flex: 1;
  height: 16px;
  background: var(--bg-tertiary);
  border-radius: 4px;
  overflow: hidden;
}

.feature-bar-fill {
  height: 100%;
  background: var(--accent-purple);
  border-radius: 4px;
  transition: width 0.3s ease;
}

.feature-count {
  width: 50px;
  text-align: right;
  font-size: 12px;
  font-weight: 500;
  color: var(--text-primary);
}

/* API Table */
.api-table-container {
  overflow-x: auto;
}

.api-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.api-table th,
.api-table td {
  padding: 10px 12px;
  text-align: left;
  border-bottom: 1px solid var(--border-color);
}

.api-table th {
  font-weight: 600;
  color: var(--text-primary);
  background: var(--bg-tertiary);
}

.api-table td {
  color: var(--text-secondary);
}

.api-table .endpoint-cell {
  font-family: 'SF Mono', Monaco, monospace;
  font-size: 11px;
  color: var(--text-primary);
}

.api-table .error-high {
  color: var(--accent-red);
  font-weight: 500;
}

.analytics-empty {
  padding: 24px;
  text-align: center;
  color: var(--text-muted);
  font-size: 13px;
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
  background: var(--bg-tertiary);
}
`

// Inject styles
if (typeof document !== 'undefined') {
  const styleId = 'analytics-page-styles'
  if (!document.getElementById(styleId)) {
    const styleEl = document.createElement('style')
    styleEl.id = styleId
    styleEl.textContent = styles
    document.head.appendChild(styleEl)
  }
}

export default AnalyticsPage
