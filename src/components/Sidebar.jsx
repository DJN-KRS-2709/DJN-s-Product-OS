import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { LayoutDashboard, CheckSquare, FolderOpen, ChevronDown, ChevronRight, FileText, Lightbulb, Calendar, Terminal, User, Send, Mic, Sun, Moon, Search, ExternalLink, BarChart3, PenTool, Settings, TrendingUp, Target, Inbox, LogOut, Layers } from 'lucide-react'

const SLACK_POLL_INTERVAL = 30000 // 30 seconds

// Demo domains for onboarding tour
const DEMO_DOMAINS = [
  {
    name: 'financial-platform',
    bets: [
      { name: 'Self-Serve Cost Allocation', path: 'domains/financial-platform/self-serve-cost-allocation' },
      { name: 'Automated Reconciliation', path: 'domains/financial-platform/auto-reconciliation' }
    ],
    goals: [
      { name: 'Reduce Finance Support Load', path: 'domains/financial-platform/goals/reduce-support.md' },
      { name: 'Improve Data Accuracy', path: 'domains/financial-platform/goals/data-accuracy.md' }
    ]
  },
  {
    name: 'monetization',
    bets: [
      { name: 'Real-Time Revenue Dashboard', path: 'domains/monetization/realtime-revenue' }
    ],
    goals: [
      { name: 'Revenue Visibility', path: 'domains/monetization/goals/revenue-visibility.md' }
    ]
  }
]

