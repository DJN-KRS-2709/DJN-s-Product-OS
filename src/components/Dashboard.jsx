import { useState, useEffect, useCallback, useMemo, memo } from 'react'
import { Lightbulb, AlertTriangle, CheckCircle, Clock, PauseCircle, GripVertical, User, Filter, Target, RefreshCw, Trophy, Slack, Inbox } from 'lucide-react'
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core'
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import CalendarWidget from './CalendarWidget'
import BetMetricsDisplay from './BetMetricsDisplay'

// Demo bets for onboarding tour
const DEMO_BETS = [
  {
    name: 'Self-Serve Cost Allocation',
    domain: 'financial-platform',
    path: 'domains/financial-platform/self-serve-cost-allocation',
    owner: 'you',
    goalTitle: 'Reduce Finance Support Load',
    files: {
      status: '**Phase:** Discovery\n**Description:** Enable teams to allocate costs without Finance intervention'
    }
  },
  {
    name: 'Real-Time Revenue Dashboard',
    domain: 'monetization',
    path: 'domains/monetization/realtime-revenue',
    owner: 'you',
    goalTitle: 'Revenue Visibility',
    files: {
      status: '**Phase:** Implementation\n**Description:** Surface revenue metrics at point of decision'
    }
  },
  {
    name: 'Automated Reconciliation',
    domain: 'financial-platform',
    path: 'domains/financial-platform/auto-reconciliation',
    owner: 'alex',
    goalTitle: 'Reduce Manual Work',
    files: {
      status: '**Phase:** Testing\n**Description:** Auto-match transactions to reduce manual reconciliation'
    }
  }
]

const DEMO_TASKS = {
  inProgress: 2,
  upNext: 3,
  blocked: 0,
  done: 5,
  inProgressTasks: ['Draft PRD for cost allocation', 'Review revenue dashboard designs']
}

// Helper functions moved outside component to avoid recreation
function getStatusFromBet(bet) {
  const status = bet.files?.status || ''
  const onHoldPattern = /\*\*(Status|Phase):\*\*\s*On Hold/i
  const blockedPattern = /\*\*(Status|Phase):\*\*\s*Blocked/i
  const completePattern = /\*\*(Status|Phase):\*\*\s*(Complete|Done|Finished)/i
  if (onHoldPattern.test(status)) return 'onhold'
  if (blockedPattern.test(status)) return 'blocked'
  if (completePattern.test(status)) return 'complete'
  return 'active'
}

function getPhaseFromBet(bet) {
  const status = bet.files?.status || ''
  const phaseMatch = status.match(/\*\*Phase:\*\*\s*(.+)/i)
  return phaseMatch ? phaseMatch[1].trim() : 'Unknown'
}

function getDescriptionFromBet(bet) {
  const status = bet.files?.status || ''
  const descMatch = status.match(/\*\*Description:\*\*\s*(.+)/i)
  return descMatch ? descMatch[1].trim() : null
}

const SortableBetCard = memo(function SortableBetCard({ bet, onNavigate, currentUser, metrics }) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({ id: bet.path })

  const style = useMemo(() => ({
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    zIndex: isDragging ? 1000 : 'auto'
  }), [transform, transition, isDragging])

  const status = getStatusFromBet(bet)
  const description = getDescriptionFromBet(bet)
  const phase = getPhaseFromBet(bet)
  const isOwnBet = bet.owner === currentUser

  const handleNavigate = useCallback(() => {
    onNavigate(`/domain/${bet.domain}/bet/${bet.name}`)
  }, [onNavigate, bet.domain, bet.name])

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`bet-card ${isOwnBet ? 'own-bet' : ''}`}
    >
      <div className="bet-card-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div
            {...attributes}
            {...listeners}
            className="drag-handle"
            onClick={(e) => e.stopPropagation()}
          >
            <GripVertical size={16} />
          </div>
          <div onClick={handleNavigate} style={{ cursor: 'pointer' }}>
            <div className="bet-card-title">{bet.name}</div>
            <div className="bet-card-meta">
              <span className="bet-card-domain">{bet.domain}</span>
              {bet.owner && (
                <span className={`bet-card-owner ${isOwnBet ? 'own' : ''}`}>
                  <User size={10} />
                  {bet.owner}
                </span>
              )}
            </div>
          </div>
        </div>
        <span className={`status-badge ${status}`}>
          {status === 'active' && <CheckCircle size={12} />}
          {status === 'blocked' && <AlertTriangle size={12} />}
          {status === 'onhold' && <PauseCircle size={12} />}
          {status === 'onhold' ? 'on hold' : status}
        </span>
      </div>
      {description && (
        <div className="bet-card-description" onClick={handleNavigate} style={{ cursor: 'pointer' }}>
          {description}
        </div>
      )}
      {metrics && metrics.length > 0 && (
        <div className="bet-card-metrics">
          <BetMetricsDisplay metrics={metrics} />
        </div>
      )}
      <div className="bet-card-footer" onClick={handleNavigate} style={{ cursor: 'pointer' }}>
        <div className="bet-card-status">
          Phase: {phase}
        </div>
        {bet.goalTitle && (
          <div className="bet-card-goal">
            <Target size={10} />
            {bet.goalTitle}
          </div>
        )}
      </div>
    </div>
  )
})

