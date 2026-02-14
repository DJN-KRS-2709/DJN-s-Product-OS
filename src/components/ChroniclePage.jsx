import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Lightbulb, FlaskConical, Scale, Skull, CheckCircle2,
  RotateCcw, Clock, Globe, Send, ScrollText,
  Filter, Zap, Brain, MessageSquare, Activity,
  ChevronRight, ArrowRight, User, Users
} from 'lucide-react'

// Demo data for onboarding tour
const DEMO_CHRONICLE = {
  events: [
    { id: 'demo-1', type: 'bet_scaffolded', timestamp: '2026-02-10T10:00:00Z', domain: 'financial-platform', bet: 'Self-Serve Cost Allocation', betPath: 'domains/financial-platform/self-serve-cost-allocation', author: 'you', narrative: 'A new bet enters the arena. You framed the problem and made your first hypothesis for "Self-Serve Cost Allocation".' },
    { id: 'demo-2', type: 'first_evidence', timestamp: '2026-02-08T14:30:00Z', domain: 'financial-platform', bet: 'Self-Serve Cost Allocation', betPath: 'domains/financial-platform/self-serve-cost-allocation', author: 'you', narrative: 'The data speaks. You gathered your first signal for "Self-Serve Cost Allocation".' },
    { id: 'demo-3', type: 'first_decision', timestamp: '2026-02-05T09:15:00Z', domain: 'financial-platform', bet: 'Self-Serve Cost Allocation', betPath: 'domains/financial-platform/self-serve-cost-allocation', author: 'you', narrative: 'You made the call. No committee, no delay. A decision logged for "Self-Serve Cost Allocation".' },
    { id: 'demo-4', type: 'bet_scaffolded', timestamp: '2026-01-28T11:00:00Z', domain: 'monetization', bet: 'Real-Time Revenue Dashboard', betPath: 'domains/monetization/realtime-revenue', author: 'you', narrative: 'A new bet enters the arena. You framed the problem and made your first hypothesis for "Real-Time Revenue Dashboard".' },
    { id: 'demo-5', type: 'pivot_logged', timestamp: '2026-01-25T16:00:00Z', domain: 'monetization', bet: 'Real-Time Revenue Dashboard', betPath: 'domains/monetization/realtime-revenue', author: 'you', narrative: 'The evidence said turn. You turned. "Real-Time Revenue Dashboard" hypothesis revised.' },
    { id: 'demo-6', type: 'bet_killed', timestamp: '2026-01-20T10:00:00Z', domain: 'monetization', bet: 'Legacy Billing Rewrite', betPath: 'domains/monetization/legacy-billing-rewrite', author: 'you', narrative: 'You killed "Legacy Billing Rewrite". Most PMs can\'t do this. You did it in 14 days, before it cost more.' },
    { id: 'demo-7', type: 'brief_published', timestamp: '2026-01-15T13:00:00Z', domain: 'financial-platform', bet: 'Auto Reconciliation', betPath: 'domains/financial-platform/auto-reconciliation', author: 'you', narrative: 'You shipped the narrative. "Auto Reconciliation" brief is live. That takes confidence.' },
    { id: 'demo-8', type: 'report_posted', timestamp: '2026-01-12T09:00:00Z', domain: 'financial-platform', bet: 'Auto Reconciliation', betPath: 'domains/financial-platform/auto-reconciliation', author: 'you', narrative: 'Leadership heard from you. Not a status update \u2014 a signal. Posted to FTI-123.' },
  ],
  milestones: [
    { id: 'first_bet', title: 'First Bet', narrative: 'You started. Most ideas never get this far.', unlocked: true, unlockedAt: '2026-01-06T10:00:00Z', progress: { current: 1, target: 1 } },
    { id: 'first_kill', title: 'First Kill', narrative: 'You killed something. That takes more courage than shipping.', unlocked: true, unlockedAt: '2026-01-20T10:00:00Z', progress: { current: 1, target: 1 } },
    { id: 'first_pivot', title: 'First Pivot', narrative: 'You changed direction based on evidence. That\'s the whole game.', unlocked: true, unlockedAt: '2026-01-25T16:00:00Z', progress: { current: 1, target: 1 } },
    { id: 'first_brief', title: 'First Brief Published', narrative: 'You put your thinking out there. Now it can be challenged.', unlocked: true, unlockedAt: '2026-01-15T13:00:00Z', progress: { current: 1, target: 1 } },
    { id: 'first_report', title: 'First Report Shipped', narrative: 'You communicated before you had all the answers. Good.', unlocked: true, unlockedAt: '2026-01-12T09:00:00Z', progress: { current: 1, target: 1 } },
    { id: 'five_bets', title: '5 Bets Scaffolded', narrative: 'Five hypotheses framed. You\'re building a portfolio, not a backlog.', unlocked: false, unlockedAt: null, progress: { current: 3, target: 5 } },
    { id: 'three_kills', title: '3 Bets Killed', narrative: 'Three ideas down. You\'re not afraid of cutting.', unlocked: false, unlockedAt: null, progress: { current: 1, target: 3 } },
  ],
  stats: {
    learningVelocity: { averageDays: 3.2, count: 2 },
    decisiveness: { averageDays: 18, resolved: 1 },
    intellectualHonesty: { killed: 1, committed: 1, ratio: 0.5 },
    consistency: { longestStreakWeeks: 6, currentStreakWeeks: 6 },
    communicationDiscipline: { withBriefs: 1, total: 3, ratio: 0.33 }
  },
  meta: { generatedAt: new Date().toISOString(), cached: false, betCount: 3 }
}

