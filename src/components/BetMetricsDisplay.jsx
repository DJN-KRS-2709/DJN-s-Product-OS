import { TrendingUp, TrendingDown, Minus } from 'lucide-react'

export default function BetMetricsDisplay({ metrics }) {
  if (!metrics || metrics.length === 0) return null

  return (
    <div className="bet-metrics-display">
      {metrics.map((metric, idx) => {
        const baseline = metric.baselineValue || 0
        const current = metric.currentValue || 0
        const change = current - baseline
        const percentChange = baseline > 0 ? ((change / baseline) * 100).toFixed(0) : 0
        const isPositive = change > 0
        const isNeutral = change === 0

        return (
          <div key={idx} className="bet-metric-item">
            <div className="metric-label">
              <span className="metric-name">{metric.metricName}</span>
              <span className="metric-trend">
                {isNeutral ? (
                  <>
                    <Minus size={12} />
                    <span>No change</span>
                  </>
                ) : (
                  <>
                    {isPositive ? (
                      <TrendingUp size={12} />
                    ) : (
                      <TrendingDown size={12} />
                    )}
                    <span>{isPositive ? '+' : ''}{percentChange}%</span>
                  </>
                )}
              </span>
            </div>
            <div className="metric-values">
              <span className="metric-baseline">{baseline}{metric.unit ? ` ${metric.unit}` : ''}</span>
              <span className="metric-arrow">→</span>
              <span className="metric-current">{current}{metric.unit ? ` ${metric.unit}` : ''}</span>
            </div>
            <div className="metric-bar">
              <div
                className={`metric-bar-fill ${isPositive ? 'positive' : isNeutral ? 'neutral' : 'negative'}`}
                style={{
                  width: baseline > 0 ? `${Math.min((current / baseline) * 100, 100)}%` : '0%'
                }}
              />
            </div>
          </div>
        )
      })}
    </div>
  )
}