function Dashboard({ structure, onNavigate, refreshKey, currentUser, demoMode, actionCount = 0 }) {
  const [bets, setBets] = useState([])
  const [recentWins, setRecentWins] = useState([])
  const [tasks, setTasks] = useState({ inProgress: 0, upNext: 0, blocked: 0, done: 0, inProgressTasks: [] })
  const [showAllBets, setShowAllBets] = useState(() => {
    try {
      return localStorage.getItem('pm-os-filter-bets') === 'true'
    } catch {
      return false // default: show my bets
    }
  })
  const [betMetrics, setBetMetrics] = useState({})
  const [error, setError] = useState(null)

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8
      }
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates
    })
  )

  useEffect(() => {
    fetchBets()
    fetchTasks()
    fetchRecentWins()
    fetchBetMetrics()
  }, [refreshKey])

  const fetchBets = async () => {
    // Always use demo bets during tour
    if (demoMode) {
      setBets(DEMO_BETS)
      return
    }
    try {
      setError(null)
      const res = await fetch('/api/bets')
      if (!res.ok) throw new Error('Failed to load bets')
      const data = await res.json()
      setBets(data)
    } catch (err) {
      console.error('Failed to fetch bets:', err)
      setError('Failed to load bets. Please check your connection and try again.')
    }
  }

  const fetchTasks = async () => {
    // Always use demo tasks during tour
    if (demoMode) {
      setTasks(DEMO_TASKS)
      return
    }
    try {
      const res = await fetch('/api/tasks')
      if (!res.ok) throw new Error('Failed to load tasks')
      const data = await res.json()
      const content = data.content

      // Parse task counts from markdown
      const inProgressMatch = content.match(/## In Progress\n([\s\S]*?)(?=\n---|\n## |$)/)?.[1] || ''
      const upNextMatch = content.match(/## Up Next\n([\s\S]*?)(?=\n---|\n## |$)/)?.[1] || ''
      const blockedMatch = content.match(/## Blocked\n([\s\S]*?)(?=\n---|\n## |$)/)?.[1] || ''
      const doneMatch = content.match(/## Done \(Recent\)\n([\s\S]*?)(?=\n---|\n## |$)/)?.[1] || ''

      // Extract task titles from In Progress section
      const inProgressTasks = [...inProgressMatch.matchAll(/^### (.+)$/gm)].map(m => m[1])

      setTasks({
        inProgress: (inProgressMatch.match(/^### /gm) || []).length,
        upNext: (upNextMatch.match(/^### /gm) || []).length,
        blocked: blockedMatch.includes('*None') ? 0 : (blockedMatch.match(/^### /gm) || []).length,
        done: (doneMatch.match(/^### /gm) || []).length,
        inProgressTasks
      })
    } catch (err) {
      console.error('Failed to fetch tasks:', err)
      // Don't set error here since tasks are secondary to bets
    }
  }

  const fetchRecentWins = async () => {
    try {
      const res = await fetch('/api/recent-wins')
      if (!res.ok) throw new Error('Failed to load recent wins')
      const data = await res.json()
      setRecentWins(data)
    } catch (err) {
      console.error('Failed to fetch recent wins:', err)
    }
  }

  const fetchBetMetrics = async () => {
    if (demoMode) {
      // Demo metrics for onboarding tour
      setBetMetrics({
        'domains/financial-platform/self-serve-cost-allocation': [
          {
            metricId: 'cost_entries',
            metricName: 'Self-Serve Entries',
            baselineValue: 50,
            currentValue: 120,
            unit: 'count'
          }
        ],
        'domains/monetization/realtime-revenue': [
          {
            metricId: 'dashboards_active',
            metricName: 'Active Dashboards',
            baselineValue: 5,
            currentValue: 12,
            unit: 'dashboards'
          }
        ]
      })
      return
    }
    try {
      const res = await fetch('/api/bet-metrics')
      if (!res.ok) throw new Error('Failed to load bet metrics')
      const data = await res.json()
      setBetMetrics(data)
    } catch (err) {
      console.error('Failed to fetch bet metrics:', err)
    }
  }



  const savePriorities = async (reorderedBets) => {
    const priorities = reorderedBets.map((bet, index) => ({
      path: bet.path,
      priority: index + 1
    }))

    try {
      await fetch('/api/bets/priorities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ priorities })
      })
    } catch (error) {
      console.error('Failed to save priorities:', error)
    }
  }

  const handleDragEnd = useCallback((event) => {
    const { active, over } = event

    if (active.id !== over?.id) {
      setBets((items) => {
        const oldIndex = items.findIndex((item) => item.path === active.id)
        const newIndex = items.findIndex((item) => item.path === over.id)
        const reordered = arrayMove(items, oldIndex, newIndex)
        savePriorities(reordered)
        return reordered
      })
    }
  }, [])

  // Memoize filtered bets to avoid recalculation on every render
  const displayedBets = useMemo(() => {
    if (showAllBets || !currentUser) return bets
    return bets.filter(bet => bet.owner === currentUser)
  }, [bets, showAllBets, currentUser])

  const myBetsCount = useMemo(() => {
    return bets.filter(bet => bet.owner === currentUser).length
  }, [bets, currentUser])

  // Memoize domains with goals
  const domainsWithGoals = useMemo(() => {
    return structure.domains.filter(d => d.goals && d.goals.length > 0)
  }, [structure.domains])

  if (error) {
    return (
      <>
        <header className="content-header">
          <h2>Dashboard</h2>
        </header>
        <div className="content-body">
          <div className="error-state">
            <AlertTriangle size={32} />
            <h3>Unable to load dashboard</h3>
            <p>{error}</p>
            <button className="btn primary" onClick={() => { setError(null); fetchBets(); fetchTasks(); }}>
              <RefreshCw size={14} />
              Try Again
            </button>
          </div>
        </div>
      </>
    )
  }

  return (
    <>
      <header className="content-header">
        <h2>Dashboard</h2>
      </header>
      <div className="content-body">
        {actionCount > 0 && (
          <div className="dashboard-action-banner" onClick={() => onNavigate('/actions')}>
            <Inbox size={16} />
            <span>{actionCount} action{actionCount !== 1 ? 's' : ''} waiting for your review</span>
          </div>
        )}
        <div className="dashboard">
          {/* Stats Row */}
          <div className="dashboard-row">
            <div className="card wins-card">
              <div className="card-header">
                <div className="wins-header-content">
                  <h3>Recent Wins</h3>
                  <span className="wins-badge">{recentWins.length}</span>
                </div>
                <Trophy size={18} style={{ color: 'var(--accent-green)' }} />
              </div>
              <div className="card-body" style={{ padding: recentWins.length > 0 ? 0 : undefined }}>
                {recentWins.length > 0 ? (
                  <div className="dashboard-wins-list">
                    {recentWins.slice(0, 5).map((win, i) => (
                      <div key={i} className="dashboard-win-item">
                        <div className="win-item-indicator">
                          <div className="win-indicator-dot"></div>
                        </div>
                        <div className="win-item-content">
                          <div className="win-item-title">{win.milestone}</div>
                          <div className="win-item-meta">{win.domain} • {win.targetDate}</div>
                        </div>
                        <div className="win-item-action">
                          <button
                            className="win-action-btn"
                            onClick={() => {
                              const prompt = `Write a follow-up update for this completed work:\n\n**${win.name}** (${win.domain})\n\n✅ ${win.milestone}\n\nWhat's the next step or follow-up needed?`;
                              window.dispatchEvent(new CustomEvent('open-claude-task', {
                                detail: { task: { title: `Update: ${win.name}` }, prompt }
                              }));
                            }}
                            title="Write update with Claude"
                          >
                            <Slack size={14} style={{ marginRight: 4, display: 'inline' }} />
                            <span className="action-hint">Update</span>
                          </button>
                        </div>
                      </div>
                    ))}
                    {recentWins.length > 5 && (
                      <div className="dashboard-wins-more">
                        <span className="more-count">{recentWins.length - 5}</span> more wins
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="stat-label" style={{ color: 'var(--text-muted)' }}>No completed milestones yet</div>
                )}
              </div>
            </div>

            <div className="card tasks-card">
              <div className="card-header">
                <div className="tasks-header-content">
                  <h3>Active Tasks</h3>
                  <span className="tasks-badge">{tasks.inProgress}</span>
                </div>
                <Clock size={18} style={{ color: 'var(--accent-yellow)' }} />
              </div>
              <div className="card-body" style={{ padding: tasks.inProgressTasks.length > 0 ? 0 : undefined }}>
                {tasks.inProgressTasks.length > 0 ? (
                  <div className="dashboard-tasks-list">
                    {tasks.inProgressTasks.slice(0, 5).map((title, i) => (
                      <div
                        key={i}
                        className="dashboard-task-item"
                        onClick={() => {
                          const prompt = `Help me work on this task:\n\n**${title}**\n\nWhat should I focus on first?`
                          window.dispatchEvent(new CustomEvent('open-claude-task', {
                            detail: { task: { title }, prompt }
                          }))
                        }}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            const prompt = `Help me work on this task:\n\n**${title}**\n\nWhat should I focus on first?`
                            window.dispatchEvent(new CustomEvent('open-claude-task', {
                              detail: { task: { title }, prompt }
                            }))
                          }
                        }}
                      >
                        <div className="task-item-indicator">
                          <div className="task-indicator-dot"></div>
                        </div>
                        <div className="task-item-content">
                          <div className="task-item-title">{title}</div>
                        </div>
                        <div className="task-item-action">
                          <span className="task-action-hint">Ask Claude</span>
                        </div>
                      </div>
                    ))}
                    {tasks.inProgressTasks.length > 5 && (
                      <div className="dashboard-task-more" onClick={() => onNavigate('/tasks')}>
                        <span className="more-count">{tasks.inProgressTasks.length - 5}</span> more tasks
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="stat-label" style={{ color: 'var(--text-muted)' }}>No tasks in progress</div>
                )}
              </div>
            </div>

            <CalendarWidget refreshKey={refreshKey} currentUser={currentUser} demoMode={demoMode} />
          </div>

          {/* Bets List */}
          <div className="card">
            <div className="card-header">
              <h3>Active Bets</h3>
              <button
                className={`filter-toggle ${!showAllBets ? 'active' : ''}`}
                onClick={() => {
                  const newValue = !showAllBets
                  setShowAllBets(newValue)
                  try { localStorage.setItem('pm-os-filter-bets', newValue ? 'true' : 'false') } catch {}
                }}
                title={showAllBets ? 'Show my bets only' : 'Show all bets'}
              >
                <Filter size={14} />
                {showAllBets ? 'All Bets' : `My Bets (${myBetsCount})`}
              </button>
            </div>
            <div className="card-body" style={{ padding: 0 }}>
              {displayedBets.length === 0 ? (
                <div className="empty-state" style={{ padding: 40 }}>
                  <Lightbulb />
                  <h3>{!showAllBets ? 'No bets assigned to you' : 'No active bets'}</h3>
                  <p>{!showAllBets ? 'Create a bet or get assigned to one' : 'Create a bet in a domain to get started'}</p>
                </div>
              ) : (
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragEnd={handleDragEnd}
                >
                  <SortableContext
                    items={displayedBets.map(bet => bet.path)}
                    strategy={verticalListSortingStrategy}
                  >
                    {displayedBets.map(bet => (
                      <SortableBetCard
                        key={bet.path}
                        bet={bet}
                        onNavigate={onNavigate}
                        currentUser={currentUser}
                        metrics={betMetrics[bet.path]}
                      />
                    ))}
                  </SortableContext>
                </DndContext>
              )}
            </div>
          </div>

          {/* Domain Goals Summary */}
          {domainsWithGoals.length > 0 && (
            <div className="card">
              <div className="card-header">
                <h3>Domain Goals</h3>
                <Target size={18} style={{ color: 'var(--accent-purple)' }} />
              </div>
              <div className="card-body" style={{ padding: 0 }}>
                <div className="goals-summary">
                  {domainsWithGoals.map(domain => (
                    <div key={domain.name} className="goals-domain-section">
                      <div
                        className="goals-domain-name"
                        onClick={() => onNavigate(`/domain/${domain.name}`)}
                        style={{ cursor: 'pointer' }}
                      >
                        {domain.name}
                      </div>
                      <div className="goals-domain-list">
                        {domain.goals.filter(g => g.status === 'active').map(goal => {
                          const betCount = bets.filter(b => b.domain === domain.name && b.goalId === goal.id).length
                          return (
                            <div key={goal.id} className="goal-summary-item">
                              <span className="goal-summary-title">{goal.title}</span>
                              <span className={`goal-summary-bets ${betCount === 0 ? 'no-bets' : ''}`}>
                                <Lightbulb size={10} />
                                {betCount}
                              </span>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

        </div>
      </div>
    </>
  )
}

export default Dashboard