const EVENT_ICONS = {
  bet_scaffolded: Lightbulb,
  first_evidence: FlaskConical,
  first_decision: Scale,
  bet_killed: Skull,
  bet_committed: CheckCircle2,
  pivot_logged: RotateCcw,
  silence_detected: Clock,
  brief_published: Globe,
  report_posted: Send,
}

const EVENT_COLORS = {
  bet_scaffolded: 'var(--chronicle-blue)',
  first_evidence: 'var(--chronicle-purple)',
  first_decision: 'var(--chronicle-amber)',
  bet_killed: 'var(--chronicle-red)',
  bet_committed: 'var(--chronicle-green)',
  pivot_logged: 'var(--chronicle-warm)',
  silence_detected: 'var(--text-muted)',
  brief_published: 'var(--chronicle-cyan)',
  report_posted: 'var(--chronicle-green)',
}

const EVENT_BG = {
  bet_scaffolded: 'var(--chronicle-blue-bg)',
  first_evidence: 'var(--chronicle-purple-bg)',
  first_decision: 'var(--chronicle-amber-bg)',
  bet_killed: 'var(--chronicle-red-bg)',
  bet_committed: 'var(--chronicle-green-bg)',
  pivot_logged: 'var(--chronicle-warm-bg)',
  silence_detected: 'var(--bg-tertiary)',
  brief_published: 'var(--chronicle-cyan-bg)',
  report_posted: 'var(--chronicle-green-bg)',
}

const EVENT_LABELS = {
  bet_scaffolded: 'Scaffolded',
  first_evidence: 'Evidence',
  first_decision: 'Decision',
  bet_killed: 'Killed',
  bet_committed: 'Committed',
  pivot_logged: 'Pivot',
  silence_detected: 'Silence',
  brief_published: 'Brief',
  report_posted: 'Report',
}

function formatMonth(dateStr) {
  const d = new Date(dateStr)
  return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
}

