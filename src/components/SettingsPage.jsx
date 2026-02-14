import { useState, useEffect, lazy, Suspense } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { Settings, Link2, Palette, BarChart3, Check, Loader2, RefreshCw, ExternalLink, Sun, Moon, Bell, BellOff, Eye, EyeOff, MousePointer, Zap, Users, Clock, TrendingUp, AlertCircle, CircleDot, Wrench, Save, Info, Gift, ScrollText, FolderOpen, ChevronDown, ChevronRight } from 'lucide-react'
import { AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'
import ChroniclePage from './ChroniclePage'

const WrappedPage = lazy(() => import('./WrappedPage'))

const VALID_TABS = ['integrations', 'preferences', 'configuration', 'analytics', 'chronicle', 'wrapped']

function SettingsPage({ currentUser, refreshKey, demoMode }) {
  const { tab } = useParams()
  const navigate = useNavigate()
  const activeTab = VALID_TABS.includes(tab) ? tab : 'integrations'
  const setActiveTab = (t) => navigate(`/settings/${t}`, { replace: true })

  return (
    <div className="settings-page">
      <div className="settings-header">
        <div className="settings-title">
          <Settings size={24} />
          <h1>Settings</h1>
        </div>
        <p className="settings-subtitle">
          Manage integrations, preferences, and analytics
        </p>
      </div>

      <div className="settings-tabs">
        <button
          className={`settings-tab ${activeTab === 'integrations' ? 'active' : ''}`}
          onClick={() => setActiveTab('integrations')}
        >
          <Link2 size={16} />
          Integrations
        </button>
        <button
          className={`settings-tab ${activeTab === 'preferences' ? 'active' : ''}`}
          onClick={() => setActiveTab('preferences')}
        >
          <Palette size={16} />
          Preferences
        </button>
        <button
          className={`settings-tab ${activeTab === 'configuration' ? 'active' : ''}`}
          onClick={() => setActiveTab('configuration')}
        >
          <Wrench size={16} />
          Configuration
        </button>
        <button
          className={`settings-tab ${activeTab === 'analytics' ? 'active' : ''}`}
          onClick={() => setActiveTab('analytics')}
        >
          <BarChart3 size={16} />
          Analytics
        </button>
        <button
          className={`settings-tab ${activeTab === 'chronicle' ? 'active' : ''}`}
          onClick={() => setActiveTab('chronicle')}
        >
          <ScrollText size={16} />
          Chronicle
        </button>
        <button
          className={`settings-tab ${activeTab === 'wrapped' ? 'active' : ''}`}
          onClick={() => setActiveTab('wrapped')}
        >
          <Gift size={16} />
          Wrapped
        </button>
      </div>

      <div className="settings-content">
        {activeTab === 'integrations' && <IntegrationsTab currentUser={currentUser} />}
        {activeTab === 'preferences' && <PreferencesTab />}
        {activeTab === 'configuration' && <ConfigurationTab />}
        {activeTab === 'analytics' && <AnalyticsTab currentUser={currentUser} />}
        {activeTab === 'chronicle' && <ChroniclePage refreshKey={refreshKey} currentUser={currentUser} demoMode={demoMode} />}
        {activeTab === 'wrapped' && (
          <Suspense fallback={<div style={{ padding: 24, color: 'var(--text-muted)' }}>Loading...</div>}>
            <WrappedPage currentUser={currentUser} />
          </Suspense>
        )}
      </div>
    </div>
  )
}

// Static integration metadata — cards render immediately, status populates async
const INTEGRATION_DEFS = [
  { id: 'google-calendar', name: 'Google Calendar', type: 'OAuth', description: 'Sync your calendar to view meetings and schedule bookings', isAutoConfigured: false },
  { id: 'slack', name: 'Slack', type: 'OAuth', description: 'View mentions, DMs, and receive notifications', isAutoConfigured: false },
  { id: 'jira', name: 'Jira', type: 'API', description: 'Link bets to Jira epics and sync task progress', isAutoConfigured: false },
  { id: 'groove', name: 'Groove', type: 'API', description: 'Create and track initiatives, DoDs, and epics that auto-sync to Jira', isAutoConfigured: true },
  { id: 'bigquery', name: 'BigQuery', type: 'API', description: 'Execute product analytics queries with read-only access to approved datasets', isAutoConfigured: true },
  { id: 'secret-manager', name: 'GCP Secret Manager', type: 'API', description: 'Securely stores OAuth tokens, API keys, and service credentials', isAutoConfigured: true },
  { id: 'netsuite', name: 'Netsuite Gateway', type: 'API', description: 'Fetch financial export data for metrics and reconciliation', isAutoConfigured: true },
]

function IntegrationsTab({ currentUser }) {
  // Status map keyed by integration id, null = still loading
  const [statusMap, setStatusMap] = useState({})
  const [refreshing, setRefreshing] = useState(false)

  // Jira configuration form
  const [showJiraForm, setShowJiraForm] = useState(false)
  const [jiraToken, setJiraToken] = useState('')
  const [jiraEmail, setJiraEmail] = useState('')
  const [jiraSaving, setJiraSaving] = useState(false)
  const [jiraError, setJiraError] = useState(null)
  const [jiraSuccess, setJiraSuccess] = useState(null)

  const loadStatuses = async () => {
    if (!currentUser) return
    try {
      const res = await fetch(`/api/integrations/status?user=${encodeURIComponent(currentUser)}`)
      const data = await res.json()
      const map = {}
      for (const i of (data.integrations || [])) {
        map[i.id] = i
      }
      setStatusMap(map)
    } catch (e) {
      console.error('Failed to load integrations:', e)
    }
  }

  const refreshIntegrations = async () => {
    setRefreshing(true)
    await loadStatuses()
    setRefreshing(false)
  }

  useEffect(() => { loadStatuses() }, [currentUser])

  const startOAuthFlow = (path) => {
    const authUrl = `${path}?user=${encodeURIComponent(currentUser)}&redirect=${encodeURIComponent('/settings')}`
    if (window.electronAPI?.isElectron) {
      window.electronAPI.openExternal(`http://localhost:31415${authUrl}`)
    } else {
      window.location.href = authUrl
    }
  }

  const handleConnect = (integration) => {
    if (integration.id === 'google-calendar') startOAuthFlow('/api/auth/google')
    else if (integration.id === 'slack') startOAuthFlow('/api/auth/slack')
    else if (integration.id === 'jira') setShowJiraForm(true)
  }

  const handleDisconnect = async (integration) => {
    const endpoints = {
      'google-calendar': '/api/auth/google/logout',
      'slack': '/api/auth/slack/logout',
      'jira': '/api/jira/logout'
    }
    const endpoint = endpoints[integration.id]
    if (endpoint) {
      await fetch(`${endpoint}?user=${encodeURIComponent(currentUser)}`, { method: 'POST' })
      await refreshIntegrations()
    }
  }

  const saveJiraToken = async (e) => {
    e.preventDefault()
    if (!jiraToken.trim()) return

    setJiraSaving(true)
    setJiraError(null)
    setJiraSuccess(null)

    try {
      const res = await fetch('/api/jira/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user: currentUser, email: jiraEmail.trim(), token: jiraToken.trim() })
      })

      const data = await res.json()

      if (!res.ok) {
        throw new Error(data.error || 'Failed to save token')
      }

      setJiraSuccess(`Connected as ${data.displayName || data.emailAddress}`)
      setJiraToken('')
      setShowJiraForm(false)
      await refreshIntegrations()
    } catch (e) {
      setJiraError(e.message)
    } finally {
      setJiraSaving(false)
    }
  }

  const hasStatuses = Object.keys(statusMap).length > 0
  const connectedCount = INTEGRATION_DEFS.filter(d => statusMap[d.id]?.status === 'connected').length
  const canConnect = new Set(['google-calendar', 'slack', 'jira'])
  const canDisconnect = new Set(['google-calendar', 'slack', 'jira'])

  return (
    <div className="settings-section">
      <div className="settings-integrations-header">
        <div>
          <h2>Connected Services</h2>
          <p className="settings-section-desc">
            Manage integrations with external services and APIs.
          </p>
        </div>
        <div className="settings-integrations-actions">
          {hasStatuses && (
            <div className="integrations-summary">
              <span className="summary-count">{connectedCount}/{INTEGRATION_DEFS.length}</span>
              <span className="summary-label">connected</span>
            </div>
          )}
          <button className="btn-icon" onClick={refreshIntegrations} disabled={refreshing}>
            <RefreshCw size={16} className={refreshing ? 'spin' : ''} />
          </button>
        </div>
      </div>

      <div className="integrations-grid">
        {INTEGRATION_DEFS.map((def) => {
          const status = statusMap[def.id]
          const isLoading = !status
          const isConnected = status?.status === 'connected'
          const isError = status?.status === 'error'

          return (
            <div key={def.id} className={`integration-card ${isLoading ? 'loading' : status.status}`}>
              {/* Status pill — skeleton while loading */}
              {isLoading ? (
                <div className="integration-status-pill skeleton">
                  <div className="skeleton-text" style={{ width: 80 }} />
                </div>
              ) : (
                <div className={`integration-status-pill ${isConnected ? 'connected' : isError ? 'error' : 'disconnected'}`}>
                  {isConnected ? <Check size={12} /> : isError ? <AlertCircle size={12} /> : <CircleDot size={12} />}
                  <span>{isError && status.error
                    ? `Error: ${status.error.substring(0, 50)}`
                    : isConnected ? 'Connected' : isError ? 'Connection failed' : 'Link account required'
                  }</span>
                </div>
              )}

              {/* Name + type — always visible */}
              <div className="integration-card-top">
                <div className="integration-name-row">
                  <h3>{def.name}</h3>
                  <span className={`integration-tag ${def.type.toLowerCase()}`}>{def.type}</span>
                </div>
                <p className="integration-description">{def.description}</p>
              </div>

              {/* Spacer */}
              <div className="integration-card-middle" />

              {/* Footer CTA — skeleton while loading */}
              <div className="integration-card-footer">
                {isLoading ? (
                  <div className="skeleton-text" style={{ width: 90, height: 28 }} />
                ) : def.isAutoConfigured && isConnected ? (
                  <span className="integration-cta auto-connected">
                    <Check size={12} />
                    Auto Connected
                  </span>
                ) : def.isAutoConfigured && isError ? (
                  <span className="integration-cta env-issue">
                    <AlertCircle size={12} />
                    Requires VPN or internal network
                  </span>
                ) : isConnected && def.id === 'jira' ? (
                  <div className="integration-cta-group">
                    <span className="integration-cta connected">
                      <Check size={12} />
                      Connected
                    </span>
                    <button className="btn-link" onClick={() => setShowJiraForm(!showJiraForm)}>
                      {showJiraForm ? 'Cancel' : 'Update'}
                    </button>
                  </div>
                ) : isConnected && canDisconnect.has(def.id) ? (
                  <div className="integration-cta-group">
                    <span className="integration-cta connected">
                      <Check size={12} />
                      Connected
                    </span>
                    <button className="btn-link" onClick={() => handleDisconnect(def)}>Disconnect</button>
                  </div>
                ) : isConnected ? (
                  <span className="integration-cta connected">
                    <Check size={12} />
                    Connected
                  </span>
                ) : isError && canConnect.has(def.id) ? (
                  <button className="integration-cta connect-btn" onClick={() => handleConnect(def)}>
                    <Link2 size={12} />
                    Reconnect
                  </button>
                ) : isError ? (
                  <button className="integration-cta retry-btn" onClick={refreshIntegrations} disabled={refreshing}>
                    <RefreshCw size={12} className={refreshing ? 'spin' : ''} />
                    Retry
                  </button>
                ) : canConnect.has(def.id) ? (
                  <button className="integration-cta connect-btn" onClick={() => handleConnect(def)}>
                    <Link2 size={12} />
                    Connect
                  </button>
                ) : (
                  <span className="integration-cta disconnected-label">
                    <CircleDot size={12} />
                    Not configured
                  </span>
                )}
              </div>

              {/* Jira token form (inline expand) */}
              {def.id === 'jira' && showJiraForm && (
                <form className="integration-form" onSubmit={saveJiraToken}>
                  <div className="form-help">
                    <p>
                      Create an API token at{' '}
                      <a href="https://id.atlassian.com/manage-profile/security/api-tokens" target="_blank" rel="noopener noreferrer">
                        Atlassian Account Settings
                      </a>
                    </p>
                  </div>
                  <div className="form-row">
                    <input
                      type="email"
                      placeholder="Atlassian account email"
                      value={jiraEmail}
                      onChange={(e) => setJiraEmail(e.target.value)}
                      className="form-input"
                      autoComplete="email"
                    />
                  </div>
                  <div className="form-row">
                    <input
                      type="password"
                      placeholder="Paste your Jira API token"
                      value={jiraToken}
                      onChange={(e) => setJiraToken(e.target.value)}
                      className="form-input"
                      autoComplete="off"
                    />
                    <button type="submit" className="btn-primary-sm" disabled={jiraSaving || !jiraToken.trim() || !jiraEmail.trim()}>
                      {jiraSaving ? <Loader2 size={14} className="spin" /> : 'Save'}
                    </button>
                  </div>
                  {jiraError && (
                    <div className="form-error">
                      <AlertCircle size={14} />
                      {jiraError}
                    </div>
                  )}
                  {jiraSuccess && (
                    <div className="form-success">
                      <Check size={14} />
                      {jiraSuccess}
                    </div>
                  )}
                </form>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function PreferencesTab() {
  const [isDark, setIsDark] = useState(() => {
    return localStorage.getItem('theme') === 'dark'
  })

  const [notifications, setNotifications] = useState(() => {
    return Notification.permission === 'granted'
  })

  const [defaultTaskView, setDefaultTaskView] = useState(() => {
    return localStorage.getItem('pm-os-default-task-view') || 'my-items'
  })

  const toggleTheme = () => {
    const newTheme = !isDark
    setIsDark(newTheme)
    document.documentElement.dataset.theme = newTheme ? 'dark' : 'light'
    localStorage.setItem('theme', newTheme ? 'dark' : 'light')
  }

  const requestNotifications = async () => {
    if (!('Notification' in window)) {
      alert('Notifications are not supported in this browser')
      return
    }

    const permission = await Notification.requestPermission()
    setNotifications(permission === 'granted')
  }

  const updateDefaultView = (view) => {
    setDefaultTaskView(view)
    localStorage.setItem('pm-os-default-task-view', view)
  }

  // Workspace visibility
  const [workspaceStructure, setWorkspaceStructure] = useState(null)
  const [expandedVisibility, setExpandedVisibility] = useState({})
  const [hiddenItems, setHiddenItems] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('pm-os-hidden-items')) || { domains: [], bets: [] }
    } catch {
      return { domains: [], bets: [] }
    }
  })

  useEffect(() => {
    fetch('/api/structure')
      .then(r => r.json())
      .then(data => setWorkspaceStructure(data))
      .catch(() => {})
  }, [])

  const updateHiddenItems = (next) => {
    setHiddenItems(next)
    localStorage.setItem('pm-os-hidden-items', JSON.stringify(next))
    window.dispatchEvent(new CustomEvent('workspace-visibility-changed'))
  }

  const toggleDomainVisibility = (domainName) => {
    const next = { ...hiddenItems }
    if (next.domains.includes(domainName)) {
      next.domains = next.domains.filter(d => d !== domainName)
    } else {
      next.domains = [...next.domains, domainName]
    }
    updateHiddenItems(next)
  }

  const toggleBetVisibility = (domainName, betName) => {
    const key = `${domainName}/${betName}`
    const next = { ...hiddenItems }
    if (next.bets.includes(key)) {
      next.bets = next.bets.filter(b => b !== key)
    } else {
      next.bets = [...next.bets, key]
    }
    updateHiddenItems(next)
  }

  const showAll = () => updateHiddenItems({ domains: [], bets: [] })

  const hideAll = () => {
    if (!workspaceStructure?.domains) return
    updateHiddenItems({ domains: workspaceStructure.domains.map(d => d.name), bets: [] })
  }

  return (
    <div className="settings-section">
      <h2>Appearance</h2>

      <div className="preference-row">
        <div className="preference-info">
          <h3>Theme</h3>
          <p>Choose between light and dark mode</p>
        </div>
        <div className="preference-control">
          <button
            className={`theme-option ${!isDark ? 'active' : ''}`}
            onClick={() => isDark && toggleTheme()}
          >
            <Sun size={16} />
            Light
          </button>
          <button
            className={`theme-option ${isDark ? 'active' : ''}`}
            onClick={() => !isDark && toggleTheme()}
          >
            <Moon size={16} />
            Dark
          </button>
        </div>
      </div>

      <h2>Notifications</h2>

      <div className="preference-row">
        <div className="preference-info">
          <h3>Desktop Notifications</h3>
          <p>Receive alerts for new Slack messages and updates</p>
        </div>
        <div className="preference-control">
          {notifications ? (
            <span className="status-badge connected"><Bell size={12} /> Enabled</span>
          ) : (
            <button className="btn-primary-sm" onClick={requestNotifications}>
              <BellOff size={14} />
              Enable
            </button>
          )}
        </div>
      </div>

      <h2>Default Views</h2>

      <div className="preference-row">
        <div className="preference-info">
          <h3>Task Board Default</h3>
          <p>Which view to show when opening the Tasks page</p>
        </div>
        <div className="preference-control">
          <select
            value={defaultTaskView}
            onChange={(e) => updateDefaultView(e.target.value)}
            className="preference-select"
          >
            <option value="my-items">My Items</option>
            <option value="all">All Tasks</option>
            <option value="board">Board View</option>
          </select>
        </div>
      </div>

      {workspaceStructure?.domains && workspaceStructure.domains.length > 0 && (
        <>
          <h2>Workspace Visibility</h2>
          <p className="settings-section-desc">
            Configure which domains and bets appear in the sidebar.
          </p>

          <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
            <button className="btn-small" onClick={showAll}>Show All</button>
            <button className="btn-small" onClick={hideAll}>Hide All</button>
          </div>

          <div className="workspace-visibility-list">
            {workspaceStructure.domains.map(domain => {
              const isDomainHidden = hiddenItems.domains.includes(domain.name)
              const allItems = [
                ...(domain.activeBets || []),
                ...(domain.folders || []).filter(f => f.name !== '01_active_bets')
              ]

              const isExpanded = expandedVisibility[domain.name]

              return (
                <div key={domain.name} className="workspace-visibility-domain">
                  <div
                    className={`workspace-visibility-row domain-row ${isDomainHidden ? 'hidden-item' : ''}`}
                  >
                    <div className="workspace-visibility-label">
                      {allItems.length > 0 && (
                        <span
                          className="workspace-visibility-expand"
                          onClick={() => setExpandedVisibility(prev => ({ ...prev, [domain.name]: !prev[domain.name] }))}
                        >
                          {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        </span>
                      )}
                      <FolderOpen size={14} />
                      <span
                        onClick={() => setExpandedVisibility(prev => ({ ...prev, [domain.name]: !prev[domain.name] }))}
                        style={{ cursor: 'pointer' }}
                      >{domain.name}</span>
                    </div>
                    <span className="workspace-visibility-toggle" onClick={() => toggleDomainVisibility(domain.name)}>
                      {isDomainHidden ? <EyeOff size={16} /> : <Eye size={16} />}
                    </span>
                  </div>

                  {isExpanded && allItems.map(item => {
                    const betKey = `${domain.name}/${item.name}`
                    const isBetHidden = isDomainHidden || hiddenItems.bets.includes(betKey)

                    return (
                      <div
                        key={item.name}
                        className={`workspace-visibility-row bet-row ${isBetHidden ? 'hidden-item' : ''}`}
                        style={isDomainHidden ? { opacity: 0.4, pointerEvents: 'none' } : undefined}
                      >
                        <div className="workspace-visibility-label">
                          <span>{item.name}</span>
                        </div>
                        <span className="workspace-visibility-toggle" onClick={() => toggleBetVisibility(domain.name, item.name)}>
                          {isBetHidden ? <EyeOff size={14} /> : <Eye size={14} />}
                        </span>
                      </div>
                    )
                  })}
                </div>
              )
            })}
          </div>
        </>
      )}

    </div>
  )
}

const CONFIG_SECTIONS = [
  {
    title: 'GCP & Infrastructure',
    keys: [
      { key: 'gcpProject', label: 'GCP Project', description: 'Google Cloud project for Secret Manager and BigQuery' },
      { key: 'googleClientId', label: 'Google OAuth Client ID', description: 'OAuth client ID for Google Calendar integration' },
    ]
  },
  {
    title: 'Groove / Work Graph',
    keys: [
      { key: 'grooveServiceAccount', label: 'Service Account', description: 'GCP service account for Work Graph API authentication' },
      { key: 'grooveOrgId', label: 'Organization ID', description: 'Groove organization ID for creating work items' },
      { key: 'grooveParentInitiative', label: 'Parent Initiative', description: 'Default parent initiative for new DoDs (e.g. INIT-816)' },
    ]
  },
  {
    title: 'Jira',
    keys: [
      { key: 'jiraBaseUrl', label: 'Instance URL', description: 'Base URL for your Jira Cloud instance' },
    ]
  },
  {
    title: 'Data & Metrics',
    keys: [
      { key: 'dbtRepo', label: 'dbt Git Repository', description: 'Git SSH URL for the dbt metrics project' },
      { key: 'dbtRepoUrl', label: 'dbt Repository URL', description: 'Web URL for linking to dbt project (shown in UI)' },
      { key: 'netsuiteServiceAccount', label: 'Netsuite Service Account', description: 'GCP service account for Netsuite Gateway access' },
    ]
  },
]

function ConfigurationTab() {
  const [config, setConfig] = useState(null)
  const [edits, setEdits] = useState({})
  const [saving, setSaving] = useState(false)
  const [saveResult, setSaveResult] = useState(null)

  useEffect(() => {
    fetch('/api/config')
      .then(r => r.json())
      .then(data => setConfig(data))
      .catch(e => console.error('Failed to load config:', e))
  }, [])

  const hasChanges = Object.keys(edits).length > 0

  const handleChange = (key, value) => {
    const original = config[key]?.value || ''
    if (value === original) {
      const next = { ...edits }
      delete next[key]
      setEdits(next)
    } else {
      setEdits({ ...edits, [key]: value })
    }
    setSaveResult(null)
  }

  const handleSave = async () => {
    setSaving(true)
    setSaveResult(null)
    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(edits),
      })
      const data = await res.json()
      if (!res.ok) {
        setSaveResult({ error: data.error })
      } else {
        setSaveResult(data)
        setEdits({})
        // Refresh config
        const updated = await fetch('/api/config').then(r => r.json())
        setConfig(updated)
      }
    } catch (e) {
      setSaveResult({ error: e.message })
    } finally {
      setSaving(false)
    }
  }

  if (!config) {
    return (
      <div className="settings-section">
        <div className="analytics-loading">
          <Loader2 className="spin" size={24} />
          Loading configuration...
        </div>
      </div>
    )
  }

  return (
    <div className="settings-section">
      <div className="config-header">
        <div>
          <h2>Configuration</h2>
          <p className="settings-section-desc">
            Manage service endpoints, project IDs, and integration settings. Values set via environment variables take precedence and cannot be edited here.
          </p>
        </div>
      </div>

      {CONFIG_SECTIONS.map(section => (
        <div key={section.title} className="config-section-group">
          <h3 className="config-group-title">{section.title}</h3>
          {section.keys.map(({ key, label, description }) => {
            const entry = config[key]
            if (!entry) return null
            const isEnv = entry.envOverridden
            const currentValue = edits[key] !== undefined ? edits[key] : entry.value

            return (
              <div key={key} className="preference-row">
                <div className="preference-info">
                  <h3>
                    {label}
                    {isEnv && <span className="config-env-badge">ENV</span>}
                    {entry.reload === 'restart' && !isEnv && (
                      <span className="config-restart-badge" title="Changes require server restart">restart</span>
                    )}
                  </h3>
                  <p>{description}</p>
                </div>
                <div className="preference-control config-input-control">
                  <input
                    type="text"
                    className="form-input config-value-input"
                    value={currentValue}
                    onChange={(e) => handleChange(key, e.target.value)}
                    disabled={isEnv}
                    placeholder={entry.source === 'default' ? `Default: ${entry.value}` : ''}
                    title={isEnv ? `Set via ${key} environment variable` : ''}
                  />
                  {entry.source !== 'default' && !isEnv && edits[key] === undefined && (
                    <span className="config-source-label">{entry.source}</span>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      ))}

      {/* Save bar */}
      {(hasChanges || saveResult) && (
        <div className="config-save-bar">
          {saveResult?.error && (
            <div className="form-error">
              <AlertCircle size={14} />
              {saveResult.error}
            </div>
          )}
          {saveResult?.success && !saveResult.needsRestart && (
            <div className="form-success">
              <Check size={14} />
              Configuration saved
            </div>
          )}
          {saveResult?.success && saveResult.needsRestart && (
            <div className="config-restart-banner">
              <Info size={14} />
              Configuration saved. Restart the server to apply changes to: {saveResult.restartKeys.join(', ')}
            </div>
          )}
          {hasChanges && (
            <button className="btn-primary-sm config-save-btn" onClick={handleSave} disabled={saving}>
              {saving ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
              Save changes
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function AnalyticsTab({ currentUser }) {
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
      <div className="settings-section">
        <div className="analytics-loading">
          <Loader2 className="spin" size={24} />
          Loading analytics...
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="settings-section">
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
    <div className="settings-section analytics-section">
      <div className="analytics-header-row">
        <div>
          <h2>Usage Analytics</h2>
          <p className="settings-section-desc">Track page views, feature usage, and API performance</p>
        </div>
        <div className="analytics-controls">
          <select value={days} onChange={e => setDays(parseInt(e.target.value))}>
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
          </select>
          <button className="btn-icon" onClick={loadData} disabled={loading}>
            <RefreshCw size={16} className={loading ? 'spin' : ''} />
          </button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="analytics-summary-grid">
        <SummaryCard icon={Eye} label="Page Views" value={summary?.pageViews || 0} color="blue" />
        <SummaryCard icon={MousePointer} label="Interactions" value={summary?.interactions || 0} color="green" />
        <SummaryCard icon={Zap} label="API Calls" value={summary?.apiCalls || 0} color="purple" />
        <SummaryCard icon={Users} label="Unique Users" value={summary?.uniqueUsers || 0} color="amber" />
        <SummaryCard icon={Clock} label="Avg Latency" value={`${summary?.avgLatency || 0}ms`} color="cyan" />
        <SummaryCard icon={TrendingUp} label="Error Rate" value={`${summary?.errorRate || 0}%`} color={parseFloat(summary?.errorRate || 0) > 5 ? 'red' : 'green'} />
      </div>

      {/* Charts Row */}
      <div className="analytics-charts-row">
        <div className="analytics-chart-card">
          <h3>Page Views Over Time</h3>
          {pageViews.byDate.length > 0 ? (
            <ResponsiveContainer width="100%" height={200}>
              <AreaChart data={pageViews.byDate}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
                <XAxis dataKey="date" tick={{ fill: 'var(--text-secondary)', fontSize: 11 }} tickFormatter={d => d.slice(5)} />
                <YAxis tick={{ fill: 'var(--text-secondary)', fontSize: 11 }} />
                <Tooltip contentStyle={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 6 }} />
                <Area type="monotone" dataKey="count" stroke="var(--accent-blue)" fill="var(--accent-blue)" fillOpacity={0.2} strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="analytics-empty-chart">No data available</div>
          )}
        </div>

        <div className="analytics-chart-card">
          <h3>Top Pages</h3>
          {pageViews.byPage.length > 0 ? (
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={pageViews.byPage} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
                <XAxis type="number" tick={{ fill: 'var(--text-secondary)', fontSize: 11 }} />
                <YAxis dataKey="page" type="category" tick={{ fill: 'var(--text-secondary)', fontSize: 11 }} width={100} tickFormatter={p => p.length > 15 ? p.slice(0, 15) + '...' : p} />
                <Tooltip contentStyle={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 6 }} />
                <Bar dataKey="count" fill="var(--accent-green)" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="analytics-empty-chart">No data available</div>
          )}
        </div>
      </div>

      {/* Feature Usage */}
      {features.features.length > 0 && (
        <div className="analytics-subsection">
          <h3>Feature Usage</h3>
          <div className="feature-bars">
            {features.features.map((f) => (
              <div key={f.feature} className="feature-bar-row">
                <div className="feature-name">{f.feature}</div>
                <div className="feature-bar-container">
                  <div className="feature-bar-fill" style={{ width: `${(f.count / maxFeatureCount) * 100}%` }} />
                </div>
                <div className="feature-count">{f.count}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* API Performance Table */}
      {apiPerformance.endpoints.length > 0 && (
        <div className="analytics-subsection">
          <h3>API Performance</h3>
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
                    <td className={parseFloat(ep.errorRate) > 5 ? 'error-high' : ''}>{ep.errorRate}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

function SummaryCard({ icon: Icon, label, value, color }) {
  return (
    <div className={`analytics-summary-card ${color}`}>
      <div className="summary-icon">
        <Icon size={18} />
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
.settings-page {
  padding: 24px;
  max-width: 1000px;
  height: 100%;
  overflow-y: auto;
}

.settings-header {
  margin-bottom: 24px;
}

.settings-title {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 8px;
}

.settings-title h1 {
  font-size: 24px;
  font-weight: 600;
  margin: 0;
  color: var(--text-primary);
}

.settings-title svg {
  color: var(--accent-purple);
}

.settings-subtitle {
  color: var(--text-secondary);
  font-size: 14px;
  margin: 0;
}

.settings-tabs {
  display: flex;
  gap: 4px;
  border-bottom: 1px solid var(--border-color);
  margin-bottom: 24px;
}

.settings-tab {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 16px;
  background: none;
  border: none;
  color: var(--text-secondary);
  font-size: 14px;
  cursor: pointer;
  border-bottom: 2px solid transparent;
  margin-bottom: -1px;
  transition: all 0.15s ease;
}

.settings-tab:hover {
  color: var(--text-primary);
}

.settings-tab.active {
  color: var(--accent-blue);
  border-bottom-color: var(--accent-blue);
}

.settings-section {
  animation: fadeIn 0.15s ease;
}

@keyframes fadeIn {
  from { opacity: 0; }
  to { opacity: 1; }
}

.settings-section h2 {
  font-size: 16px;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0 0 8px 0;
}

.settings-section h2:not(:first-child) {
  margin-top: 32px;
}

.settings-section-desc {
  color: var(--text-secondary);
  font-size: 13px;
  margin: 0 0 16px 0;
}

/* Settings content - prevent layout shift */
.settings-content {
  min-height: 500px;
}

/* Settings integrations header with summary */
.settings-integrations-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: 16px;
}

.settings-integrations-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}

/* Integrations grid within settings - cap at 3 columns */
.settings-section .integrations-grid {
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  grid-template-rows: auto;
}

/* Integration card footer group for connected + disconnect */
.integration-cta-group {
  display: flex;
  align-items: center;
  gap: 10px;
}

/* Integration form (Jira token) */
.integration-form {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--border-color);
}

.form-help {
  margin-bottom: 12px;
}

.form-help p {
  font-size: 13px;
  color: var(--text-secondary);
  margin: 0;
}

.form-help a {
  color: var(--accent-blue);
}

.form-row {
  display: flex;
  gap: 8px;
}

.form-input {
  flex: 1;
  padding: 10px 12px;
  background: var(--bg-tertiary);
  border: 1px solid var(--border-color);
  border-radius: 6px;
  color: var(--text-primary);
  font-size: 13px;
}

.form-input:focus {
  outline: none;
  border-color: var(--accent-blue);
}

.form-input::placeholder {
  color: var(--text-muted);
}

.form-error {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
  padding: 8px 12px;
  background: rgba(207, 34, 46, 0.1);
  border-radius: 6px;
  color: var(--accent-red);
  font-size: 13px;
}

.form-success {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
  padding: 8px 12px;
  background: rgba(26, 127, 55, 0.1);
  border-radius: 6px;
  color: var(--accent-green);
  font-size: 13px;
}

.btn-primary-sm {
  padding: 6px 12px;
  background: var(--accent-blue);
  border: none;
  border-radius: 6px;
  color: white;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.btn-primary-sm:hover {
  filter: brightness(1.1);
}

.btn-link {
  background: none;
  border: none;
  color: var(--text-secondary);
  font-size: 12px;
  cursor: pointer;
  text-decoration: underline;
}

.btn-link:hover {
  color: var(--text-primary);
}

/* Preferences */
.preference-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px;
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
  border-radius: 8px;
  margin-bottom: 12px;
}

.preference-info h3 {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0 0 4px 0;
}

.preference-info p {
  font-size: 13px;
  color: var(--text-secondary);
  margin: 0;
}

.preference-control {
  display: flex;
  align-items: center;
  gap: 8px;
}

.theme-option {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  background: var(--bg-tertiary);
  border: 1px solid var(--border-color);
  border-radius: 6px;
  color: var(--text-secondary);
  font-size: 13px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.theme-option:hover {
  border-color: var(--text-muted);
}

.theme-option.active {
  background: var(--accent-blue);
  border-color: var(--accent-blue);
  color: white;
}

.preference-select {
  padding: 8px 12px;
  background: var(--bg-tertiary);
  border: 1px solid var(--border-color);
  border-radius: 6px;
  color: var(--text-primary);
  font-size: 13px;
  cursor: pointer;
}

.preference-select:focus {
  outline: none;
  border-color: var(--accent-blue);
}

/* Analytics Section */
.analytics-section {
  max-width: none;
}

.analytics-header-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: 20px;
}

.analytics-controls {
  display: flex;
  align-items: center;
  gap: 8px;
}

.analytics-controls select {
  padding: 8px 12px;
  border: 1px solid var(--border-color);
  border-radius: 6px;
  background: var(--bg-secondary);
  color: var(--text-primary);
  font-size: 13px;
}

.btn-icon {
  width: 36px;
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
  border-radius: 6px;
  color: var(--text-secondary);
  cursor: pointer;
}

.btn-icon:hover:not(:disabled) {
  background: var(--bg-tertiary);
  color: var(--text-primary);
}

.btn-icon:disabled {
  opacity: 0.6;
  cursor: not-allowed;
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

.analytics-summary-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 12px;
  margin-bottom: 20px;
}

.analytics-summary-card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px;
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
  border-radius: 8px;
}

.analytics-summary-card .summary-icon {
  width: 36px;
  height: 36px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.analytics-summary-card.blue .summary-icon { background: rgba(9, 105, 218, 0.1); color: var(--accent-blue); }
.analytics-summary-card.green .summary-icon { background: rgba(26, 127, 55, 0.1); color: var(--accent-green); }
.analytics-summary-card.purple .summary-icon { background: rgba(130, 80, 223, 0.1); color: var(--accent-purple); }
.analytics-summary-card.amber .summary-icon { background: rgba(207, 106, 0, 0.1); color: var(--accent-amber); }
.analytics-summary-card.cyan .summary-icon { background: rgba(0, 150, 199, 0.1); color: #0096c7; }
.analytics-summary-card.red .summary-icon { background: rgba(207, 34, 46, 0.1); color: var(--accent-red); }

.summary-value {
  font-size: 18px;
  font-weight: 600;
  color: var(--text-primary);
}

.summary-label {
  font-size: 11px;
  color: var(--text-secondary);
}

.analytics-charts-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(350px, 1fr));
  gap: 16px;
  margin-bottom: 20px;
}

.analytics-chart-card {
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
  border-radius: 8px;
  padding: 16px;
}

.analytics-chart-card h3 {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0 0 12px 0;
}

.analytics-empty-chart {
  height: 200px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-muted);
  font-size: 13px;
}

.analytics-subsection {
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
  border-radius: 8px;
  padding: 16px;
  margin-bottom: 16px;
}

.analytics-subsection h3 {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0 0 12px 0;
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
  width: 120px;
  font-size: 12px;
  color: var(--text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.feature-bar-container {
  flex: 1;
  height: 14px;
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
  width: 40px;
  text-align: right;
  font-size: 12px;
  font-weight: 500;
  color: var(--text-primary);
}

.api-table-container {
  overflow-x: auto;
}

.api-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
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

/* Skeleton loading */
.skeleton-text {
  height: 14px;
  border-radius: 4px;
  background: linear-gradient(90deg, var(--bg-tertiary) 25%, var(--border-color) 50%, var(--bg-tertiary) 75%);
  background-size: 200% 100%;
  animation: shimmer 1.5s ease-in-out infinite;
}

.integration-status-pill.skeleton {
  background: transparent;
}

.integration-card.loading {
  pointer-events: none;
}

@keyframes shimmer {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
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

/* Configuration tab */
.config-header {
  margin-bottom: 20px;
}

.config-section-group {
  margin-bottom: 24px;
}

.config-group-title {
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--text-muted);
  margin: 0 0 10px 0;
}

.config-input-control {
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
}

.config-value-input {
  width: 320px;
  font-family: 'SF Mono', Monaco, monospace;
  font-size: 12px;
}

.config-value-input:disabled {
  opacity: 0.7;
  cursor: not-allowed;
}

.config-env-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  margin-left: 8px;
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  background: rgba(9, 105, 218, 0.12);
  color: var(--accent-blue);
  border-radius: 4px;
  vertical-align: middle;
}

.config-restart-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  margin-left: 8px;
  font-size: 10px;
  font-weight: 500;
  background: rgba(207, 106, 0, 0.1);
  color: var(--accent-amber);
  border-radius: 4px;
  vertical-align: middle;
}

.config-source-label {
  font-size: 11px;
  color: var(--text-muted);
}

.config-save-bar {
  position: sticky;
  bottom: 0;
  padding: 16px 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  align-items: flex-start;
  background: var(--bg-primary);
  border-top: 1px solid var(--border-color);
  margin-top: 12px;
}

.config-save-btn {
  padding: 8px 16px;
}

.config-restart-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  background: rgba(207, 106, 0, 0.1);
  border: 1px solid rgba(207, 106, 0, 0.2);
  border-radius: 6px;
  color: var(--accent-amber);
  font-size: 13px;
  width: 100%;
  box-sizing: border-box;
}

/* Workspace Visibility */
.workspace-visibility-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.workspace-visibility-domain {
  margin-bottom: 4px;
}

.workspace-visibility-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border-radius: 6px;
  cursor: pointer;
  transition: background 0.1s ease;
}

.workspace-visibility-row:hover {
  background: var(--bg-secondary);
}

.workspace-visibility-row.domain-row {
  font-weight: 600;
  font-size: 14px;
}

.workspace-visibility-row.bet-row {
  padding-left: 36px;
  font-size: 13px;
}

.workspace-visibility-label {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--text-primary);
}

.workspace-visibility-row.hidden-item .workspace-visibility-label {
  color: var(--text-muted);
}

.workspace-visibility-row > svg {
  color: var(--text-secondary);
  flex-shrink: 0;
}

.workspace-visibility-expand {
  display: flex;
  align-items: center;
  cursor: pointer;
  color: var(--text-secondary);
}

.workspace-visibility-toggle {
  display: flex;
  align-items: center;
  cursor: pointer;
  color: var(--text-secondary);
  padding: 2px;
  border-radius: 4px;
}

.workspace-visibility-toggle:hover {
  color: var(--text-primary);
}

.workspace-visibility-row.hidden-item .workspace-visibility-toggle {
  color: var(--text-muted);
}
`

// Inject styles
if (typeof document !== 'undefined') {
  const styleId = 'settings-page-styles'
  if (!document.getElementById(styleId)) {
    const styleEl = document.createElement('style')
    styleEl.id = styleId
    styleEl.textContent = styles
    document.head.appendChild(styleEl)
  }
}

export default SettingsPage
