import { useState, useEffect, useRef } from 'react'
import { LayoutDashboard, CheckSquare, FolderOpen, ChevronDown, ChevronRight, FileText, Target, Lightbulb, Calendar, Terminal, User, Send, MessageSquare, Sun, Moon, Search, ExternalLink, BarChart3, PenTool, Settings, Plug } from 'lucide-react'

const SLACK_POLL_INTERVAL = 30000 // 30 seconds

// Demo domains for onboarding tour
const DEMO_DOMAINS = [
  {
    name: 'financial-platform',
    bets: [
      { name: 'Self-Serve Cost Allocation', path: 'domains/financial-platform/01_active_bets/self-serve-cost-allocation' },
      { name: 'Automated Reconciliation', path: 'domains/financial-platform/01_active_bets/auto-reconciliation' }
    ],
    goals: [
      { name: 'Reduce Finance Support Load', path: 'domains/financial-platform/goals/reduce-support.md' },
      { name: 'Improve Data Accuracy', path: 'domains/financial-platform/goals/data-accuracy.md' }
    ]
  },
  {
    name: 'monetization',
    bets: [
      { name: 'Real-Time Revenue Dashboard', path: 'domains/monetization/01_active_bets/realtime-revenue' }
    ],
    goals: [
      { name: 'Revenue Visibility', path: 'domains/monetization/goals/revenue-visibility.md' }
    ]
  }
]

function Sidebar({ structure, currentView, onNavigate, terminalOpen, onToggleTerminal, currentUser, demoMode }) {
  const [expandedDomains, setExpandedDomains] = useState({})
  const [slackUnread, setSlackUnread] = useState(0)
  const [notificationsEnabled, setNotificationsEnabled] = useState(false)
  const lastNotifiedRef = useRef(new Set())
  const [isDark, setIsDark] = useState(() => {
    const saved = localStorage.getItem('theme')
    return saved === 'dark'
  })

  useEffect(() => {
    document.documentElement.dataset.theme = isDark ? 'dark' : 'light'
    localStorage.setItem('theme', isDark ? 'dark' : 'light')
  }, [isDark])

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
            <User size={14} />
            <span>{currentUser}</span>
          </div>
        )}
      </div>

      <nav className="sidebar-nav" data-tour="sidebar-nav">
        <div
          className={`nav-item ${currentView === 'dashboard' || currentView === '' ? 'active' : ''}`}
          onClick={() => onNavigate('/')}
          data-tour="dashboard"
        >
          <LayoutDashboard />
          Dashboard
        </div>
        <div
          className={`nav-item ${currentView === 'tasks' ? 'active' : ''}`}
          onClick={() => onNavigate('/tasks')}
          data-tour="tasks"
        >
          <CheckSquare />
          Tasks
        </div>
        <div
          className={`nav-item ${currentView === 'goals' ? 'active' : ''}`}
          onClick={() => onNavigate('/goals')}
          data-tour="goals"
        >
          <Target />
          Goals
        </div>
        <div
          className={`nav-item ${currentView === 'calendar' ? 'active' : ''}`}
          onClick={() => onNavigate('/calendar')}
          data-tour="calendar"
        >
          <Calendar />
          Calendar
        </div>
        <div
          className={`nav-item ${currentView === 'updates' ? 'active' : ''}`}
          onClick={() => onNavigate('/updates')}
          data-tour="updates"
        >
          <Send />
          Updates
          {slackUnread > 0 && (
            <span className="nav-badge">{slackUnread > 9 ? '9+' : slackUnread}</span>
          )}
        </div>
        <div
          className={`nav-item ${currentView === 'metrics' ? 'active' : ''}`}
          onClick={() => onNavigate('/metrics')}
          data-tour="metrics"
        >
          <BarChart3 />
          Metrics
        </div>
        <div
          className={`nav-item ${currentView === 'draw' ? 'active' : ''}`}
          onClick={() => onNavigate('/draw')}
          data-tour="diagrams"
        >
          <PenTool />
          Diagrams
        </div>
        <a
          className="nav-item external-link"
          href="https://fine-ops.spotify.net/synka"
          target="_blank"
          rel="noopener noreferrer"
        >
          <Search />
          Synka
          <ExternalLink size={12} className="external-icon" />
        </a>
        <a
          className="nav-item external-link"
          href="https://workbench.spotify.net/my-workbench"
          target="_blank"
          rel="noopener noreferrer"
        >
          <Terminal />
          Workbench
          <ExternalLink size={12} className="external-icon" />
        </a>
        <div
          className={`nav-item ${terminalOpen ? 'active' : ''}`}
          onClick={onToggleTerminal}
          title="Toggle terminal (Ctrl+`)"
          data-tour="terminal"
        >
          <Terminal />
          Terminal
        </div>
        <div
          className={`nav-item ${currentView === 'integrations' ? 'active' : ''}`}
          onClick={() => onNavigate('/integrations')}
          data-tour="integrations"
        >
          <Plug />
          Integrations
        </div>
      </nav>

      <div className="sidebar-content" data-tour="domains">
        {/* Strategy Section */}
        {structure.strategy.length > 0 && (
          <div className="sidebar-section">
            <div className="sidebar-section-header">
              <Target size={14} />
              Strategy
            </div>
            {structure.strategy.map(file => (
              <div
                key={file.path}
                className="domain-item"
                onClick={() => onNavigate(`/strategy/${file.name}`)}
              >
                <FileText size={14} />
                {file.name.replace(/_/g, ' ')}
              </div>
            ))}
          </div>
        )}

        {/* Domains Section */}
        <div className="sidebar-section">
          <div className="sidebar-section-header">
            <FolderOpen size={14} />
            Domains
          </div>
          {(demoMode ? DEMO_DOMAINS : structure.domains).map(domain => (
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
                  onClick={() => onNavigate(`/domain/${domain.name}`)}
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
                      onClick={() => onNavigate(`/domain/${domain.name}/bet/${bet.name}`)}
                    >
                      <Lightbulb size={12} style={{ display: 'inline', marginRight: 6 }} />
                      {bet.name}
                    </div>
                  ))}
                  {domain.folders.filter(f => f.name !== '01_active_bets').map(folder => (
                    <div
                      key={folder.path}
                      className="bet-item"
                      onClick={() => onNavigate(`/domain/${domain.name}/${folder.name}`)}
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
          onClick={() => onNavigate('/settings')}
          data-tour="settings"
        >
          <Settings />
          <span>Settings</span>
          <div className={`theme-indicator ${isDark ? 'dark' : 'light'}`}>
            {isDark ? <Moon size={12} /> : <Sun size={12} />}
          </div>
        </div>
      </div>
    </aside>
  )
}

export default Sidebar