function Sidebar({ structure, currentView, onNavigate, terminalOpen, onToggleTerminal, voiceOverlayOpen, onToggleVoiceOverlay, currentUser, currentUserData, onLogout, demoMode, actionCount = 0 }) {
  const [expandedDomains, setExpandedDomains] = useState({})
  const [slackUnread, setSlackUnread] = useState(0)

  // Wrapper to dispatch event when navigating (exits terminal focus mode)
  const handleNavigate = useCallback((path) => {
    window.dispatchEvent(new CustomEvent('sidebar-navigation'))
    onNavigate(path)
  }, [onNavigate])
  const [notificationsEnabled, setNotificationsEnabled] = useState(false)
  const lastNotifiedRef = useRef(new Set())
  const [hiddenItems, setHiddenItems] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('pm-os-hidden-items')) || { domains: [], bets: [] }
    } catch {
      return { domains: [], bets: [] }
    }
  })

  useEffect(() => {
    const handler = () => {
      try {
        setHiddenItems(JSON.parse(localStorage.getItem('pm-os-hidden-items')) || { domains: [], bets: [] })
      } catch {
        setHiddenItems({ domains: [], bets: [] })
      }
    }
    window.addEventListener('workspace-visibility-changed', handler)
    return () => window.removeEventListener('workspace-visibility-changed', handler)
  }, [])

  const filteredDomains = useMemo(() => {
    return (structure.domains || [])
      .filter(d => !hiddenItems.domains.includes(d.name))
      .map(d => ({
        ...d,
        activeBets: (d.activeBets || []).filter(b => !hiddenItems.bets.includes(`${d.name}/${b.name}`)),
        folders: (d.folders || []).filter(f => !hiddenItems.bets.includes(`${d.name}/${f.name}`)),
      }))
  }, [structure.domains, hiddenItems])

  const [isDark, setIsDark] = useState(() => {
    const saved = localStorage.getItem('theme')
    return saved === 'dark'
  })

  useEffect(() => {
    document.documentElement.dataset.theme = isDark ? 'dark' : 'light'
    localStorage.setItem('theme', isDark ? 'dark' : 'light')
  }, [isDark])

  // Voice control for theme toggle
  useEffect(() => {
    const handleVoiceTheme = (event) => {
      const { mode } = event.detail
      setIsDark(mode === 'dark')
    }
    window.addEventListener('voice-theme', handleVoiceTheme)
    return () => window.removeEventListener('voice-theme', handleVoiceTheme)
  }, [])

  // Request notification permission on mount
  useEffect(() => {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().then(permission => {
        setNotificationsEnabled(permission === 'granted')
      })
    } else if ('Notification' in window && Notification.permission === 'granted') {
      setNotificationsEnabled(true)
    }
  }, [])

  // Poll for Slack unread messages
  useEffect(() => {
    if (!currentUser) return

    const checkUnread = async () => {
      try {
        const res = await fetch(`/api/slack/unread?user=${encodeURIComponent(currentUser)}`)
        if (!res.ok) return

        const data = await res.json()
        if (!data.authenticated) return

        setSlackUnread(data.unreadCount || 0)

        // Show browser notifications for new messages
        if (notificationsEnabled && data.messages?.length > 0) {
          for (const msg of data.messages) {
            const msgKey = `${msg.channelId}-${msg.id}`
            if (!lastNotifiedRef.current.has(msgKey)) {
              lastNotifiedRef.current.add(msgKey)

              // Only notify if not on Updates page
              if (currentView !== 'updates') {
                new Notification(`New ${msg.type === 'dm' ? 'DM' : 'mention'} from ${msg.userName}`, {
                  body: msg.text,
                  icon: '/logo.svg',
                  tag: msgKey
                })
              }
            }
          }

          // Keep only recent notifications in memory
          if (lastNotifiedRef.current.size > 100) {
            const arr = Array.from(lastNotifiedRef.current)
            lastNotifiedRef.current = new Set(arr.slice(-50))
          }
        }
      } catch (e) {
        // Silently fail - don't spam console
      }
    }

    // Check immediately
    checkUnread()

    // Then poll every 30 seconds
    const interval = setInterval(checkUnread, SLACK_POLL_INTERVAL)
    return () => clearInterval(interval)
  }, [currentUser, notificationsEnabled, currentView])

  // Mark as seen when navigating to Updates page
  useEffect(() => {
    if (currentView === 'updates' && currentUser && slackUnread > 0) {
      fetch(`/api/slack/mark-seen?user=${encodeURIComponent(currentUser)}`, { method: 'POST' })
        .then(() => setSlackUnread(0))
        .catch((err) => {
          console.error('Failed to mark Slack messages as seen:', err)
        })
    }
  }, [currentView, currentUser, slackUnread])

  const toggleDomain = (domain) => {
    setExpandedDomains(prev => ({
      ...prev,
      [domain]: !prev[domain]
    }))
  }

  return (
    <aside className="sidebar">
      {/* Spacer for macOS traffic light buttons in Electron */}
      <div className="sidebar-titlebar" />
      <div className="sidebar-header">
        <div className="sidebar-logo">
          <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="Product OS" width="32" height="32" />
          <div>
            <h1>Product OS</h1>
            <div className="subtitle">Operating System</div>
          </div>
        </div>
        {currentUser && (
          <div className="current-user">
            {currentUserData?.picture ? (
              <img
                src={currentUserData.picture}
                alt={currentUser}
                className="user-avatar-small"
                referrerPolicy="no-referrer"
              />
            ) : (
              <User size={14} />
            )}
            <span>{currentUserData?.name || currentUser}</span>
          </div>
        )}
      </div>

      <nav className="sidebar-nav" data-tour="sidebar-nav">
        <div
          className={`nav-item ${currentView === 'dashboard' || currentView === '' ? 'active' : ''}`}
          onClick={() => handleNavigate('/')}
          data-tour="dashboard"
        >
          <LayoutDashboard />
          Dashboard
        </div>
        <div
          className={`nav-item ${currentView === 'okrs' ? 'active' : ''}`}
          onClick={() => handleNavigate('/okrs')}
        >
          <BarChart3 />
          OKRs
        </div>
        <div
          className={`nav-item ${currentView === 'metrics' ? 'active' : ''}`}
          onClick={() => handleNavigate('/metrics')}
          data-tour="metrics"
        >
          <TrendingUp />
          Metrics
        </div>
        <div
          className={`nav-item ${currentView === 'updates' ? 'active' : ''}`}
          onClick={() => handleNavigate('/updates')}
          data-tour="updates"
        >
          <Send />
          Updates
          {slackUnread > 0 && (
            <span className="nav-badge">{slackUnread > 9 ? '9+' : slackUnread}</span>
          )}
        </div>
        <div
          className={`nav-item ${currentView === 'actions' ? 'active' : ''}`}
          onClick={() => handleNavigate('/actions')}
        >
          <Inbox />
          Actions
          {actionCount > 0 && (
            <span className="nav-badge">{actionCount}</span>
          )}
        </div>
        <div
          className={`nav-item ${currentView === 'tasks' ? 'active' : ''}`}
          onClick={() => handleNavigate('/tasks')}
          data-tour="tasks"
        >
          <CheckSquare />
          Tasks
        </div>
        <div
          className={`nav-item ${currentView === 'calendar' ? 'active' : ''}`}
          onClick={() => handleNavigate('/calendar')}
          data-tour="calendar"
        >
          <Calendar />
          Calendar
        </div>
        <div
          className="nav-item nav-item-external"
          onClick={() => {
            const url = 'https://fine-ops.spotify.net/rapidly/review'
            if (window.electronAPI?.openExternal) {
              window.electronAPI.openExternal(url)
            } else {
              window.open(url, '_blank', 'noopener,noreferrer')
            }
          }}
          title="Open Rapidly — PRD critique, JTBD, and user flows"
        >
          <Layers size={18} />
          Prototyping
          <ExternalLink size={12} className="external-icon" />
        </div>
        <div
          className={`nav-item ${currentView === 'draw' ? 'active' : ''}`}
          onClick={() => handleNavigate('/draw')}
          data-tour="diagrams"
        >
          <PenTool />
          Diagrams
        </div>
        <div
          className={`nav-item ${voiceOverlayOpen ? 'active' : ''}`}
          onClick={onToggleVoiceOverlay}
          title="Toggle voice assistant (Ctrl+Shift+V)"
        >
          <Mic />
          Voice
        </div>
        <div
          className={`nav-item ${terminalOpen ? 'active' : ''}`}
          onClick={onToggleTerminal}
          title="Toggle terminal (Ctrl+`)"
          data-tour="terminal"
        >
          <Terminal />
          Terminal
        </div>
      </nav>

      <div className="sidebar-content" data-tour="domains">
        {/* Strategy Section */}
        {structure.strategy && structure.strategy.length > 0 && (
          <div className="sidebar-section">
            <div className="sidebar-section-header">
              <Target size={14} />
              Strategy
            </div>
            {structure.strategy.map(file => (
              <div
                key={file.path}
                className="domain-item"
                onClick={() => handleNavigate(`/strategy/${file.name}`)}
              >
                <FileText size={14} />
                {file.name.replace(/_/g, ' ')}
              </div>
            ))}
          </div>
        )}

        {/* Workspace setup instructions */}
        {structure.error && (
          <div className="sidebar-section" style={{ padding: '16px 12px', color: 'var(--text-secondary)', fontSize: '13px', lineHeight: '1.6' }}>
            <div style={{ fontWeight: 600, marginBottom: '8px', color: 'var(--text-warning, #e6a700)', fontSize: '14px' }}>
              Workspace not configured
            </div>
            <p style={{ margin: '0 0 10px' }}>
              PM OS needs a workspace directory to store your domains, bets, and tasks.
            </p>
            <div style={{ background: 'var(--bg-secondary, #f5f5f5)', borderRadius: '6px', padding: '10px', fontSize: '12px', fontFamily: 'monospace', marginBottom: '10px' }}>
              <div style={{ color: 'var(--text-tertiary, #888)', marginBottom: '4px' }}># Add to .env.local:</div>
              <div>WORKSPACE_ROOT=/path/to/workspace</div>
            </div>
            <p style={{ margin: '0 0 6px' }}>
              Then restart the dev server.
            </p>
            <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-tertiary, #888)' }}>
              See <code style={{ fontSize: '11px' }}>.env.local.example</code> for all options.
            </p>
          </div>
        )}

        {/* Domains Section */}
        <div className="sidebar-section">
          <div className="sidebar-section-header">
            <FolderOpen size={14} />
            Domains
          </div>
          {(demoMode ? DEMO_DOMAINS : filteredDomains).map(domain => (
            <div key={domain.name}>
              <div
                className={`domain-item ${expandedDomains[domain.name] ? 'active' : ''}`}
              >
                <span
                  className="domain-expand"
                  onClick={(e) => { e.stopPropagation(); toggleDomain(domain.name) }}
                >
                  {expandedDomains[domain.name] ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </span>
                <span
                  className="domain-name"
                  onClick={() => handleNavigate(`/domain/${domain.name}`)}
                >
                  {domain.name}
                </span>
              </div>
              {expandedDomains[domain.name] && (
                <>
                  {domain.activeBets.map(bet => (
                    <div
                      key={bet.path}
                      className="bet-item"
                      onClick={() => handleNavigate(`/domain/${domain.name}/bet/${bet.name}`)}
                    >
                      <Lightbulb size={12} style={{ display: 'inline', marginRight: 6 }} />
                      {bet.name}
                    </div>
                  ))}
                  {domain.folders.filter(f => f.name !== '01_active_bets').map(folder => (
                    <div
                      key={folder.path}
                      className="bet-item"
                      onClick={() => handleNavigate(`/domain/${domain.name}/${folder.name}`)}
                    >
                      <FolderOpen size={12} style={{ display: 'inline', marginRight: 6 }} />
                      {folder.name.replace(/^\d+_/, '')}
                    </div>
                  ))}
                </>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="sidebar-footer">
        <div
          className={`nav-item settings-link ${currentView === 'settings' ? 'active' : ''}`}
          onClick={() => handleNavigate('/settings')}
          data-tour="settings"
        >
          <Settings />
          <span>Settings</span>
          <div className={`theme-indicator ${isDark ? 'dark' : 'light'}`}>
            {isDark ? <Moon size={12} /> : <Sun size={12} />}
          </div>
        </div>
        {onLogout && (
          <div
            className="nav-item logout-link"
            onClick={onLogout}
            title="Sign out"
          >
            <LogOut size={16} />
            <span>Sign out</span>
          </div>
        )}
      </div>
    </aside>
  )
}

export default Sidebar
