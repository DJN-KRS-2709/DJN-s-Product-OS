import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import {
  Target, TrendingUp, TrendingDown, AlertCircle, CheckCircle, Clock,
  ChevronDown, ChevronUp, Plus, Search, Filter, Edit3, Save, X,
  Zap, Calendar, User, MoreVertical, Loader2, Link2, FileText, BarChart2
} from 'lucide-react'
import { LineChart, Line, BarChart, Bar, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

// Demo OKRs data for onboarding/preview
const DEMO_OKRS = [
  {
    id: 'okr-1',
    title: 'Reduce Finance Support Load by 50%',
    description: 'Shift manual finance work to self-serve tooling, freeing the team for strategic work',
    owner: 'jamals',
    ownerEmail: 'jamals@spotify.com',
    domain: 'financial-platform',
    period: 'Q1 2026',
    status: 'active',
    progress: 72,
    confidence: 'on-track',
    startDate: '2026-01-01',
    dueDate: '2026-03-31',
    linkedBets: ['self-serve-cost-allocation', 'auto-reconciliation'],
    keyResults: [
      {
        id: 'kr-1-1',
        title: 'Launch self-serve cost allocation UI',
        description: 'Enable 80% of finance users to allocate costs without manual approval',
        unit: '%',
        target: 80,
        current: 65,
        trend: 'up',
        progress: 81,
        confidence: 'on-track',
        history: [
          { week: 'W1', value: 20 },
          { week: 'W2', value: 35 },
          { week: 'W3', value: 48 },
          { week: 'W4', value: 65 }
        ]
      },
      {
        id: 'kr-1-2',
        title: 'Reduce cost allocation requests by 70%',
        description: 'Measure reduction in support tickets for cost allocation tasks',
        unit: 'requests/day',
        target: 15,
        current: 25,
        trend: 'up',
        progress: 40,
        confidence: 'at-risk',
        history: [
          { week: 'W1', value: 45 },
          { week: 'W2', value: 42 },
          { week: 'W3', value: 30 },
          { week: 'W4', value: 25 }
        ]
      },
      {
        id: 'kr-1-3',
        title: 'Achieve 95% accuracy on auto-allocation',
        description: 'Automated cost allocation rules pass 95% of transactions without manual review',
        unit: '%',
        target: 95,
        current: 87,
        trend: 'up',
        progress: 92,
        confidence: 'on-track',
        history: [
          { week: 'W1', value: 78 },
          { week: 'W2', value: 81 },
          { week: 'W3', value: 85 },
          { week: 'W4', value: 87 }
        ]
      }
    ]
  },
  {
    id: 'okr-2',
    title: 'Ship Real-Time Revenue Visibility to Product Teams',
    description: 'Enable product teams to see revenue impact of their decisions within 24 hours',
    owner: 'jamals',
    ownerEmail: 'jamals@spotify.com',
    domain: 'monetization',
    period: 'Q1 2026',
    status: 'active',
    progress: 45,
    confidence: 'at-risk',
    startDate: '2026-01-01',
    dueDate: '2026-03-31',
    linkedBets: ['realtime-revenue'],
    keyResults: [
      {
        id: 'kr-2-1',
        title: 'Build real-time revenue calculation engine',
        description: 'Process transactions and surface revenue in BigQuery within 1 hour of transaction',
        unit: '%',
        target: 100,
        current: 45,
        trend: 'up',
        progress: 45,
        confidence: 'at-risk',
        history: [
          { week: 'W1', value: 10 },
          { week: 'W2', value: 25 },
          { week: 'W3', value: 35 },
          { week: 'W4', value: 45 }
        ]
      },
      {
        id: 'kr-2-2',
        title: '20 product teams activated on revenue dashboard',
        description: 'Product teams across 5 domains actively monitor revenue changes daily',
        unit: 'teams',
        target: 20,
        current: 8,
        trend: 'up',
        progress: 40,
        confidence: 'at-risk',
        history: [
          { week: 'W1', value: 2 },
          { week: 'W2', value: 3 },
          { week: 'W3', value: 6 },
          { week: 'W4', value: 8 }
        ]
      },
      {
        id: 'kr-2-3',
        title: 'Achieve 99.5% data accuracy in revenue reports',
        description: 'Revenue calculations reconcile to within 0.5% of ground truth',
        unit: '%',
        target: 99.5,
        current: 97.2,
        trend: 'up',
        progress: 98,
        confidence: 'on-track',
        history: [
          { week: 'W1', value: 94.0 },
          { week: 'W2', value: 95.5 },
          { week: 'W3', value: 96.8 },
          { week: 'W4', value: 97.2 }
        ]
      }
    ]
  },
  {
    id: 'okr-3',
    title: 'Embed Compliance Automation into Finance Workflows',
    description: 'Reduce manual compliance work through automated controls and audit trails',
    owner: 'jamals',
    ownerEmail: 'jamals@spotify.com',
    domain: 'compliance',
    period: 'Q1 2026',
    status: 'active',
    progress: 88,
    confidence: 'on-track',
    startDate: '2026-01-01',
    dueDate: '2026-03-31',
    linkedBets: [],
    keyResults: [
      {
        id: 'kr-3-1',
        title: 'Automate 80% of tax compliance rules',
        description: 'Encode and automate tax calculation rules across major jurisdictions',
        unit: '%',
        target: 80,
        current: 92,
        trend: 'up',
        progress: 115,
        confidence: 'on-track',
        history: [
          { week: 'W1', value: 40 },
          { week: 'W2', value: 65 },
          { week: 'W3', value: 85 },
          { week: 'W4', value: 92 }
        ]
      },
      {
        id: 'kr-3-2',
        title: 'Complete SOX control implementation',
        description: 'Implement and test all required SOX controls in MoneyBooker',
        unit: 'controls',
        target: 12,
        current: 11,
        trend: 'up',
        progress: 92,
        confidence: 'on-track',
        history: [
          { week: 'W1', value: 3 },
          { week: 'W2', value: 6 },
          { week: 'W3', value: 9 },
          { week: 'W4', value: 11 }
        ]
      },
      {
        id: 'kr-3-3',
        title: 'Pass external audit with zero findings',
        description: 'Achieve clean audit opinion with no material findings or exceptions',
        unit: 'findings',
        target: 0,
        current: 0,
        trend: 'flat',
        progress: 100,
        confidence: 'on-track',
        history: [
          { week: 'W1', value: 0 },
          { week: 'W2', value: 0 },
          { week: 'W3', value: 0 },
          { week: 'W4', value: 0 }
        ]
      }
    ]
  }
]

// Confidence color mapping
const getConfidenceColor = (confidence) => {
  switch(confidence) {
    case 'on-track': return 'var(--accent-green)'
    case 'at-risk': return 'var(--accent-yellow)'
    case 'off-track': return 'var(--accent-red)'
    default: return 'var(--text-secondary)'
  }
}

const getConfidenceLabel = (confidence) => {
  switch(confidence) {
    case 'on-track': return 'On Track'
    case 'at-risk': return 'At Risk'
    case 'off-track': return 'Off Track'
    default: return 'Unknown'
  }
}

const getTrendIcon = (trend) => {
  switch(trend) {
    case 'up': return <TrendingUp size={14} strokeWidth={2.5} />
    case 'down': return <TrendingDown size={14} strokeWidth={2.5} />
    default: return null
  }
}

// Progress bar with confidence indicator
function ProgressBar({ current, target, confidence, unit, showValue = true }) {
  const percent = Math.min((current / target) * 100, 100)
  const color = getConfidenceColor(confidence)
  // Strip "custom:" prefix if present
  const displayUnit = unit && unit.startsWith('custom:') ? unit.replace('custom:', '') : unit

  return (
    <div className="okr-progress-container">
      <div className="okr-progress-bar-wrapper">
        <div
          className="okr-progress-bar-fill"
          style={{
            width: `${percent}%`,
            backgroundColor: color,
            boxShadow: `0 0 12px ${color}40`
          }}
        />
      </div>
      {showValue && (
        <div className="okr-progress-value">
          <span className="okr-progress-current">{current}</span>
          <span className="okr-progress-sep">/</span>
          <span className="okr-progress-target">{target}</span>
          {displayUnit && <span className="okr-progress-unit">{displayUnit}</span>}
        </div>
      )}
    </div>
  )
}

// Mini sparkline chart for trend
function TrendMiniChart({ data, confidence }) {
  const color = getConfidenceColor(confidence)
  const values = data.map(d => d.value).filter(v => typeof v === 'number' && !isNaN(v))

  if (values.length < 2) return null

  const min = Math.min(...values)
  const max = Math.max(...values)
  const range = max - min || 1

  const points = values.map((v, i) => {
    const y = ((v - min) / range) * 40 + 4
    const x = (i / (values.length - 1)) * 60
    return `${x},${y}`
  })

  return (
    <svg className="okr-trend-chart" viewBox="0 0 60 48" preserveAspectRatio="none">
      <polyline
        points={points.join(' ')}
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

// Key Result Card (collapsed)
function KeyResultCard({ kr, okrId, onEdit, onLinkBet, onLinkMetric }) {
  const [isHovering, setIsHovering] = useState(false)

  return (
    <div
      className="okr-key-result"
      onMouseEnter={() => setIsHovering(true)}
      onMouseLeave={() => setIsHovering(false)}
    >
      <div className="okr-kr-header">
        <div className="okr-kr-info">
          <h4 className="okr-kr-title">{kr.title}</h4>
          <p className="okr-kr-desc">{kr.description}</p>
        </div>
        <div className="okr-kr-confidence" style={{ color: getConfidenceColor(kr.confidence) }}>
          {kr.confidence === 'on-track' && <CheckCircle size={16} />}
          {kr.confidence === 'at-risk' && <AlertCircle size={16} />}
          {kr.confidence === 'off-track' && <AlertCircle size={16} />}
        </div>
      </div>

      <div className="okr-kr-body">
        <div className="okr-kr-progress">
          <ProgressBar
            current={kr.current}
            target={kr.target}
            confidence={kr.confidence}
            unit={kr.unit}
            showValue={true}
          />
        </div>

        <div className="okr-kr-trend">
          {kr.history && <TrendMiniChart data={kr.history} confidence={kr.confidence} />}
          <div className="okr-kr-trend-label">
            <span className="okr-kr-trend-icon">
              {getTrendIcon(kr.trend)}
            </span>
            <span className="okr-kr-trend-text">{kr.progress}% progress</span>
          </div>
        </div>

        {/* Linked Bets */}
        {kr.linkedBets && kr.linkedBets.filter(id => id && id !== null).length > 0 && (
          <div className="okr-kr-links">
            <button
              className="okr-kr-link-badge"
              onClick={(e) => {
                e.stopPropagation()
                onLinkBet({ okrId, kr })
              }}
            >
              <Link2 size={12} />
              {kr.linkedBets.filter(id => id && id !== null).length} bet{kr.linkedBets.filter(id => id && id !== null).length !== 1 ? 's' : ''}
            </button>
          </div>
        )}

        {(!kr.linkedBets || kr.linkedBets.filter(id => id && id !== null).length === 0) && (
          <button
            className="okr-kr-link-badge-empty"
            onClick={(e) => {
              e.stopPropagation()
              onLinkBet({ okrId, kr })
            }}
          >
            <Plus size={12} />
            Link bet
          </button>
        )}

        {/* Proxy Metrics */}
        {/* Proxy metrics now shown at bet level - removed KR-level proxy metrics UI */}
      </div>

      {isHovering && (
        <button className="okr-kr-edit-btn" onClick={() => onEdit(kr, okrId)} title="Edit KR">
          <Edit3 size={14} />
        </button>
      )}
    </div>
  )
}

// OKR Card (main summary card)
function OKRCard({ okr, onExpand, isExpanded, onEdit, onLinkBet, onLinkMetric, onDeleteOKR }) {
  const [isHovering, setIsHovering] = useState(false)

  return (
    <div
      className="okr-card"
      style={{
        borderLeftColor: getConfidenceColor(okr.confidence),
        borderLeftWidth: '4px'
      }}
    >
      <div className="okr-card-header">
        <button
          className="okr-expand-btn"
          onClick={() => onExpand(okr.id)}
          aria-expanded={isExpanded}
        >
          {isExpanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </button>

        <div className="okr-card-title-block">
          <h3 className="okr-card-title">{okr.title}</h3>
          <p className="okr-card-desc">{okr.description}</p>
        </div>

        <div className="okr-card-meta">
          <div className="okr-confidence-badge" style={{ borderColor: getConfidenceColor(okr.confidence) }}>
            <span style={{ color: getConfidenceColor(okr.confidence) }}>
              {getConfidenceLabel(okr.confidence)}
            </span>
          </div>
          <button
            className="okr-card-delete-btn"
            onClick={() => onDeleteOKR(okr.id)}
            title="Delete OKR"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="okr-card-progress-section">
        <div className="okr-card-progress-stat">
          <span className="okr-stat-label">Overall Progress</span>
          <div className="okr-stat-value">{okr.progress}%</div>
          <ProgressBar
            current={okr.progress}
            target={100}
            confidence={okr.confidence}
            showValue={false}
          />
        </div>

        <div className="okr-card-details">
          <div className="okr-detail-item">
            <User size={14} />
            <span>{okr.owner}</span>
          </div>
          <div className="okr-detail-item">
            <Calendar size={14} />
            <span>{okr.period}</span>
          </div>
          {okr.linkedBets.length > 0 && (
            <div className="okr-detail-item">
              <Zap size={14} />
              <span>{okr.linkedBets.length} bets</span>
            </div>
          )}
        </div>
      </div>

      {isExpanded && (
        <div className="okr-card-expanded">
          <div className="okr-key-results-section">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h4 className="okr-kr-section-title">Key Results</h4>
              <button
                className="btn btn-secondary"
                onClick={() => onEdit({ ...okr, isNewKR: true })}
                style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px', padding: '4px 8px' }}
              >
                <Plus size={14} />
                Add KR
              </button>
            </div>
            <div className="okr-key-results-list">
              {okr.keyResults.map(kr => (
                <KeyResultCard
                  key={kr.id}
                  kr={kr}
                  okrId={okr.id}
                  onEdit={onEdit}
                  onLinkBet={onLinkBet}
                  onLinkMetric={onLinkMetric}
                />
              ))}
            </div>
          </div>

          {okr.linkedBets.length > 0 && (
            <div className="okr-linked-bets-section">
              <h4 className="okr-linked-bets-title">Linked Bets</h4>
              <div className="okr-linked-bets-list">
                {okr.linkedBets.map(bet => (
                  <div key={bet} className="okr-linked-bet-pill">
                    {bet}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// Bet Link Dropdown
function BetLinkDropdown({ okrId, kr, bets, onLink, onUnlink, onClose, betsConfig = {}, onConfigureBet }) {
  // Filter out null/undefined values from linkedBets
  const validLinkedBets = (kr.linkedBets || []).filter(id => id && id !== null)
  const unlinkedBets = bets.filter(bet => !validLinkedBets.includes(bet.name))
  const hasLinkedBets = validLinkedBets.length > 0
  const [expandedBet, setExpandedBet] = useState(null)

  return (
    <div className="link-panel link-panel-bets">
      <div className="link-panel-header">
        <div className="link-panel-title-section">
          <FileText size={18} className="link-panel-icon" />
          <h3 className="link-panel-title">Manage Bets</h3>
        </div>
        <button className="link-panel-close" onClick={onClose} title="Close">
          <X size={20} />
        </button>
      </div>

      <div className="link-panel-content">
        {/* Currently Linked Bets */}
        {hasLinkedBets && (
          <div className="link-section">
            <div className="link-section-header">
              <span className="link-section-title">Active Links</span>
              <span className="link-section-badge">{kr.linkedBets.length}</span>
            </div>
            <div className="link-items-active">
              {validLinkedBets.map(betName => {
                const bet = bets.find(b => b.name === betName)
                const betConfigData = betsConfig[betName] || {}
                const proxyMetrics = betConfigData.proxyMetrics || []
                const isExpanded = expandedBet === betName

                return bet ? (
                  <div key={betName} className="link-item-active bet-item-with-metrics">
                    <div className="bet-item-header">
                      <button
                        className="link-item-content-link"
                        onClick={() => {
                          // Navigate to bet if it has a path
                          if (bet.path) {
                            window.location.href = `/#/bets?path=${encodeURIComponent(bet.path)}`
                          }
                        }}
                        title={`Open ${bet.name}`}
                      >
                        <FileText size={16} className="link-item-icon" />
                        <span className="link-item-name">{bet.name}</span>
                      </button>
                      <button
                        className="bet-config-btn"
                        onClick={() => onConfigureBet(betName)}
                        title="Configure proxy metrics"
                      >
                        <BarChart2 size={14} />
                        {proxyMetrics.length > 0 ? proxyMetrics.length : 'Add'}
                      </button>
                      {proxyMetrics.length > 0 && (
                        <button
                          className="bet-expand-btn"
                          onClick={() => setExpandedBet(isExpanded ? null : betName)}
                          title="Show proxy metrics"
                        >
                          <ChevronDown size={14} style={{ transform: isExpanded ? 'rotate(180deg)' : 'none' }} />
                        </button>
                      )}
                      <button
                        className="link-item-remove"
                        onClick={() => onUnlink(okrId, kr.id, betName)}
                        title="Remove"
                      >
                        <X size={16} />
                      </button>
                    </div>
                    {isExpanded && proxyMetrics.length > 0 && (
                      <div className="bet-metrics-list">
                        {proxyMetrics.map((pm, idx) => (
                          <div key={idx} className="bet-metric-item">
                            <span className="metric-name">{pm.metricName || pm.metricId}</span>
                            <span className="metric-factor">×{pm.conversionFactor}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : null
              })}
            </div>
          </div>
        )}

        {/* Available Bets to Link */}
        {unlinkedBets.length > 0 && (
          <div className="link-section">
            <div className="link-section-header">
              <span className="link-section-title">Available Bets</span>
              <span className="link-section-badge">{unlinkedBets.length}</span>
            </div>
            <div className="link-items-available">
              {unlinkedBets.map(bet => (
                <button
                  key={bet.name}
                  className="link-item-available"
                  onClick={() => onLink(okrId, kr.id, bet.name)}
                >
                  <FileText size={16} className="link-item-icon" />
                  <span className="link-item-name">{bet.name}</span>
                  <span className="link-item-add">+</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Empty State */}
        {unlinkedBets.length === 0 && !hasLinkedBets && (
          <div className="link-empty-state">
            <FileText size={32} className="link-empty-icon" />
            <p className="link-empty-text">No bets available</p>
            <p className="link-empty-desc">All bets are already linked</p>
          </div>
        )}
      </div>
    </div>
  )
}

// Metric Link Dropdown
function MetricLinkDropdown({ okrId, kr, metrics, onLink, onUnlink, onClose }) {
  const [showForm, setShowForm] = useState(false)
  const [selectedMetric, setSelectedMetric] = useState(null)
  const [conversionFactor, setConversionFactor] = useState('')
  const [currentValue, setCurrentValue] = useState('')
  const [loadingValue, setLoadingValue] = useState(false)
  const [valueError, setValueError] = useState(null)

  const linkedMetricsData = kr.proxyMetrics || []
  const hasLinkedMetrics = linkedMetricsData.length > 0
  const unlinkedMetrics = metrics.filter(m => !linkedMetricsData.some(pm => typeof pm === 'string' ? pm === m.id : pm.metricId === m.id))

  // Fetch the latest metric value from dbt
  const fetchMetricValue = async (metric) => {
    setLoadingValue(true)
    setValueError(null)
    try {
      const response = await fetch(`/api/metrics/dbt/latest?metricName=${encodeURIComponent(metric.name)}`)
      if (!response.ok) {
        throw new Error('Failed to fetch metric value')
      }
      const data = await response.json()
      if (data.value !== null && data.value !== undefined) {
        setCurrentValue(data.value.toString())
      } else {
        setValueError('No data available for this metric')
      }
    } catch (err) {
      setValueError(`Could not load metric value: ${err.message}`)
      console.error('Error fetching metric value:', err)
    } finally {
      setLoadingValue(false)
    }
  }

  const handleSelectMetric = (metric) => {
    setSelectedMetric(metric)
    setShowForm(true)
    setCurrentValue('')
    setConversionFactor('')
    setValueError(null)
    // Fetch the latest value for this metric
    fetchMetricValue(metric)
  }

  const handleAddMetric = () => {
    if (!selectedMetric || !conversionFactor) {
      alert('Please select a metric and enter a conversion factor')
      return
    }

    if (!currentValue) {
      alert('Please enter the baseline value for this metric')
      return
    }

    const metricData = {
      metricId: selectedMetric.id,
      metricName: selectedMetric.name,
      conversionFactor: parseFloat(conversionFactor),
      baselineValue: parseFloat(currentValue), // Capture as baseline at time of linking
      currentValue: parseFloat(currentValue), // Current value starts same as baseline
      unit: selectedMetric.unit || '',
      baselineDate: new Date().toISOString()
    }

    onLink(okrId, kr.id, metricData)
    setShowForm(false)
    setSelectedMetric(null)
    setConversionFactor('')
    setCurrentValue('')
  }

  return (
    <div className="link-panel link-panel-metrics">
      <div className="link-panel-header">
        <div className="link-panel-title-section">
          <BarChart2 size={18} className="link-panel-icon" />
          <h3 className="link-panel-title">Proxy Metrics</h3>
          <span className="link-panel-subtitle">Leading indicators</span>
        </div>
        <button className="link-panel-close" onClick={onClose} title="Close">
          <X size={20} />
        </button>
      </div>

      <div className="link-panel-content">
        {/* Currently Linked Metrics */}
        {hasLinkedMetrics && (
          <div className="link-section">
            <div className="link-section-header">
              <span className="link-section-title">Active Proxy Metrics</span>
              <span className="link-section-badge">{linkedMetricsData.length}</span>
            </div>
            <div className="link-items-active">
              {linkedMetricsData.map((pm, idx) => {
                const metricData = typeof pm === 'string' ? null : pm
                const metric = typeof pm === 'string' ? metrics.find(m => m.id === pm) : metrics.find(m => m.id === pm.metricId)
                const metricName = metricData?.metricName || metric?.name || 'Unknown'
                const factor = metricData?.conversionFactor || 0
                const current = metricData?.currentValue || 0
                const baseline = metricData?.baselineValue || 0
                const calculated = current * factor
                const baselineImpact = baseline * factor
                const contribution = calculated - baselineImpact

                return (
                  <div key={idx} className="link-item-active proxy-metric-item">
                    <div className="proxy-metric-info">
                      <button
                        className="link-item-content-link"
                        onClick={() => {
                          if (metric?.id) {
                            window.location.href = `/#/metrics?id=${encodeURIComponent(metric.id)}`
                          }
                        }}
                        title={`Open ${metricName}`}
                      >
                        <BarChart2 size={16} className="link-item-icon" />
                        <span className="link-item-name">{metricName}</span>
                      </button>
                      {/* Current value calculation */}
                      <div className="proxy-metric-calc">
                        <span className="proxy-value">{current}</span>
                        <span className="proxy-multiply">×</span>
                        <span className="proxy-factor">{factor}</span>
                        <span className="proxy-equals">=</span>
                        <span className="proxy-result">{calculated.toFixed(1)}</span>
                      </div>
                      {/* Contribution to KR (impact since baseline) */}
                      {metricData?.baselineValue !== undefined && (
                        <div className="proxy-metric-contribution">
                          <span className="contrib-label">Contribution:</span>
                          <span className="contrib-value" style={{color: contribution >= 0 ? 'var(--accent-green)' : '#ef4444'}}>
                            {contribution >= 0 ? '+' : ''}{contribution.toFixed(1)} {metricData?.unit || ''}
                          </span>
                          <span className="contrib-detail">(from {baseline.toFixed(1)} to {current.toFixed(1)})</span>
                        </div>
                      )}
                    </div>
                    <button
                      className="link-item-remove"
                      onClick={() => onUnlink(okrId, kr.id, metricData?.metricId || pm)}
                      title="Remove"
                    >
                      <X size={16} />
                    </button>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* Add Metric Form or List */}
        {!showForm ? (
          unlinkedMetrics.length > 0 && (
            <div className="link-section">
              <div className="link-section-header">
                <span className="link-section-title">Add Proxy Metric</span>
              </div>
              <div className="link-items-available">
                {unlinkedMetrics.map(metric => (
                  <button
                    key={metric.id}
                    className="link-item-available"
                    onClick={() => handleSelectMetric(metric)}
                  >
                    <BarChart2 size={16} className="link-item-icon" />
                    <span className="link-item-name">{metric.name}</span>
                    <span className="link-item-add">+</span>
                  </button>
                ))}
              </div>
            </div>
          )
        ) : (
          <div className="link-section">
            <div className="link-section-header">
              <span className="link-section-title">Configure Proxy Metric</span>
            </div>
            <div className="proxy-metric-form">
              <div className="form-field">
                <label>Metric: <strong>{selectedMetric?.name}</strong></label>
              </div>

              <div className="form-field">
                <label>Baseline Value {loadingValue && <Loader2 size={14} className="inline-loader" />}</label>
                <p className="form-explanation">Starting value at the time you link this metric</p>
                {valueError && <div className="form-error">{valueError}</div>}
                <input
                  type="number"
                  placeholder="e.g., 50 (uplifts onboarded)"
                  value={currentValue}
                  onChange={(e) => setCurrentValue(e.target.value)}
                  step="0.1"
                  disabled={loadingValue}
                />
                {currentValue && !loadingValue && (
                  <div className="form-hint">Fetched from latest dbt metric value</div>
                )}
              </div>

              <div className="form-field">
                <label>Conversion Factor</label>
                <div className="conversion-help">
                  <p>How much impact does 1 unit of this metric have on your KR?</p>
                  <p className="example">e.g., 1 uplift = 1.5 hours saved</p>
                </div>
                <input
                  type="number"
                  placeholder="e.g., 1.5"
                  value={conversionFactor}
                  onChange={(e) => setConversionFactor(e.target.value)}
                  step="0.1"
                />
              </div>

              {currentValue && conversionFactor && (
                <div className="proxy-calculation">
                  <p>
                    <strong>{currentValue}</strong> ×{' '}
                    <strong>{conversionFactor}</strong> ={' '}
                    <strong className="result">{(parseFloat(currentValue) * parseFloat(conversionFactor)).toFixed(1)}</strong>
                  </p>
                </div>
              )}

              <div className="form-actions">
                <button
                  className="btn btn-secondary"
                  onClick={() => {
                    setShowForm(false)
                    setSelectedMetric(null)
                    setConversionFactor('')
                    setCurrentValue('')
                  }}
                >
                  Cancel
                </button>
                <button className="btn btn-primary" onClick={handleAddMetric}>
                  Add Metric
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Empty State */}
        {unlinkedMetrics.length === 0 && !hasLinkedMetrics && !showForm && (
          <div className="link-empty-state">
            <BarChart2 size={32} className="link-empty-icon" />
            <p className="link-empty-text">No metrics available</p>
            <p className="link-empty-desc">All metrics are already linked</p>
          </div>
        )}
      </div>
    </div>
  )
}

// Main OKRs Page Component
function OKRsPage({ structure, onNavigate, refreshKey, demoMode }) {
  const [okrs, setOkrs] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [expandedOKRs, setExpandedOKRs] = useState(new Set())
  const [viewMode, setViewMode] = useState(() => {
    const params = new URLSearchParams(window.location.search)
    return params.get('view') || 'active'
  })
  const [searchQuery, setSearchQuery] = useState('')
  const [ownerFilter, setOwnerFilter] = useState('all')
  const [editingItem, setEditingItem] = useState(null)
  const [showNewOKRForm, setShowNewOKRForm] = useState(false)
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    period: 'Q1 2026',
    owner: ''
  })
  const [ownerSearch, setOwnerSearch] = useState('')
  const [ownerSuggestions, setOwnerSuggestions] = useState([])
  const [showOwnerDropdown, setShowOwnerDropdown] = useState(false)
  const [ownerSearchLoading, setOwnerSearchLoading] = useState(false)
  const ownerSearchTimeoutRef = useRef(null)
  const ownerSearchCacheRef = useRef(new Map())
  const [showKRForm, setShowKRForm] = useState(false)
  const [currentOKRId, setCurrentOKRId] = useState(null)
  const [krFormData, setKRFormData] = useState({
    title: '',
    description: '',
    target: '',
    current: 0,
    unit: '%'
  })
  const [editingKR, setEditingKR] = useState(null) // { okrId, kr } or null
  const [editKRFormData, setEditKRFormData] = useState({
    title: '',
    description: '',
    target: 0,
    current: 0,
    unit: '%',
    confidence: 'on-track',
    trend: 'flat'
  })
  const [editingProxyMetric, setEditingProxyMetric] = useState(null) // { okrId, krId, metricId, currentValue, conversionFactor }
  const [availableBets, setAvailableBets] = useState([])
  const [linkingKR, setLinkingKR] = useState(null) // { okrId, kr } or null
  const [metricProducts, setMetricProducts] = useState([])
  const [linkingMetricToKR, setLinkingMetricToKR] = useState(null) // { okrId, kr } or null
  const [betsConfig, setBetsConfig] = useState({}) // { betName: { proxyMetrics: [...] } }
  const [configuringBet, setConfiguringBet] = useState(null) // betName being configured
  const [betMetricForm, setBetMetricForm] = useState({
    selectedMetric: null,
    conversionFactor: '',
    currentValue: '',
    baselineValue: '',
    startDate: ''
  })
  const [loadingMetricValue, setLoadingMetricValue] = useState(false)
  const [loadingHistoricalValue, setLoadingHistoricalValue] = useState(false)

  // Update URL when view mode changes
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    params.set('view', viewMode)
    window.history.replaceState({}, '', `?${params.toString()}`)
  }, [viewMode])

  // Fetch OKRs, bets, metrics, and bets configuration
  useEffect(() => {
    fetchOKRs()
    fetchBets()
    fetchMetrics()
    fetchBetsConfig()
  }, [refreshKey])

  const fetchOKRs = async () => {
    setLoading(true)
    setError(null)

    if (demoMode) {
      setOkrs(DEMO_OKRS)
      setLoading(false)
      return
    }

    try {
      const response = await fetch('/api/okrs', {
        headers: { 'X-PM-User': 'current-user' }
      })
      if (!response.ok) throw new Error('Failed to fetch OKRs')
      const data = await response.json()
      setOkrs(data.okrs || [])
    } catch (err) {
      setError(err.message)
      setOkrs([])
    } finally {
      setLoading(false)
    }
  }

  const fetchBets = async () => {
    try {
      const response = await fetch('/api/bets')
      if (!response.ok) throw new Error('Failed to fetch bets')
      const allBets = await response.json()
      // Use all bets (they're already from active domains in workspace)
      setAvailableBets(Array.isArray(allBets) ? allBets : [])
    } catch (err) {
      console.error('Error fetching bets:', err)
    }
  }

  const fetchMetrics = async () => {
    try {
      // Fetch from the same source as the Metrics tab (dbt catalog)
      const response = await fetch('/api/metrics/dbt/catalog')
      if (!response.ok) throw new Error('Failed to fetch metrics')
      const data = await response.json()
      // Transform dbt catalog into metric objects with id and name
      const metrics = (data.metrics || []).map(m => ({
        id: m.uniqueId || m.name,
        name: m.name,
        description: m.description,
        unit: ''
      }))
      setMetricProducts(metrics)
    } catch (err) {
      console.error('Error fetching metrics:', err)
      setMetricProducts([])
    }
  }

  const fetchBetsConfig = async () => {
    try {
      const response = await fetch('/api/bets/config')
      if (!response.ok) throw new Error('Failed to fetch bets config')
      const data = await response.json()
      setBetsConfig(data.bets || {})
    } catch (err) {
      console.error('Error fetching bets config:', err)
      setBetsConfig({})
    }
  }

  const handleExpandOKR = (okrId) => {
    const newExpanded = new Set(expandedOKRs)
    if (newExpanded.has(okrId)) {
      newExpanded.delete(okrId)
    } else {
      newExpanded.add(okrId)
    }
    setExpandedOKRs(newExpanded)
  }

  const handleEditOKR = (item, okrId) => {
    if (item.isNewKR) {
      // Opening the form to add a new key result
      setCurrentOKRId(item.id)
      setKRFormData({
        title: '',
        description: '',
        target: '',
        current: 0,
        unit: '%'
      })
      setShowKRForm(true)
    } else if (item.id && okrId) {
      // Editing existing KR
      setEditingKR({ okrId, kr: item })
      setEditKRFormData({
        title: item.title,
        description: item.description,
        target: item.target,
        current: item.current,
        unit: item.unit,
        confidence: item.confidence,
        trend: item.trend
      })
    } else {
      setEditingItem(item)
    }
  }

  const handleCreateKeyResult = async () => {
    if (!krFormData.title.trim()) {
      alert('Key Result title is required')
      return
    }

    if (!krFormData.target || isNaN(krFormData.target)) {
      alert('Target value is required and must be a number')
      return
    }

    try {
      const keyResult = {
        title: krFormData.title,
        description: krFormData.description,
        target: parseFloat(krFormData.target),
        current: parseFloat(krFormData.current) || 0,
        unit: krFormData.unit,
        trend: 'neutral',
        progress: (parseFloat(krFormData.current) / parseFloat(krFormData.target)) * 100,
        confidence: 'on-track'
      }

      // Save to API
      const response = await fetch(`/api/okrs/${currentOKRId}/keyResults`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-PM-User': localStorage.getItem('pmUser') || 'current-user'
        },
        body: JSON.stringify({ keyResult })
      })

      if (!response.ok) throw new Error('Failed to create key result')

      const { okr: updatedOKR } = await response.json()

      // Update local state
      const updatedOkrs = okrs.map(okr =>
        okr.id === currentOKRId ? updatedOKR : okr
      )

      setOkrs(updatedOkrs)
      setShowKRForm(false)
      setKRFormData({
        title: '',
        description: '',
        target: '',
        current: 0,
        unit: '%'
      })
      setCurrentOKRId(null)
    } catch (err) {
      alert('Error creating key result: ' + err.message)
    }
  }

  const handleUpdateKeyResult = async () => {
    if (!editKRFormData.title.trim()) {
      alert('Title is required')
      return
    }

    if (!editKRFormData.target || isNaN(editKRFormData.target)) {
      alert('Target must be a number')
      return
    }

    if (editKRFormData.current === undefined || isNaN(editKRFormData.current)) {
      alert('Current value must be a number')
      return
    }

    try {
      const response = await fetch(`/api/okrs/${editingKR.okrId}/keyResults`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-PM-User': localStorage.getItem('pmUser') || 'current-user'
        },
        body: JSON.stringify({
          keyResult: {
            id: editingKR.kr.id,
            ...editKRFormData,
            linkedBets: editingKR.kr.linkedBets || [],
            proxyMetrics: editingKR.kr.proxyMetrics || []
          }
        })
      })

      if (!response.ok) throw new Error('Failed to update Key Result')

      const { okr } = await response.json()

      // Update local state
      setOkrs(prevOkrs => prevOkrs.map(o => o.id === okr.id ? okr : o))

      // Close modal
      setEditingKR(null)
    } catch (err) {
      alert('Error updating Key Result: ' + err.message)
    }
  }

  const handleCreateOKR = async () => {
    if (!formData.title.trim()) {
      alert('OKR title is required')
      return
    }

    try {
      const response = await fetch('/api/okrs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData)
      })

      if (!response.ok) throw new Error('Failed to create OKR')

      const newOKR = await response.json()

      // Add to local state
      setOkrs([newOKR, ...okrs])
      setShowNewOKRForm(false)
      setFormData({
        title: '',
        description: '',
        period: 'Q1 2026',
        owner: ''
      })
      setOwnerSearch('')
    } catch (err) {
      alert('Error creating OKR: ' + err.message)
    }
  }

  const handleCancelForm = () => {
    setShowNewOKRForm(false)
    setFormData({
      title: '',
      description: '',
      period: 'Q1 2026',
      owner: ''
    })
    setOwnerSearch('')
    setShowOwnerDropdown(false)
  }

  const handleOwnerSearch = async (query) => {
    setOwnerSearch(query)

    if (!query.trim()) {
      setOwnerSuggestions([])
      setShowOwnerDropdown(false)
      setOwnerSearchLoading(false)
      return
    }

    // Clear previous timeout
    if (ownerSearchTimeoutRef.current) {
      clearTimeout(ownerSearchTimeoutRef.current)
    }

    // Check client-side cache first
    const cacheKey = query.toLowerCase()
    const cached = ownerSearchCacheRef.current.get(cacheKey)
    if (cached) {
      setOwnerSuggestions(cached)
      setShowOwnerDropdown(cached.length > 0)
      return
    }

    // Debounce API call (wait 300ms before sending request)
    setOwnerSearchLoading(true)
    ownerSearchTimeoutRef.current = setTimeout(async () => {
      try {
        const response = await fetch(`/api/users/search?q=${encodeURIComponent(query)}`)
        const data = await response.json()

        const users = data.users || []
        // Cache the results
        ownerSearchCacheRef.current.set(cacheKey, users)

        setOwnerSuggestions(users)
        setShowOwnerDropdown(users.length > 0)
      } catch (err) {
        console.error('Error searching users:', err)
        setOwnerSuggestions([])
        setShowOwnerDropdown(false)
      } finally {
        setOwnerSearchLoading(false)
      }
    }, 300) // 300ms debounce
  }

  const handleSelectOwner = (user) => {
    // Handle both string (fallback) and object (API response) formats
    const userName = typeof user === 'string' ? user : (user.name || user.displayName)
    setFormData({...formData, owner: userName})
    setOwnerSearch(userName)
    setShowOwnerDropdown(false)
  }

  const handleConfigureBet = (betName) => {
    setConfiguringBet(betName)
    setBetMetricForm({
      selectedMetric: null,
      conversionFactor: '',
      currentValue: '',
      baselineValue: ''
    })
  }

  const fetchBetMetricValue = async (metric) => {
    setLoadingMetricValue(true)
    try {
      const response = await fetch(`/api/metrics/dbt/latest?metricName=${encodeURIComponent(metric.name)}`)
      if (!response.ok) throw new Error('Failed to fetch metric value')
      const data = await response.json()
      if (data.value !== null && data.value !== undefined) {
        setBetMetricForm(prev => ({
          ...prev,
          currentValue: data.value.toString(),
          baselineValue: data.value.toString()
        }))
      }
    } catch (err) {
      console.error('Error fetching metric value:', err)
    } finally {
      setLoadingMetricValue(false)
    }
  }

  const handleSelectBetMetric = (metric) => {
    setBetMetricForm(prev => ({
      ...prev,
      selectedMetric: metric,
      currentValue: '',
      baselineValue: '',
      startDate: ''
    }))
    // Fetch current value immediately
    fetchBetMetricValue(metric)
  }

  const handleStartDateChange = async (date) => {
    setBetMetricForm(prev => ({
      ...prev,
      startDate: date,
      baselineValue: ''
    }))

    if (!date || !betMetricForm.selectedMetric) return

    setLoadingHistoricalValue(true)
    try {
      // Fetch metric value at the start date
      const response = await fetch(
        `/api/metrics/dbt/latest?metricName=${encodeURIComponent(betMetricForm.selectedMetric.name)}&date=${encodeURIComponent(date)}`
      )
      if (!response.ok) throw new Error('Failed to fetch metric value')
      const data = await response.json()
      if (data.value !== null && data.value !== undefined) {
        setBetMetricForm(prev => ({
          ...prev,
          baselineValue: data.value.toString()
        }))
      }
    } catch (err) {
      console.error('Error fetching historical metric value:', err)
    } finally {
      setLoadingHistoricalValue(false)
    }
  }

  const handleAddBetProxyMetric = async () => {
    if (!configuringBet || !betMetricForm.selectedMetric || !betMetricForm.conversionFactor || !betMetricForm.startDate) {
      alert('Please select a metric, set a start date, and enter a conversion factor')
      return
    }

    const newMetric = {
      metricId: betMetricForm.selectedMetric.id,
      metricName: betMetricForm.selectedMetric.name,
      conversionFactor: parseFloat(betMetricForm.conversionFactor),
      currentValue: parseFloat(betMetricForm.currentValue) || 0,
      baselineValue: parseFloat(betMetricForm.baselineValue) || 0,
      startDate: betMetricForm.startDate,
      unit: betMetricForm.selectedMetric.unit || ''
    }

    const existingConfig = betsConfig[configuringBet] || {}
    const existingMetrics = existingConfig.proxyMetrics || []
    const updatedMetrics = [...existingMetrics, newMetric]

    await updateBetProxyMetrics(configuringBet, updatedMetrics)
    setBetMetricForm({
      selectedMetric: null,
      conversionFactor: '',
      currentValue: '',
      baselineValue: '',
      startDate: ''
    })
  }

  const handleRemoveBetProxyMetric = async (metricId) => {
    if (!configuringBet) return

    const existingConfig = betsConfig[configuringBet] || {}
    const existingMetrics = existingConfig.proxyMetrics || []
    const updatedMetrics = existingMetrics.filter(m => m.metricId !== metricId)

    await updateBetProxyMetrics(configuringBet, updatedMetrics)
  }

  const linkBetToKR = async (okrId, krId, betId) => {
    try {
      const okr = okrs.find(o => o.id === okrId)
      const kr = okr.keyResults.find(k => k.id === krId)

      const updatedLinkedBets = [...(kr.linkedBets || []), betId]

      const response = await fetch(`/api/okrs/${okrId}/keyResults`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-PM-User': localStorage.getItem('pmUser') || 'current-user'
        },
        body: JSON.stringify({
          keyResult: {
            id: krId,
            linkedBets: updatedLinkedBets
          }
        })
      })

      if (!response.ok) throw new Error('Failed to link bet')

      const { okr: updatedOKR } = await response.json()
      setOkrs(prevOkrs => prevOkrs.map(o => o.id === updatedOKR.id ? updatedOKR : o))
      setLinkingKR(null)
    } catch (err) {
      alert('Error linking bet: ' + err.message)
    }
  }

  const unlinkBetFromKR = async (okrId, krId, betId) => {
    try {
      const okr = okrs.find(o => o.id === okrId)
      const kr = okr.keyResults.find(k => k.id === krId)

      const updatedLinkedBets = (kr.linkedBets || []).filter(id => id !== betId)

      const response = await fetch(`/api/okrs/${okrId}/keyResults`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-PM-User': localStorage.getItem('pmUser') || 'current-user'
        },
        body: JSON.stringify({
          keyResult: {
            id: krId,
            linkedBets: updatedLinkedBets
          }
        })
      })

      if (!response.ok) throw new Error('Failed to unlink bet')

      const { okr: updatedOKR } = await response.json()
      setOkrs(prevOkrs => prevOkrs.map(o => o.id === updatedOKR.id ? updatedOKR : o))
    } catch (err) {
      alert('Error unlinking bet: ' + err.message)
    }
  }

  const linkMetricToKR = async (okrId, krId, metricData) => {
    try {
      const okr = okrs.find(o => o.id === okrId)
      const kr = okr.keyResults.find(k => k.id === krId)

      // metricData can be either a string (old format) or an object with metric info
      const updatedProxyMetrics = [...(kr.proxyMetrics || []), metricData]

      const response = await fetch(`/api/okrs/${okrId}/keyResults`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-PM-User': localStorage.getItem('pmUser') || 'current-user'
        },
        body: JSON.stringify({
          keyResult: {
            id: krId,
            proxyMetrics: updatedProxyMetrics
          }
        })
      })

      if (!response.ok) throw new Error('Failed to link metric')

      const { okr: updatedOKR } = await response.json()
      setOkrs(prevOkrs => prevOkrs.map(o => o.id === updatedOKR.id ? updatedOKR : o))
      setLinkingMetricToKR(null)
    } catch (err) {
      alert('Error linking metric: ' + err.message)
    }
  }

  const unlinkMetricFromKR = async (okrId, krId, metricId) => {
    try {
      const okr = okrs.find(o => o.id === okrId)
      const kr = okr.keyResults.find(k => k.id === krId)

      // metricId can be either a string (old format) or part of an object
      const updatedProxyMetrics = (kr.proxyMetrics || []).filter(pm => {
        // If pm is a string, compare directly
        if (typeof pm === 'string') return pm !== metricId
        // If pm is an object, check if metricId matches the metricId property
        return typeof metricId === 'string' ? pm.metricId !== metricId : pm.metricId !== metricId
      })

      const response = await fetch(`/api/okrs/${okrId}/keyResults`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-PM-User': localStorage.getItem('pmUser') || 'current-user'
        },
        body: JSON.stringify({
          keyResult: {
            id: krId,
            proxyMetrics: updatedProxyMetrics
          }
        })
      })

      if (!response.ok) throw new Error('Failed to unlink metric')

      const { okr: updatedOKR } = await response.json()
      setOkrs(prevOkrs => prevOkrs.map(o => o.id === updatedOKR.id ? updatedOKR : o))
    } catch (err) {
      alert('Error unlinking metric: ' + err.message)
    }
  }

  const updateBetProxyMetrics = async (betName, proxyMetrics) => {
    try {
      const response = await fetch(`/api/bets/${encodeURIComponent(betName)}/config`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-PM-User': localStorage.getItem('pmUser') || 'current-user'
        },
        body: JSON.stringify({
          proxyMetrics
        })
      })

      if (!response.ok) throw new Error('Failed to update bet config')

      // Refresh bets config
      const configResponse = await fetch('/api/bets/config')
      if (configResponse.ok) {
        const data = await configResponse.json()
        setBetsConfig(data.bets || {})
      }
    } catch (err) {
      alert('Error updating bet proxy metrics: ' + err.message)
    }
  }

  const handleDeleteKeyResult = async (okrId, krId) => {
    if (!window.confirm('Are you sure you want to delete this Key Result? This cannot be undone.')) {
      return
    }

    try {
      const response = await fetch(`/api/okrs/${okrId}/keyResults/${krId}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          'X-PM-User': localStorage.getItem('pmUser') || 'current-user'
        }
      })

      if (!response.ok) throw new Error('Failed to delete Key Result')

      const { okr } = await response.json()
      setOkrs(prevOkrs => prevOkrs.map(o => o.id === okr.id ? okr : o))
      setEditingKR(null)
    } catch (err) {
      alert('Error deleting Key Result: ' + err.message)
    }
  }

  const handleDeleteOKR = async (okrId) => {
    if (!window.confirm('Are you sure you want to delete this OKR? This cannot be undone.')) {
      return
    }

    try {
      const response = await fetch(`/api/okrs/${okrId}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          'X-PM-User': localStorage.getItem('pmUser') || 'current-user'
        }
      })

      if (!response.ok) throw new Error('Failed to delete OKR')

      setOkrs(prevOkrs => prevOkrs.filter(o => o.id !== okrId))
      setExpandedOKRs(prev => {
        const newSet = new Set(prev)
        newSet.delete(okrId)
        return newSet
      })
    } catch (err) {
      alert('Error deleting OKR: ' + err.message)
    }
  }

  // Filter OKRs based on view and search
  const filteredOKRs = useMemo(() => {
    let filtered = okrs.filter(okr => {
      if (viewMode === 'active') return okr.status === 'active'
      if (viewMode === 'planning') return okr.status === 'planning'
      if (viewMode === 'archive') return okr.status === 'archived'
      return true
    })

    if (ownerFilter !== 'all') {
      filtered = filtered.filter(okr => okr.owner === ownerFilter)
    }

    if (searchQuery) {
      const q = searchQuery.toLowerCase()
      filtered = filtered.filter(okr =>
        okr.title.toLowerCase().includes(q) ||
        okr.description.toLowerCase().includes(q) ||
        okr.keyResults.some(kr => kr.title.toLowerCase().includes(q))
      )
    }

    return filtered
  }, [okrs, viewMode, ownerFilter, searchQuery])


  // Get unique owners from existing OKRs (for filter dropdown only)
  const owners = useMemo(() => {
    const unique = new Set(okrs.map(o => o.owner))
    return Array.from(unique).sort()
  }, [okrs])

  // Get current period
  const currentPeriod = useMemo(() => {
    const periods = new Set(okrs.map(o => o.period))
    return Array.from(periods).sort().reverse()[0] || 'Q1 2026'
  }, [okrs])

  if (loading) {
    return (
      <div className="okrs-page okrs-page-loading">
        <div className="okrs-loading-spinner">
          <Loader2 size={32} className="okrs-spinner-icon" />
          <p>Loading OKRs...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="okrs-page">
      {/* Header */}
      <div className="content-header">
        <div className="content-header-left">
          <Target size={24} className="okrs-icon" />
          <div>
            <h1 className="content-title">OKRs</h1>
            <p className="content-subtitle">{currentPeriod} • {filteredOKRs.length} OKRs</p>
          </div>
        </div>

        <div className="content-header-right">
          <button className="btn btn-primary" onClick={() => setShowNewOKRForm(true)}>
            <Plus size={16} />
            New OKR
          </button>
        </div>
      </div>

      {/* Summary Stats */}
      <div className="okrs-summary-section">
        <div className="okrs-summary-stat">
          <div className="okrs-stat-label">On Track</div>
          <div className="okrs-stat-value" style={{ color: 'var(--accent-green)' }}>
            {filteredOKRs.filter(o => o.confidence === 'on-track').length}
          </div>
        </div>
        <div className="okrs-summary-stat">
          <div className="okrs-stat-label">At Risk</div>
          <div className="okrs-stat-value" style={{ color: 'var(--accent-yellow)' }}>
            {filteredOKRs.filter(o => o.confidence === 'at-risk').length}
          </div>
        </div>
        <div className="okrs-summary-stat">
          <div className="okrs-stat-label">Off Track</div>
          <div className="okrs-stat-value" style={{ color: 'var(--accent-red)' }}>
            {filteredOKRs.filter(o => o.confidence === 'off-track').length}
          </div>
        </div>
        <div className="okrs-summary-stat">
          <div className="okrs-stat-label">Avg Progress</div>
          <div className="okrs-stat-value">
            {Math.round(filteredOKRs.reduce((sum, o) => sum + o.progress, 0) / Math.max(filteredOKRs.length, 1))}%
          </div>
        </div>
      </div>

      {/* View Tabs */}
      <div className="okrs-tabs">
        {['active', 'planning', 'archive'].map(tab => (
          <button
            key={tab}
            className={`okrs-tab ${viewMode === tab ? 'active' : ''}`}
            onClick={() => setViewMode(tab)}
          >
            {tab.charAt(0).toUpperCase() + tab.slice(1)}
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="okrs-controls">
        <div className="okrs-search">
          <Search size={16} />
          <input
            type="text"
            placeholder="Search OKRs..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="okrs-search-input"
          />
        </div>

        <div className="okrs-filter">
          <Filter size={16} />
          <select
            value={ownerFilter}
            onChange={(e) => setOwnerFilter(e.target.value)}
            className="okrs-filter-select"
          >
            <option value="all">All Owners</option>
            {owners.map(owner => (
              <option key={owner} value={owner}>{owner}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="okrs-error-state">
          <AlertCircle size={20} />
          <p>{error}</p>
          <button onClick={fetchOKRs} className="btn btn-secondary">Retry</button>
        </div>
      )}

      {/* Empty State */}
      {!loading && filteredOKRs.length === 0 && (
        <div className="okrs-empty-state">
          <Target size={48} />
          <h3>No OKRs found</h3>
          <p>
            {searchQuery
              ? 'Try adjusting your search criteria'
              : `No ${viewMode} OKRs to display`}
          </p>
        </div>
      )}

      {/* OKRs List */}
      <div className="okrs-list">
        {filteredOKRs.map(okr => (
          <OKRCard
            key={okr.id}
            okr={okr}
            isExpanded={expandedOKRs.has(okr.id)}
            onExpand={handleExpandOKR}
            onEdit={handleEditOKR}
            onLinkBet={setLinkingKR}
            onLinkMetric={setLinkingMetricToKR}
            onDeleteOKR={handleDeleteOKR}
          />
        ))}
      </div>

      {/* New OKR Modal */}
      {showNewOKRForm && (
        <div className="okrs-modal-overlay" onClick={handleCancelForm}>
          <div className="okrs-modal" onClick={(e) => e.stopPropagation()}>
            <div className="okrs-modal-header">
              <h2 className="okrs-modal-title">Create New OKR</h2>
              <button
                className="okrs-modal-close"
                onClick={handleCancelForm}
                aria-label="Close"
              >
                <X size={20} />
              </button>
            </div>

            <div className="okrs-modal-body">
              <div className="okrs-form-group">
                <label className="okrs-form-label">OKR Title *</label>
                <input
                  type="text"
                  className="okrs-form-input"
                  placeholder="e.g., Reduce Finance Support Load by 50%"
                  value={formData.title}
                  onChange={(e) => setFormData({...formData, title: e.target.value})}
                  autoFocus
                />
              </div>

              <div className="okrs-form-group">
                <label className="okrs-form-label">Description</label>
                <textarea
                  className="okrs-form-textarea"
                  placeholder="Why does this OKR matter? What problem does it solve?"
                  value={formData.description}
                  onChange={(e) => setFormData({...formData, description: e.target.value})}
                  rows={3}
                />
              </div>

              <div className="okrs-form-row">
                <div className="okrs-form-group">
                  <label className="okrs-form-label">Owner</label>
                  <div className="okrs-form-autocomplete">
                    <input
                      type="text"
                      className="okrs-form-input"
                      placeholder="Search for owner..."
                      value={ownerSearch}
                      onChange={(e) => handleOwnerSearch(e.target.value)}
                      onFocus={() => ownerSearch && setShowOwnerDropdown(true)}
                      autoComplete="off"
                    />
                    {(ownerSearchLoading || (showOwnerDropdown && ownerSuggestions.length > 0)) && (
                      <div className="okrs-autocomplete-dropdown">
                        {ownerSearchLoading ? (
                          <div className="okrs-autocomplete-loading">
                            <Loader2 size={14} className="okrs-spinner" />
                            <span>Searching...</span>
                          </div>
                        ) : (
                          ownerSuggestions.map((suggestion, idx) => {
                            const key = typeof suggestion === 'string' ? suggestion : (suggestion.id || suggestion.name || idx)
                            const name = typeof suggestion === 'string' ? suggestion : suggestion.name
                            const displayName = typeof suggestion === 'string' ? suggestion : (suggestion.displayName || suggestion.name)
                            const email = typeof suggestion === 'object' ? suggestion.email : undefined

                            return (
                              <button
                                key={key}
                                className="okrs-autocomplete-item"
                                onClick={() => handleSelectOwner(suggestion)}
                                type="button"
                                title={email}
                              >
                                <User size={14} />
                                <div className="okrs-autocomplete-item-info">
                                  <div className="okrs-autocomplete-item-name">{displayName}</div>
                                  {email && <div className="okrs-autocomplete-item-email">{email}</div>}
                                </div>
                              </button>
                            )
                          })
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="okrs-form-group">
                  <label className="okrs-form-label">Period</label>
                  <input
                    type="text"
                    className="okrs-form-input"
                    placeholder="e.g., Q1 2026"
                    value={formData.period}
                    onChange={(e) => setFormData({...formData, period: e.target.value})}
                  />
                </div>
              </div>

              <p className="okrs-form-hint">
                You can add key results after creating the OKR
              </p>
            </div>

            <div className="okrs-modal-footer">
              <button
                className="btn btn-secondary"
                onClick={handleCancelForm}
              >
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={handleCreateOKR}
              >
                <Plus size={16} />
                Create OKR
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Key Result Modal */}
      {showKRForm && (
        <div className="okrs-modal-overlay" onClick={() => setShowKRForm(false)}>
          <div className="okrs-modal" onClick={(e) => e.stopPropagation()}>
            <div className="okrs-modal-header">
              <h2 className="okrs-modal-title">Add Key Result</h2>
              <button
                className="okrs-modal-close"
                onClick={() => setShowKRForm(false)}
                aria-label="Close"
              >
                <X size={20} />
              </button>
            </div>

            <div className="okrs-modal-body">
              <div className="okrs-form-group">
                <label className="okrs-form-label">Key Result Title *</label>
                <input
                  type="text"
                  className="okrs-form-input"
                  placeholder="e.g., Launch self-serve cost allocation UI"
                  value={krFormData.title}
                  onChange={(e) => setKRFormData({...krFormData, title: e.target.value})}
                  autoFocus
                />
              </div>

              <div className="okrs-form-group">
                <label className="okrs-form-label">Description</label>
                <textarea
                  className="okrs-form-textarea"
                  placeholder="What does success look like for this key result?"
                  value={krFormData.description}
                  onChange={(e) => setKRFormData({...krFormData, description: e.target.value})}
                  rows={3}
                />
              </div>

              <div className="okrs-form-row">
                <div className="okrs-form-group">
                  <label className="okrs-form-label">Target Value *</label>
                  <input
                    type="number"
                    className="okrs-form-input"
                    placeholder="e.g., 80"
                    value={krFormData.target}
                    onChange={(e) => setKRFormData({...krFormData, target: e.target.value})}
                  />
                </div>

                <div className="okrs-form-group">
                  <label className="okrs-form-label">Current Value</label>
                  <input
                    type="number"
                    className="okrs-form-input"
                    placeholder="e.g., 45"
                    value={krFormData.current}
                    onChange={(e) => setKRFormData({...krFormData, current: e.target.value})}
                  />
                </div>

                <div className="okrs-form-group">
                  <label className="okrs-form-label">Unit</label>
                  <select
                    className="okrs-form-input"
                    value={krFormData.unit.includes('custom:') ? 'custom' : krFormData.unit}
                    onChange={(e) => {
                      if (e.target.value === 'custom') {
                        setKRFormData({...krFormData, unit: 'custom:'})
                      } else {
                        setKRFormData({...krFormData, unit: e.target.value})
                      }
                    }}
                    style={{ appearance: 'auto' }}
                  >
                    <option value="%">% (Percentage)</option>
                    <option value="count">count</option>
                    <option value="$">$ (Currency)</option>
                    <option value="hours">hours</option>
                    <option value="requests/day">requests/day</option>
                    <option value="custom">custom (specify below)</option>
                  </select>

                  {krFormData.unit.startsWith('custom:') && (
                    <input
                      type="text"
                      className="okrs-form-input"
                      placeholder="e.g., revenue/hour, churn rate, NPS score"
                      value={krFormData.unit.replace('custom:', '')}
                      onChange={(e) => setKRFormData({...krFormData, unit: `custom:${e.target.value}`})}
                      style={{ marginTop: '8px' }}
                    />
                  )}
                </div>
              </div>
            </div>

            <div className="okrs-modal-footer">
              <button
                className="btn btn-secondary"
                onClick={() => setShowKRForm(false)}
              >
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={handleCreateKeyResult}
              >
                <Plus size={16} />
                Add Key Result
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Key Result Modal */}
      {editingKR && (
        <div className="okrs-modal-overlay" onClick={() => setEditingKR(null)}>
          <div className="okrs-modal" onClick={(e) => e.stopPropagation()}>
            <div className="okrs-modal-header">
              <h2>Edit Key Result</h2>
              <button className="okrs-modal-close" onClick={() => setEditingKR(null)}>
                <X size={20} />
              </button>
            </div>

            <div className="okrs-modal-body">
              <div className="okrs-form-group">
                <label>Title *</label>
                <input
                  type="text"
                  className="okrs-form-input"
                  value={editKRFormData.title}
                  onChange={(e) => setEditKRFormData({ ...editKRFormData, title: e.target.value })}
                  placeholder="E.g., Reduce manual adjustments by 50%"
                />
              </div>

              <div className="okrs-form-group">
                <label>Description</label>
                <textarea
                  className="okrs-form-textarea"
                  value={editKRFormData.description}
                  onChange={(e) => setEditKRFormData({ ...editKRFormData, description: e.target.value })}
                  rows={3}
                  placeholder="What does success look like?"
                />
              </div>

              <div className="okrs-form-row">
                <div className="okrs-form-group">
                  <label>Current Value *</label>
                  <input
                    type="number"
                    className="okrs-form-input"
                    value={editKRFormData.current}
                    onChange={(e) => setEditKRFormData({ ...editKRFormData, current: parseFloat(e.target.value) })}
                  />
                </div>

                <div className="okrs-form-group">
                  <label>Target *</label>
                  <input
                    type="number"
                    className="okrs-form-input"
                    value={editKRFormData.target}
                    onChange={(e) => setEditKRFormData({ ...editKRFormData, target: parseFloat(e.target.value) })}
                  />
                </div>

                <div className="okrs-form-group">
                  <label>Unit</label>
                  <select
                    className="okrs-form-input"
                    value={editKRFormData.unit.includes('custom:') ? 'custom' : editKRFormData.unit}
                    onChange={(e) => {
                      if (e.target.value === 'custom') {
                        setEditKRFormData({...editKRFormData, unit: 'custom:'})
                      } else {
                        setEditKRFormData({...editKRFormData, unit: e.target.value})
                      }
                    }}
                  >
                    <option value="%">% (Percentage)</option>
                    <option value="count">count</option>
                    <option value="$">$ (Currency)</option>
                    <option value="hours">hours</option>
                    <option value="requests/day">requests/day</option>
                    <option value="custom">custom (specify below)</option>
                  </select>

                  {editKRFormData.unit.startsWith('custom:') && (
                    <input
                      type="text"
                      className="okrs-form-input"
                      placeholder="e.g., revenue/hour, churn rate, NPS score"
                      value={editKRFormData.unit.replace('custom:', '')}
                      onChange={(e) => setEditKRFormData({...editKRFormData, unit: `custom:${e.target.value}`})}
                      style={{ marginTop: '8px' }}
                    />
                  )}
                </div>
              </div>

              <div className="okrs-form-row">
                <div className="okrs-form-group">
                  <label>Confidence</label>
                  <select
                    className="okrs-form-input"
                    value={editKRFormData.confidence}
                    onChange={(e) => setEditKRFormData({ ...editKRFormData, confidence: e.target.value })}
                  >
                    <option value="on-track">On Track</option>
                    <option value="at-risk">At Risk</option>
                    <option value="off-track">Off Track</option>
                  </select>
                </div>

                <div className="okrs-form-group">
                  <label>Trend</label>
                  <select
                    className="okrs-form-input"
                    value={editKRFormData.trend}
                    onChange={(e) => setEditKRFormData({ ...editKRFormData, trend: e.target.value })}
                  >
                    <option value="up">↑ Up</option>
                    <option value="flat">→ Flat</option>
                    <option value="down">↓ Down</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="okrs-modal-footer">
              <button
                className="btn btn-danger"
                onClick={() => {
                  handleDeleteKeyResult(editingKR.okrId, editingKR.kr.id)
                }}
                style={{ marginRight: 'auto' }}
              >
                Delete
              </button>
              <button className="btn btn-secondary" onClick={() => setEditingKR(null)}>
                Cancel
              </button>
              <button className="btn btn-primary" onClick={handleUpdateKeyResult}>
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bet Link Dropdown */}
      {linkingKR && (() => {
        // Get fresh KR data from current okrs state instead of stale snapshot
        const currentOKR = okrs.find(o => o.id === linkingKR.okrId)
        const currentKR = currentOKR?.keyResults.find(k => k.id === linkingKR.kr.id)
        return (
          <>
            <div
              className="goal-link-overlay"
              onClick={() => setLinkingKR(null)}
            />
            <BetLinkDropdown
              okrId={linkingKR.okrId}
              kr={currentKR || linkingKR.kr}
              bets={availableBets}
              onLink={linkBetToKR}
              onUnlink={unlinkBetFromKR}
              onClose={() => setLinkingKR(null)}
              betsConfig={betsConfig}
              onConfigureBet={handleConfigureBet}
            />
          </>
        )
      })()}

      {/* Metric Link Dropdown - Deprecated in favor of bet-level proxy metrics */}
      {false && linkingMetricToKR && (() => {
        // Get fresh KR data from current okrs state instead of stale snapshot
        const currentOKR = okrs.find(o => o.id === linkingMetricToKR.okrId)
        const currentKR = currentOKR?.keyResults.find(k => k.id === linkingMetricToKR.kr.id)
        return (
          <>
            <div
              className="goal-link-overlay"
              onClick={() => setLinkingMetricToKR(null)}
            />
            <MetricLinkDropdown
              okrId={linkingMetricToKR.okrId}
              kr={currentKR || linkingMetricToKR.kr}
              metrics={metricProducts}
              onLink={linkMetricToKR}
              onUnlink={unlinkMetricFromKR}
              onClose={() => setLinkingMetricToKR(null)}
            />
          </>
        )
      })()}

      {/* Configure Bet Proxy Metrics Modal */}
      {configuringBet && (
        <div className="okrs-modal-overlay" onClick={() => setConfiguringBet(null)}>
          <div className="okrs-modal" onClick={(e) => e.stopPropagation()}>
            <div className="okrs-modal-header">
              <h2>Configure Proxy Metrics for "{configuringBet}"</h2>
              <button className="okrs-modal-close" onClick={() => setConfiguringBet(null)}>
                <X size={20} />
              </button>
            </div>

            <div className="okrs-modal-body">
              {/* Currently Linked Metrics */}
              {betsConfig[configuringBet]?.proxyMetrics?.length > 0 && (
                <div className="bet-config-section">
                  <h3 className="section-title">Current Proxy Metrics</h3>
                  <div className="current-metrics-list">
                    {betsConfig[configuringBet].proxyMetrics.map((pm, idx) => (
                      <div key={idx} className="current-metric-item">
                        <div className="metric-info">
                          <span className="metric-name">{pm.metricName}</span>
                          <span className="metric-conversion">×{pm.conversionFactor}</span>
                        </div>
                        <button
                          className="metric-remove-btn"
                          onClick={() => handleRemoveBetProxyMetric(pm.metricId)}
                          title="Remove metric"
                        >
                          <X size={16} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Add New Metric Form */}
              <div className="bet-config-section">
                <h3 className="section-title">Add Proxy Metric</h3>
                <div className="bet-metric-form">
                  <div className="form-field">
                    <label>Select Metric *</label>
                    {!betMetricForm.selectedMetric ? (
                      <div className="metric-selector">
                        {metricProducts.map(metric => (
                          <button
                            key={metric.id}
                            className="metric-option"
                            onClick={() => handleSelectBetMetric(metric)}
                          >
                            <BarChart2 size={14} />
                            {metric.name}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="selected-metric">
                        <div className="selected-label">{betMetricForm.selectedMetric.name}</div>
                        <button
                          className="change-metric-btn"
                          onClick={() => setBetMetricForm(prev => ({ ...prev, selectedMetric: null }))}
                        >
                          Change
                        </button>
                      </div>
                    )}
                  </div>

                  {betMetricForm.selectedMetric && (
                    <>
                      <div className="form-field">
                        <label>Start Date *</label>
                        <p className="form-explanation">When did you start this bet?</p>
                        <input
                          type="date"
                          value={betMetricForm.startDate}
                          onChange={(e) => handleStartDateChange(e.target.value)}
                        />
                      </div>

                      <div className="form-field">
                        <label>Start Date Value {loadingHistoricalValue && <Loader2 size={14} className="inline-loader" />}</label>
                        <p className="form-explanation">Metric value at start date (auto-fetched from dbt)</p>
                        <input
                          type="number"
                          placeholder="e.g., 100"
                          value={betMetricForm.baselineValue}
                          step="0.1"
                          readOnly
                          disabled={loadingHistoricalValue}
                          className="auto-fetched-field"
                        />
                      </div>

                      <div className="form-field">
                        <label>Current Value {loadingMetricValue && <Loader2 size={14} className="inline-loader" />}</label>
                        <p className="form-explanation">Latest value from dbt metric</p>
                        <input
                          type="number"
                          placeholder="e.g., 150"
                          value={betMetricForm.currentValue}
                          step="0.1"
                          readOnly
                          disabled={loadingMetricValue}
                          className="auto-fetched-field"
                        />
                      </div>

                      <div className="form-field">
                        <label>Conversion Factor *</label>
                        <div className="conversion-help">
                          <p>How much impact does 1 unit of this metric have on your KR?</p>
                          <p className="example">e.g., 1 export = 0.5 hours saved</p>
                        </div>
                        <input
                          type="number"
                          placeholder="e.g., 0.5"
                          value={betMetricForm.conversionFactor}
                          onChange={(e) => setBetMetricForm(prev => ({ ...prev, conversionFactor: e.target.value }))}
                          step="0.1"
                        />
                      </div>

                      {betMetricForm.baselineValue && betMetricForm.currentValue && betMetricForm.conversionFactor && (
                        <div className="proxy-calculation">
                          <p className="calc-label">Impact since start:</p>
                          <p>
                            (<strong>{betMetricForm.currentValue}</strong> - <strong>{betMetricForm.baselineValue}</strong>) × <strong>{betMetricForm.conversionFactor}</strong> = <strong className="result">{((parseFloat(betMetricForm.currentValue) - parseFloat(betMetricForm.baselineValue)) * parseFloat(betMetricForm.conversionFactor)).toFixed(1)}</strong>
                          </p>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="okrs-modal-footer">
              <button className="okrs-btn-secondary" onClick={() => setConfiguringBet(null)}>
                Close
              </button>
              {betMetricForm.selectedMetric && (
                <button className="okrs-btn-primary" onClick={handleAddBetProxyMetric}>
                  Add Metric
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default OKRsPage
