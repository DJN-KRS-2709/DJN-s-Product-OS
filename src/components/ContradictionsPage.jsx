import { useState, useEffect, useCallback, useRef } from 'react'
import { AlertTriangle, Search, RefreshCw, Check, X, Clock, GitCompare, ChevronDown, Filter } from 'lucide-react'

const TYPE_LABELS = {
  hard_contradiction: 'Hard Contradiction',
  assumption_drift: 'Assumption Drift',
  silent_reversal: 'Silent Reversal',
  metric_inconsistency: 'Metric Inconsistency',
  stale_commitment: 'Stale Commitment',
  narrative_conflict: 'Narrative Conflict'
}

const SEVERITY_COLORS = {
  high: 'var(--contradiction-high, #e53e3e)',
  medium: 'var(--contradiction-medium, #dd6b20)',
  low: 'var(--contradiction-low, #d69e2e)'
}

function ContradictionsPage({ refreshKey }) {
  const [contradictions, setContradictions] = useState([])
  const [stats, setStats] = useState({ total: 0, bySeverity: {}, byType: {} })
  const [lastScanAt, setLastScanAt] = useState(null)
  const [scanInProgress, setScanInProgress] = useState(false)
  const [scanProgress, setScanProgress] = useState(null)
  const [filterType, setFilterType] = useState('')
  const [filterStatus, setFilterStatus] = useState('active')
  const [resolveId, setResolveId] = useState(null)
  const [resolveNote, setResolveNote] = useState('')
  const resolveInputRef = useRef(null)

  const fetchContradictions = useCallback(async () => {
    try {
      const params = new URLSearchParams()
      if (filterType) params.set('type', filterType)
      if (filterStatus) params.set('status', filterStatus)

      const res = await fetch(`/api/contradictions?${params}`)
      if (!res.ok) return
      const data = await res.json()
      setContradictions(data.contradictions)
      setStats(data.stats)
      setLastScanAt(data.lastScanAt)
      setScanInProgress(data.scanInProgress)
    } catch (e) {
      console.error('Failed to fetch contradictions:', e)
    }
  }, [filterType, filterStatus])

  useEffect(() => {
    fetchContradictions()
  }, [fetchContradictions, refreshKey])

  // SSE listener for scan events
  useEffect(() => {
    const eventSource = new EventSource('/api/events')

    eventSource.addEventListener('scanProgress', (e) => {
      const data = JSON.parse(e.data)
      setScanInProgress(true)
      setScanProgress(data)
    })

    eventSource.addEventListener('contradictionFound', (e) => {
      const data = JSON.parse(e.data)
      // Add to list if it matches current filters
      if (!filterStatus || data.contradiction.status === filterStatus) {
        if (!filterType || data.contradiction.type === filterType) {
          setContradictions(prev => [data.contradiction, ...prev])
        }
      }
      // Update stats
      setStats(prev => ({
        ...prev,
        total: prev.total + 1,
        bySeverity: {
          ...prev.bySeverity,
          [data.contradiction.severity]: (prev.bySeverity[data.contradiction.severity] || 0) + 1
        },
        byType: {
          ...prev.byType,
          [data.contradiction.type]: (prev.byType[data.contradiction.type] || 0) + 1
        }
      }))
    })

    eventSource.addEventListener('scanComplete', (e) => {
      const data = JSON.parse(e.data)
      setScanInProgress(false)
      setScanProgress(null)
      setLastScanAt(data.completedAt)
      fetchContradictions()
    })

    eventSource.addEventListener('scanError', () => {
      setScanInProgress(false)
      setScanProgress(null)
    })

    eventSource.addEventListener('contradictionUpdate', () => {
      fetchContradictions()
    })

    return () => eventSource.close()
  }, [filterType, filterStatus, fetchContradictions])

  const startScan = async () => {
    try {
      setScanInProgress(true)
      setScanProgress({ phase: 'starting' })
      const res = await fetch('/api/contradictions/scan', { method: 'POST' })
      if (!res.ok) {
        const data = await res.json()
        alert(data.error || 'Failed to start scan')
        setScanInProgress(false)
        setScanProgress(null)
      }
    } catch (e) {
      console.error('Failed to start scan:', e)
      setScanInProgress(false)
      setScanProgress(null)
    }
  }

  const handleAction = async (id, action, extra = {}) => {
    try {
      const res = await fetch(`/api/contradictions/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...extra })
      })
      if (res.ok) {
        setResolveId(null)
        setResolveNote('')
        fetchContradictions()
      }
    } catch (e) {
      console.error('Failed to update contradiction:', e)
    }
  }

  // Focus resolve input when opening
  useEffect(() => {
    if (resolveId && resolveInputRef.current) {
      resolveInputRef.current.focus()
    }
  }, [resolveId])

  const formatDate = (iso) => {
    if (!iso) return 'Never'
    const d = new Date(iso)
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  }

  const getScanProgressText = () => {
    if (!scanProgress) return 'Starting scan...'
    switch (scanProgress.phase) {
      case 'starting': return 'Starting scan...'
      case 'reading': return `Found ${scanProgress.betsFound} bets to analyze`
      case 'analyzing': return `Analyzing bet ${scanProgress.current}/${scanProgress.total}: ${scanProgress.bet}`
      case 'cross-bet': return `Running cross-bet analysis across ${scanProgress.total} bets`
      default: return 'Scanning...'
    }
  }

  return (
    <>
      <header className="content-header">
        <h2>Contradictions</h2>
        <div className="header-actions">
          <span className="last-scan-time">
            Last scan: {formatDate(lastScanAt)}
          </span>
          <button
            className="btn primary"
            onClick={startScan}
            disabled={scanInProgress}
          >
            {scanInProgress ? (
              <><RefreshCw size={14} className="spinning" /> Scanning...</>
            ) : (
              <><Search size={14} /> Scan for Contradictions</>
            )}
          </button>
        </div>
      </header>
      <div className="content-body">
        <div className="contradictions-page">

          {/* Scan progress bar */}
          {scanInProgress && (
            <div className="scan-progress-bar">
              <div className="scan-progress-indicator" />
              <span className="scan-progress-text">{getScanProgressText()}</span>
            </div>
          )}

          {/* Stats bar */}
          <div className="contradiction-stats-bar">
            <div className="contradiction-stat">
              <span className="stat-number">{stats.total}</span>
              <span className="stat-label">Active</span>
            </div>
            <div className="contradiction-stat high">
              <span className="stat-number">{stats.bySeverity?.high || 0}</span>
              <span className="stat-label">High</span>
            </div>
            <div className="contradiction-stat medium">
              <span className="stat-number">{stats.bySeverity?.medium || 0}</span>
              <span className="stat-label">Medium</span>
            </div>
            <div className="contradiction-stat low">
              <span className="stat-number">{stats.bySeverity?.low || 0}</span>
              <span className="stat-label">Low</span>
            </div>
          </div>

          {/* Filter bar */}
          <div className="contradiction-filters">
            <div className="filter-group">
              <Filter size={14} />
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
              >
                <option value="active">Active</option>
                <option value="resolved">Resolved</option>
                <option value="dismissed">Dismissed</option>
                <option value="snoozed">Snoozed</option>
                <option value="">All</option>
              </select>
              <select
                value={filterType}
                onChange={(e) => setFilterType(e.target.value)}
              >
                <option value="">All Types</option>
                {Object.entries(TYPE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Contradiction cards */}
          {contradictions.length === 0 ? (
            <div className="empty-state">
              <GitCompare size={48} />
              <h3>{filterStatus === 'active' && !filterType ? 'No contradictions detected' : 'No matching contradictions'}</h3>
              <p>
                {!lastScanAt
                  ? 'Run a scan to check your workspace for contradictions, assumption drift, and narrative inconsistencies.'
                  : filterStatus === 'active' ? 'Your workspace artifacts are consistent. Run another scan to check for new issues.' : 'Try adjusting your filters.'}
              </p>
              {!lastScanAt && (
                <button className="btn primary" onClick={startScan} disabled={scanInProgress}>
                  <Search size={14} /> Run First Scan
                </button>
              )}
            </div>
          ) : (
            <div className="contradiction-list">
              {contradictions.map(c => (
                <div
                  key={c.id}
                  className={`contradiction-card severity-${c.severity}`}
                >
                  <div className="contradiction-card-header">
                    <div className="contradiction-badges">
                      <span className={`type-badge ${c.type}`}>
                        {TYPE_LABELS[c.type] || c.type}
                      </span>
                      <span className={`severity-badge ${c.severity}`}>
                        {c.severity}
                      </span>
                      {c.crossBet && (
                        <span className="cross-bet-badge">cross-bet</span>
                      )}
                    </div>
                    <span className="contradiction-domain">
                      {c.crossBet ? 'Cross-bet' : `${c.domain}${c.bet ? ` / ${c.bet}` : ''}`}
                    </span>
                  </div>

                  <div className="contradiction-explanation">
                    {c.explanation}
                  </div>

                  <div className="contradiction-sources">
                    <div className="source-excerpt">
                      <div className="source-file">{c.sourceA?.file?.split('/').pop()}</div>
                      <blockquote>{c.sourceA?.excerpt}</blockquote>
                    </div>
                    <div className="source-divider">
                      <GitCompare size={16} />
                    </div>
                    <div className="source-excerpt">
                      <div className="source-file">{c.sourceB?.file?.split('/').pop()}</div>
                      <blockquote>{c.sourceB?.excerpt}</blockquote>
                    </div>
                  </div>

                  {c.suggestedAction && (
                    <div className="contradiction-action">
                      <strong>Suggested:</strong> {c.suggestedAction}
                    </div>
                  )}

                  {c.status === 'active' && (
                    <div className="contradiction-actions">
                      {resolveId === c.id ? (
                        <div className="resolve-inline">
                          <input
                            ref={resolveInputRef}
                            type="text"
                            placeholder="How was this resolved?"
                            value={resolveNote}
                            onChange={(e) => setResolveNote(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleAction(c.id, 'resolve', { note: resolveNote })
                              if (e.key === 'Escape') { setResolveId(null); setResolveNote('') }
                            }}
                          />
                          <button className="btn small primary" onClick={() => handleAction(c.id, 'resolve', { note: resolveNote })}>
                            <Check size={12} /> Resolve
                          </button>
                          <button className="btn small" onClick={() => { setResolveId(null); setResolveNote('') }}>
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <>
                          <button className="btn small primary" onClick={() => setResolveId(c.id)}>
                            <Check size={12} /> Resolve
                          </button>
                          <button className="btn small" onClick={() => handleAction(c.id, 'dismiss')}>
                            <X size={12} /> Dismiss
                          </button>
                          <button className="btn small" onClick={() => handleAction(c.id, 'snooze', { days: 7 })}>
                            <Clock size={12} /> Snooze 7d
                          </button>
                        </>
                      )}
                    </div>
                  )}

                  {c.status === 'resolved' && c.resolutionNote && (
                    <div className="contradiction-resolution">
                      <Check size={12} /> Resolved: {c.resolutionNote}
                    </div>
                  )}

                  {c.status === 'snoozed' && c.snoozedUntil && (
                    <div className="contradiction-snoozed">
                      <Clock size={12} /> Snoozed until {formatDate(c.snoozedUntil)}
                    </div>
                  )}

                  <div className="contradiction-meta">
                    Detected {formatDate(c.detectedAt)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  )
}

export default ContradictionsPage
