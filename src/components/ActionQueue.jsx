import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { Inbox, RefreshCw, ChevronDown, ChevronRight, Check, X, History, Play } from 'lucide-react'
import ActionCard from './ActionCard'

const FILTER_OPTIONS = ['all', 'pending', 'executed', 'dismissed', 'expired']

const TRIGGERS = [
  { name: 'stale_bets', label: 'Stale Bets' },
  { name: 'upcoming_meetings', label: 'Meeting Prep' },
  { name: 'status_drift', label: 'Status Drift' },
  { name: 'weekly_digest', label: 'Weekly Digest' }
]

export default function ActionQueue({ currentUser }) {
  const [actions, setActions] = useState([])
  const [stats, setStats] = useState(null)
  const [filter, setFilter] = useState('pending')
  const [showHistory, setShowHistory] = useState(false)
  const [triggerLoading, setTriggerLoading] = useState(false)

  const fetchActions = useCallback(async () => {
    try {
      const params = new URLSearchParams()
      if (currentUser) params.set('user', currentUser)
      params.set('limit', '100')
      const res = await fetch(`/api/actions?${params}`)
      if (res.ok) {
        const data = await res.json()
        setActions(data)
      }
    } catch (err) {
      console.error('Failed to fetch actions:', err)
    }
  }, [currentUser])

  const fetchStats = useCallback(async () => {
    try {
      const params = currentUser ? `?user=${encodeURIComponent(currentUser)}` : ''
      const res = await fetch(`/api/actions/stats${params}`)
      if (res.ok) setStats(await res.json())
    } catch {
      // Non-critical
    }
  }, [currentUser])

  useEffect(() => {
    fetchActions()
    fetchStats()
  }, [fetchActions, fetchStats])

  // SSE for real-time updates
  useEffect(() => {
    const eventSource = new EventSource('/api/events')

    const handleCreated = (e) => {
      const action = JSON.parse(e.data)
      setActions(prev => [action, ...prev])
      fetchStats()
    }

    const handleBatchCreated = (e) => {
      const newActions = JSON.parse(e.data)
      setActions(prev => [...newActions, ...prev])
      fetchStats()
    }

    const handleUpdated = (e) => {
      const updated = JSON.parse(e.data)
      setActions(prev => prev.map(a => a.id === updated.id ? updated : a))
      fetchStats()
    }

    const handleExpired = (e) => {
      const expired = JSON.parse(e.data)
      const expiredIds = new Set(expired.map(a => a.id))
      setActions(prev => prev.map(a => expiredIds.has(a.id) ? { ...a, status: 'expired' } : a))
      fetchStats()
    }

    eventSource.addEventListener('action:created', handleCreated)
    eventSource.addEventListener('action:batch-created', handleBatchCreated)
    eventSource.addEventListener('action:updated', handleUpdated)
    eventSource.addEventListener('action:expired', handleExpired)

    return () => eventSource.close()
  }, [fetchStats])

  const handleApprove = useCallback(async (id, editedPayload) => {
    const body = editedPayload ? { editedPayload } : undefined
    const res = await fetch(`/api/actions/${id}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    })
    if (res.ok) {
      const data = await res.json()
      setActions(prev => prev.map(a => a.id === id ? data.action : a))
      fetchStats()
    }
  }, [fetchStats])

  const handleDismiss = useCallback(async (id) => {
    const res = await fetch(`/api/actions/${id}/dismiss`, { method: 'POST' })
    if (res.ok) {
      const data = await res.json()
      setActions(prev => prev.map(a => a.id === id ? data.action : a))
      fetchStats()
    }
  }, [fetchStats])

  const handleGroupApprove = useCallback(async (groupId) => {
    const res = await fetch(`/api/actions/group/${groupId}/approve`, { method: 'POST' })
    if (res.ok) {
      fetchActions()
      fetchStats()
    }
  }, [fetchActions, fetchStats])

  const handleGroupDismiss = useCallback(async (groupId) => {
    const res = await fetch(`/api/actions/group/${groupId}/dismiss`, { method: 'POST' })
    if (res.ok) {
      fetchActions()
      fetchStats()
    }
  }, [fetchActions, fetchStats])

  const [triggerMenuOpen, setTriggerMenuOpen] = useState(false)
  const triggerMenuRef = useRef(null)

  // Close trigger menu on outside click
  useEffect(() => {
    if (!triggerMenuOpen) return
    const handleClick = (e) => {
      if (triggerMenuRef.current && !triggerMenuRef.current.contains(e.target)) {
        setTriggerMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [triggerMenuOpen])

  const runTrigger = useCallback(async (triggerName) => {
    setTriggerLoading(true)
    setTriggerMenuOpen(false)
    try {
      const params = currentUser ? `?user=${encodeURIComponent(currentUser)}` : ''
      await fetch(`/api/actions/trigger/${triggerName}${params}`, { method: 'POST' })
    } catch (err) {
      console.error('Trigger failed:', err)
    } finally {
      setTriggerLoading(false)
    }
  }, [currentUser])

  const runAllTriggers = useCallback(async () => {
    setTriggerLoading(true)
    setTriggerMenuOpen(false)
    try {
      const params = currentUser ? `?user=${encodeURIComponent(currentUser)}` : ''
      for (const trigger of TRIGGERS) {
        await fetch(`/api/actions/trigger/${trigger.name}${params}`, { method: 'POST' })
      }
    } catch (err) {
      console.error('Trigger failed:', err)
    } finally {
      setTriggerLoading(false)
    }
  }, [currentUser])

  // Filter and group actions
  const filteredActions = useMemo(() => {
    if (filter === 'all') return actions
    return actions.filter(a => a.status === filter)
  }, [actions, filter])

  const { grouped, ungrouped } = useMemo(() => {
    const groups = {}
    const solo = []

    for (const action of filteredActions) {
      if (action.groupId) {
        if (!groups[action.groupId]) {
          groups[action.groupId] = {
            groupId: action.groupId,
            label: action.groupLabel || 'Grouped Actions',
            actions: []
          }
        }
        groups[action.groupId].actions.push(action)
      } else {
        solo.push(action)
      }
    }

    return { grouped: Object.values(groups), ungrouped: solo }
  }, [filteredActions])

  const pendingCount = actions.filter(a => a.status === 'pending').length
  const historyActions = actions.filter(a => a.status !== 'pending')

  return (
    <div className="action-queue">
      {/* Header */}
      <div className="action-queue-header">
        <div className="action-queue-title">
          <Inbox size={22} />
          <h2>Action Queue</h2>
          {pendingCount > 0 && (
            <span className="action-queue-badge">{pendingCount}</span>
          )}
        </div>

        <div className="action-queue-controls" ref={triggerMenuRef}>
          <div className="action-trigger-dropdown">
            <button
              className="action-trigger-btn"
              onClick={() => setTriggerMenuOpen(!triggerMenuOpen)}
              disabled={triggerLoading}
            >
              <RefreshCw size={14} className={triggerLoading ? 'spin' : ''} />
              Check for actions
              <ChevronDown size={12} />
            </button>
            {triggerMenuOpen && (
              <div className="action-trigger-menu">
                {TRIGGERS.map(trigger => (
                  <button
                    key={trigger.name}
                    className="action-trigger-menu-item"
                    onClick={() => runTrigger(trigger.name)}
                  >
                    <Play size={12} />
                    {trigger.label}
                  </button>
                ))}
                <div className="action-trigger-menu-divider" />
                <button
                  className="action-trigger-menu-item"
                  onClick={runAllTriggers}
                >
                  <RefreshCw size={12} />
                  Run All
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Stats bar */}
      {stats && (
        <div className="action-stats-bar">
          <span>{stats.pending} pending</span>
          <span className="action-stats-sep" />
          <span>{stats.approvedToday} approved today</span>
          <span className="action-stats-sep" />
          <span>{stats.approvalRate}% approval rate</span>
          {stats.editRate > 0 && (
            <>
              <span className="action-stats-sep" />
              <span>{stats.editRate}% edited before approve</span>
            </>
          )}
        </div>
      )}

      {/* Filter */}
      <div className="action-filter-bar">
        {FILTER_OPTIONS.map(opt => (
          <button
            key={opt}
            className={`action-filter-btn ${filter === opt ? 'active' : ''}`}
            onClick={() => setFilter(opt)}
          >
            {opt.charAt(0).toUpperCase() + opt.slice(1)}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="action-queue-content">
        {/* Grouped actions */}
        {grouped.map(group => (
          <ActionGroup
            key={group.groupId}
            group={group}
            onApprove={handleApprove}
            onDismiss={handleDismiss}
            onGroupApprove={handleGroupApprove}
            onGroupDismiss={handleGroupDismiss}
          />
        ))}

        {/* Ungrouped actions */}
        {ungrouped.map(action => (
          <ActionCard
            key={action.id}
            action={action}
            onApprove={handleApprove}
            onDismiss={handleDismiss}
          />
        ))}

        {/* Empty state */}
        {filteredActions.length === 0 && (
          <div className="action-queue-empty">
            <Inbox size={40} strokeWidth={1} />
            <p>{filter === 'pending' ? 'No pending actions' : `No ${filter} actions`}</p>
            {filter === 'pending' && (
              <button className="action-trigger-btn" onClick={runAllTriggers} disabled={triggerLoading}>
                <RefreshCw size={14} className={triggerLoading ? 'spin' : ''} />
                Check for actions
              </button>
            )}
          </div>
        )}
      </div>

      {/* History section */}
      {filter === 'pending' && historyActions.length > 0 && (
        <div className="action-history-section">
          <div
            className="action-history-toggle"
            onClick={() => setShowHistory(!showHistory)}
          >
            {showHistory ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            <History size={14} />
            <span>Recent history ({historyActions.length})</span>
          </div>
          {showHistory && (
            <div className="action-history-list">
              {historyActions.slice(0, 20).map(action => (
                <ActionCard
                  key={action.id}
                  action={action}
                  onApprove={handleApprove}
                  onDismiss={handleDismiss}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function ActionGroup({ group, onApprove, onDismiss, onGroupApprove, onGroupDismiss }) {
  const [collapsed, setCollapsed] = useState(false)
  const pendingInGroup = group.actions.filter(a => a.status === 'pending').length

  return (
    <div className="action-group">
      <div className="action-group-header">
        <div
          className="action-group-title"
          onClick={() => setCollapsed(!collapsed)}
        >
          {collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
          <span>{group.label}</span>
          <span className="action-group-count">{group.actions.length}</span>
        </div>
        {pendingInGroup > 0 && (
          <div className="action-group-actions">
            <button
              className="action-approve-btn action-approve-btn--small"
              onClick={() => onGroupApprove(group.groupId)}
            >
              <Check size={12} />
              Approve All
            </button>
            <button
              className="action-dismiss-btn action-dismiss-btn--small"
              onClick={() => onGroupDismiss(group.groupId)}
            >
              <X size={12} />
              Dismiss All
            </button>
          </div>
        )}
      </div>
      {!collapsed && (
        <div className="action-group-body">
          {group.actions.map(action => (
            <ActionCard
              key={action.id}
              action={action}
              onApprove={onApprove}
              onDismiss={onDismiss}
            />
          ))}
        </div>
      )}
    </div>
  )
}