function formatDate(dateStr) {
  const d = new Date(dateStr)
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

function formatTime(dateStr) {
  const d = new Date(dateStr)
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
}

function formatRelative(dateStr) {
  const d = new Date(dateStr)
  const now = new Date()
  const diffDays = Math.floor((now - d) / (1000 * 60 * 60 * 24))
  if (diffDays === 0) return 'Today'
  if (diffDays === 1) return 'Yesterday'
  if (diffDays < 7) return `${diffDays}d ago`
  if (diffDays < 30) return `${Math.floor(diffDays / 7)}w ago`
  return formatDate(dateStr)
}

// Hook: observe elements entering viewport
function useInView(options = {}) {
  const [entries, setEntries] = useState(new Map())
  const observer = useRef(null)

  useEffect(() => {
    observer.current = new IntersectionObserver((observed) => {
      setEntries(prev => {
        const next = new Map(prev)
        for (const entry of observed) {
          if (entry.isIntersecting) {
            next.set(entry.target, true)
            observer.current?.unobserve(entry.target)
          }
        }
        return next
      })
    }, { threshold: 0.15, rootMargin: '0px 0px -40px 0px', ...options })

    return () => observer.current?.disconnect()
  }, [])

  const observe = useCallback((el) => {
    if (el && observer.current) {
      observer.current.observe(el)
    }
  }, [])

  return { observe, isVisible: (el) => entries.get(el) || false, entries }
}

// ─── Activity Heatmap ───────────────────────────────────────────────
function ActivityHeatmap({ events }) {
  const weeks = useMemo(() => {
    if (!events?.length) return []
    const now = new Date()
    const counts = {}
    const WEEKS_TO_SHOW = 26

    // Count events per day
    for (const e of events) {
      if (e.type === 'silence_detected') continue
      const d = new Date(e.timestamp)
      const key = d.toISOString().split('T')[0]
      counts[key] = (counts[key] || 0) + 1
    }

    // Build 26 weeks of data, ending at current week
    const result = []
    const startDay = new Date(now)
    startDay.setDate(startDay.getDate() - (WEEKS_TO_SHOW * 7) + (7 - startDay.getDay()))

    for (let w = 0; w < WEEKS_TO_SHOW; w++) {
      const week = []
      for (let d = 0; d < 7; d++) {
        const date = new Date(startDay)
        date.setDate(date.getDate() + w * 7 + d)
        const key = date.toISOString().split('T')[0]
        const count = counts[key] || 0
        const future = date > now
        week.push({ date: key, count, future })
      }
      result.push(week)
    }
    return result
  }, [events])

  if (weeks.length === 0) return null

  const maxCount = Math.max(1, ...weeks.flat().map(d => d.count))

  return (
    <div className="chronicle-heatmap">
      <div className="chronicle-heatmap-label">Activity</div>
      <div className="chronicle-heatmap-grid">
        {weeks.map((week, wi) => (
          <div key={wi} className="chronicle-heatmap-col">
            {week.map((day, di) => (
              <div
                key={di}
                className={`chronicle-heatmap-cell ${day.future ? 'future' : ''}`}
                style={{
                  opacity: day.future ? 0.15 : day.count === 0 ? 0.12 : 0.25 + (day.count / maxCount) * 0.75,
                  animationDelay: `${wi * 20}ms`
                }}
                title={day.future ? '' : `${day.date}: ${day.count} event${day.count !== 1 ? 's' : ''}`}
              />
            ))}
          </div>
        ))}
      </div>
      <div className="chronicle-heatmap-legend">
        <span>Less</span>
        <div className="chronicle-heatmap-cell" style={{ opacity: 0.12 }} />
        <div className="chronicle-heatmap-cell" style={{ opacity: 0.35 }} />
        <div className="chronicle-heatmap-cell" style={{ opacity: 0.6 }} />
        <div className="chronicle-heatmap-cell" style={{ opacity: 1 }} />
        <span>More</span>
      </div>
    </div>
  )
}

// ─── Stats Bar ──────────────────────────────────────────────────────
function StatsBar({ stats }) {
  if (!stats) return null

  const items = [
    { icon: Zap, value: stats.learningVelocity.averageDays != null ? `${stats.learningVelocity.averageDays}d` : '--', label: 'Learning Velocity', sub: `avg to first evidence (${stats.learningVelocity.count})`, accent: 'var(--chronicle-amber)' },
    { icon: Scale, value: stats.decisiveness.averageDays != null ? `${stats.decisiveness.averageDays}d` : '--', label: 'Decisiveness', sub: `avg to resolve (${stats.decisiveness.resolved})`, accent: 'var(--chronicle-blue)' },
    { icon: Brain, value: (stats.intellectualHonesty.killed + stats.intellectualHonesty.committed) > 0 ? `${Math.round(stats.intellectualHonesty.ratio * 100)}%` : '--', label: 'Honesty', sub: `${stats.intellectualHonesty.killed}k / ${stats.intellectualHonesty.committed}c`, accent: 'var(--chronicle-red)' },
    { icon: Activity, value: `${stats.consistency.currentStreakWeeks}w`, label: 'Streak', sub: `best: ${stats.consistency.longestStreakWeeks}w`, accent: 'var(--chronicle-green)' },
    { icon: MessageSquare, value: stats.communicationDiscipline.total > 0 ? `${Math.round(stats.communicationDiscipline.ratio * 100)}%` : '--', label: 'Comms', sub: `${stats.communicationDiscipline.withBriefs}/${stats.communicationDiscipline.total} briefs`, accent: 'var(--chronicle-purple)' },
  ]

  return (
    <div className="chronicle-stats">
      {items.map((item, i) => (
        <div key={i} className="chronicle-stat-card" style={{ '--stat-accent': item.accent, animationDelay: `${i * 60}ms` }}>
          <item.icon size={15} className="chronicle-stat-icon" />
          <div className="chronicle-stat-value">{item.value}</div>
          <div className="chronicle-stat-label">{item.label}</div>
          <div className="chronicle-stat-sub">{item.sub}</div>
        </div>
      ))}
    </div>
  )
}

// ─── Milestones ─────────────────────────────────────────────────────
function MilestonesStrip({ milestones }) {
  if (!milestones || milestones.length === 0) return null
  const [hoveredId, setHoveredId] = useState(null)

  return (
    <div className="chronicle-milestones">
      {milestones.map((m, i) => (
        <div
          key={m.id}
          className={`chronicle-milestone ${m.unlocked ? 'unlocked' : 'locked'}`}
          style={{ animationDelay: `${i * 50 + 200}ms` }}
          onMouseEnter={() => setHoveredId(m.id)}
          onMouseLeave={() => setHoveredId(null)}
        >
          <div className="chronicle-milestone-front">
            <span className="chronicle-milestone-check">{m.unlocked ? '\u2713' : '\u25CB'}</span>
            <span className="chronicle-milestone-title">{m.title}</span>
            {!m.unlocked && m.progress && (
              <span className="chronicle-milestone-progress">
                {m.progress.current}/{m.progress.target}
              </span>
            )}
          </div>
          {hoveredId === m.id && (
            <div className="chronicle-milestone-tooltip">
              {m.narrative}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

// ─── Filter Bar ─────────────────────────────────────────────────────
function FilterBar({ domains, eventTypes, filterDomain, filterType, onFilterDomain, onFilterType }) {
  return (
    <div className="chronicle-filters">
      <div className="chronicle-filter-section">
        <Filter size={13} />
        <button
          className={`chronicle-filter-chip ${!filterDomain ? 'active' : ''}`}
          onClick={() => onFilterDomain(null)}
        >All</button>
        {domains.map(d => (
          <button
            key={d}
            className={`chronicle-filter-chip ${filterDomain === d ? 'active' : ''}`}
            onClick={() => onFilterDomain(filterDomain === d ? null : d)}
          >{d}</button>
        ))}
      </div>
      <div className="chronicle-filter-section">
        <button
          className={`chronicle-filter-chip ${!filterType ? 'active' : ''}`}
          onClick={() => onFilterType(null)}
        >All types</button>
        {eventTypes.map(t => {
          const Icon = EVENT_ICONS[t]
          return (
            <button
              key={t}
              className={`chronicle-filter-chip ${filterType === t ? 'active' : ''}`}
              onClick={() => onFilterType(filterType === t ? null : t)}
              style={filterType === t ? { '--chip-color': EVENT_COLORS[t] } : undefined}
            >
              {Icon && <Icon size={11} />}
              {EVENT_LABELS[t]}
            </button>
          )
        })}
      </div>
    </div>
  )
}

// ─── Timeline Event ─────────────────────────────────────────────────
function TimelineEvent({ event, onClick, expanded, onToggle, visible, index }) {
  const Icon = EVENT_ICONS[event.type] || Lightbulb
  const color = EVENT_COLORS[event.type] || 'var(--text-muted)'
  const bg = EVENT_BG[event.type] || 'var(--bg-tertiary)'

  return (
    <div
      className={`chronicle-tl-event ${visible ? 'visible' : ''} ${expanded ? 'expanded' : ''}`}
      style={{ '--event-color': color, '--event-bg': bg, '--i': index }}
    >
      {/* Spine node */}
      <div className="chronicle-tl-node">
        <div className="chronicle-tl-dot" />
      </div>

      {/* Date column */}
      <div className="chronicle-tl-date">
        <span className="chronicle-tl-date-day">{formatDate(event.timestamp)}</span>
        <span className="chronicle-tl-date-time">{formatTime(event.timestamp)}</span>
      </div>

      {/* Event card */}
      <div
        className={`chronicle-tl-card ${event.betPath ? 'has-link' : ''}`}
        onClick={() => onToggle(event.id)}
      >
        <div className="chronicle-tl-card-header">
          <div className="chronicle-tl-card-icon">
            <Icon size={14} />
          </div>
          <span className="chronicle-tl-card-type">{EVENT_LABELS[event.type]}</span>
          {event.domain && <span className="chronicle-tl-card-domain">{event.domain}</span>}
          <ChevronRight size={14} className={`chronicle-tl-card-chevron ${expanded ? 'open' : ''}`} />
        </div>

        <div className="chronicle-tl-card-body">
          <p className="chronicle-tl-card-narrative">{event.narrative}</p>

          {expanded && (
            <div className="chronicle-tl-card-detail">
              <div className="chronicle-tl-card-meta">
                {event.bet && <span className="chronicle-tl-card-bet">{event.bet}</span>}
                {event.author && <span className="chronicle-tl-card-author">by {event.author}</span>}
                <span className="chronicle-tl-card-relative">{formatRelative(event.timestamp)}</span>
              </div>
              {event.betPath && (
                <button
                  className="chronicle-tl-card-link"
                  onClick={(e) => { e.stopPropagation(); onClick(event) }}
                >
                  View bet <ArrowRight size={13} />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ─── Main Component ─────────────────────────────────────────────────
function ChroniclePage({ refreshKey, currentUser, demoMode }) {
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [filterDomain, setFilterDomain] = useState(null)
  const [filterType, setFilterType] = useState(null)
  const [expandedId, setExpandedId] = useState(null)
  const [showAll, setShowAll] = useState(false)
  const { observe, entries } = useInView()
  const eventRefs = useRef(new Map())

  const fetchChronicle = useCallback(async () => {
    if (demoMode) {
      setData(DEMO_CHRONICLE)
      setLoading(false)
      return
    }
    try {
      const params = new URLSearchParams()
      if (currentUser && !showAll) params.set('user', currentUser)
      const response = await fetch(`/api/chronicle${params.toString() ? '?' + params : ''}`)
      if (!response.ok) throw new Error('Failed to fetch chronicle')
      const result = await response.json()
      setData(result)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [demoMode, currentUser, showAll])

  useEffect(() => { fetchChronicle() }, [fetchChronicle, refreshKey])

  const handleEventClick = useCallback((event) => {
    if (!event.betPath) return
    const parts = event.betPath.split('/')
    if (parts.length >= 3) navigate(`/domain/${parts[1]}/bet/${parts[2]}`)
  }, [navigate])

  const handleToggle = useCallback((id) => {
    setExpandedId(prev => prev === id ? null : id)
  }, [])

  // Derive filter options
  const domains = useMemo(() => {
    if (!data?.events) return []
    return [...new Set(data.events.filter(e => e.domain).map(e => e.domain))].sort()
  }, [data])

  const eventTypes = useMemo(() => {
    if (!data?.events) return []
    return [...new Set(data.events.map(e => e.type))]
  }, [data])

  // Apply filters
  const filteredEvents = useMemo(() => {
    if (!data?.events) return []
    return data.events.filter(e => {
      if (filterDomain && e.domain !== filterDomain) return false
      if (filterType && e.type !== filterType) return false
      return true
    })
  }, [data, filterDomain, filterType])

  // Group by month
  const groupedEvents = useMemo(() => {
    const groups = []
    let currentMonth = null
    let currentGroup = null
    for (const event of filteredEvents) {
      const month = formatMonth(event.timestamp)
      if (month !== currentMonth) {
        currentMonth = month
        currentGroup = { month, events: [] }
        groups.push(currentGroup)
      }
      currentGroup.events.push(event)
    }
    return groups
  }, [filteredEvents])

  // Observe event elements for scroll animation
  const setEventRef = useCallback((id, el) => {
    if (el) {
      eventRefs.current.set(id, el)
      observe(el)
    }
  }, [observe])

  if (loading) {
    return (
      <div className="chronicle-page">
        <div className="chronicle-loading">
          <div className="chronicle-loading-spine" />
          <span>Loading chronicle...</span>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="chronicle-page">
        <div className="chronicle-error">Failed to load chronicle: {error}</div>
      </div>
    )
  }

  const hasEvents = data?.events?.length > 0
  let globalIndex = 0

  return (
    <div className="chronicle-page">
      {/* Header */}
      <div className="chronicle-header">
        <div className="chronicle-header-top">
          <div>
            <div className="chronicle-header-eyebrow">Product Chronicle</div>
            <h1 className="chronicle-header-title">The Record</h1>
          </div>
          {!demoMode && (
            <div className="chronicle-scope-toggle">
              <button
                className={`chronicle-scope-btn ${!showAll ? 'active' : ''}`}
                onClick={() => setShowAll(false)}
              >
                <User size={13} />
                Mine
              </button>
              <button
                className={`chronicle-scope-btn ${showAll ? 'active' : ''}`}
                onClick={() => setShowAll(true)}
              >
                <Users size={13} />
                All
              </button>
            </div>
          )}
        </div>
        <p className="chronicle-header-sub">
          {hasEvents
            ? <>{showAll ? 'Team activity' : 'Your journey'}. {data.meta.betCount} bet{data.meta.betCount !== 1 ? 's' : ''} tracked across {domains.length} domain{domains.length !== 1 ? 's' : ''}.
                {data.meta.totalEvents && !showAll && data.meta.totalEvents > data.events.length && (
                  <span className="chronicle-header-scope-hint"> ({data.meta.totalEvents} total across team)</span>
                )}
              </>
            : 'Your PM journey will be recorded here as you scaffold bets, gather evidence, and make decisions.'
          }
        </p>
      </div>

      {hasEvents && (
        <>
          <ActivityHeatmap events={data.events} />
          <StatsBar stats={data.stats} />
          <MilestonesStrip milestones={data.milestones} />
          <FilterBar
            domains={domains}
            eventTypes={eventTypes}
            filterDomain={filterDomain}
            filterType={filterType}
            onFilterDomain={setFilterDomain}
            onFilterType={setFilterType}
          />
        </>
      )}

      {/* Timeline */}
      <div className="chronicle-timeline">
        {!hasEvents && (
          <div className="chronicle-empty">
            <div className="chronicle-empty-icon"><ScrollText size={40} /></div>
            <h3>No events yet</h3>
            <p>Scaffold a bet in any domain. Your chronicle grows with every hypothesis, evidence, and decision.</p>
          </div>
        )}

        {/* Spine line */}
        {hasEvents && <div className="chronicle-tl-spine" />}

        {groupedEvents.map(group => (
          <div key={group.month} className="chronicle-tl-month">
            <div className="chronicle-tl-month-marker">
              <div className="chronicle-tl-month-dot" />
              <span>{group.month}</span>
            </div>

            {group.events.map(event => {
              const idx = globalIndex++
              const el = eventRefs.current.get(event.id)
              const isVisible = el ? entries.get(el) : false

              return (
                <div key={event.id} ref={(el) => setEventRef(event.id, el)}>
                  <TimelineEvent
                    event={event}
                    onClick={handleEventClick}
                    expanded={expandedId === event.id}
                    onToggle={handleToggle}
                    visible={isVisible}
                    index={idx}
                  />
                </div>
              )
            })}
          </div>
        ))}

        {/* Terminal dot */}
        {hasEvents && (
          <div className="chronicle-tl-terminus">
            <div className="chronicle-tl-terminus-dot" />
            <span>Now</span>
          </div>
        )}
      </div>
    </div>
  )
}

export default ChroniclePage
