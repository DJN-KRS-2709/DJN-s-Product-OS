import { useState } from 'react'
import { BarChart3, ChevronRight, TrendingUp, TrendingDown } from 'lucide-react'
import { LineChart, Line, ResponsiveContainer } from 'recharts'

function MetricMiniCard({ metric, preview, onExpand, linkedGoal }) {
  // Calculate trend from preview data
  const trend = calculateTrend(preview, metric.name)

  // Render sparkline from preview data
  const renderSparkline = () => {
    if (!preview || !preview.rows?.length) return null

    const data = normalizeChartData(preview.rows)
    const metricCol = metric.name

    return (
      <div className="metric-mini-sparkline">
        <ResponsiveContainer width={60} height={24}>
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
    <div className="metric-mini-card">
      <div className="metric-mini-header">
        <div className="metric-mini-icon">
          <BarChart3 size={14} />
        </div>
        <div className="metric-mini-info">
          <div className="metric-mini-title">
            {metric.label || metric.name}
            {trend && (
              <span className={`metric-trend ${trend.direction}`}>
                {trend.direction === 'up' ? <TrendingUp size={10} /> : <TrendingDown size={10} />}
                {trend.percent}%
              </span>
            )}
          </div>
          <p>{metric.description}</p>
        </div>
        {renderSparkline()}
        <button
          className="metric-mini-expand"
          onClick={onExpand}
          title="Expand to query"
        >
          <ChevronRight size={14} />
        </button>
      </div>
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

function normalizeChartData(rows) {
  return rows.slice(0, 100).map(row => {
    const normalized = { ...row }
    if (normalized.period && typeof normalized.period === 'object' && normalized.period.value) {
      normalized.period = normalized.period.value
    }
    return normalized
  })
}

export default MetricMiniCard
