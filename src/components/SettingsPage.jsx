import { useState, useEffect } from 'react'
import { Settings, Link2, Palette, BarChart3, Check, X, Loader2, RefreshCw, Calendar, MessageSquare, ExternalLink, Sun, Moon, Bell, BellOff, Eye, MousePointer, Zap, Users, Clock, TrendingUp, AlertCircle, Key } from 'lucide-react'
import { AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'

function SettingsPage({ currentUser }) {
  const [activeTab, setActiveTab] = useState('integrations')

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
          className={`settings-tab ${activeTab === 'analytics' ? 'active' : ''}`}
          onClick={() => setActiveTab('analytics')}
        >
          <BarChart3 size={16} />
          Analytics
        </button>
      </div>

      <div className="settings-content">
        {activeTab === 'integrations' && <IntegrationsTab currentUser={currentUser} />}
        {activeTab === 'preferences' && <PreferencesTab />}
        {activeTab === 'analytics' && <AnalyticsTab currentUser={currentUser} />}
      </div>
    </div>
  )
}

function IntegrationsTab({ currentUser }) {
  const [integrations, setIntegrations] = useState({
    googleCalendar: { configured: false, connected: false, loading: true },
    slack: { configured: false, connected: false, oauthAvailable: false, loading: true },
    jira: { configured: false, loading: true, email: null }
  })

  // Jira configuration form
  const [showJiraForm, setShowJiraForm] = useState(false)
  const [jiraToken, setJiraToken] = useState('')
  const [jiraSaving, setJiraSaving] = useState(false)
  const [jiraError, setJiraError] = useState(null)
  const [jiraSuccess, setJiraSuccess] = useState(null)

  // Slack state
  const [slackConnecting, setSlackConnecting] = useState(false)

  useEffect(() => {
    if (currentUser) {
      checkIntegrations()
    }
  }, [currentUser])

  const checkIntegrations = async () => {
    try {
      const [healthRes, googleAuthRes, slackAuthRes, jiraAuthRes] = await Promise.all([
        fetch(`/api/health/integrations?user=${encodeURIComponent(currentUser)}`),
        fetch(`/api/auth/google/status?user=${encodeURIComponent(currentUser)}`),
        fetch(`/api/auth/slack/status?user=${encodeURIComponent(currentUser)}`),
        fetch(`/api/jira/status?user=${encodeURIComponent(currentUser)}`)
      ])

      const healthData = await healthRes.json()
      const googleAuthData = await googleAuthRes.json()
      const slackAuthData = await slackAuthRes.json()
      const jiraAuthData = await jiraAuthRes.json()

      setIntegrations({
        googleCalendar: {
          configured: healthData.integrations?.googleCalendar?.configured ?? false,
          connected: googleAuthData.authenticated ?? false,
          loading: false
        },
        slack: {
          configured: slackAuthData.oauthAvailable ?? false,
          connected: slackAuthData.authenticated ?? false,
          oauthAvailable: slackAuthData.oauthAvailable ?? false,
          teamName: slackAuthData.teamName ?? null,
          loading: false
        },
        jira: {
          configured: jiraAuthData.authenticated ?? false,
          email: jiraAuthData.email ?? null,
          loading: false
        }
      })
    } catch (e) {
      console.error('Failed to check integrations:', e)
      setIntegrations(prev => ({
        googleCalendar: { ...prev.googleCalendar, loading: false },
        slack: { ...prev.slack, loading: false },
        jira: { ...prev.jira, loading: false }
      }))
    }
  }

  const connectGoogle = () => {
    window.location.href = `/api/auth/google?user=${encodeURIComponent(currentUser)}&redirect=${encodeURIComponent('/settings')}`
  }

  const disconnectGoogle = async () => {
    try {
      await fetch(`/api/auth/google/logout?user=${encodeURIComponent(currentUser)}`, { method: 'POST' })
      setIntegrations(prev => ({
        ...prev,
        googleCalendar: { ...prev.googleCalendar, connected: false }
      }))
    } catch (e) {
      console.error('Failed to disconnect Google:', e)
    }
  }

  const connectSlack = () => {
    setSlackConnecting(true)
    window.location.href = `/api/auth/slack?user=${encodeURIComponent(currentUser)}&redirect=${encodeURIComponent('/settings')}`
  }

  const disconnectSlack = async () => {
    try {
      await fetch(`/api/auth/slack/logout?user=${encodeURIComponent(currentUser)}`, { method: 'POST' })
      setIntegrations(prev => ({
        ...prev,
        slack: { ...prev.slack, connected: false, teamName: null }
      }))
    } catch (e) {
      console.error('Failed to disconnect Slack:', e)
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
        body: JSON.stringify({ user: currentUser, token: jiraToken.trim() })
      })

      const data = await res.json()

      if (!res.ok) {
        throw new Error(data.error || 'Failed to save token')
      }

      setJiraSuccess(`Connected as ${data.displayName || data.emailAddress}`)
      setJiraToken('')
      setShowJiraForm(false)
      setIntegrations(prev => ({
        ...prev,
        jira: { configured: true, email: data.emailAddress, loading: false }
      }))
    } catch (e) {
      setJiraError(e.message)
    } finally {
      setJiraSaving(false)
    }
  }

  return (
    <div className="settings-section">
      <h2>Connected Services</h2>
      <p className="settings-section-desc">
        Connect external services to enable calendar sync, Slack messaging, and Jira integration.
      </p>

      <div className="integration-cards">
        {/* Google Calendar */}
        <div className="integration-card">
          <div className="integration-icon google">
            <Calendar size={24} />
          </div>
          <div className="integration-info">
            <h3>Google Calendar</h3>
            <p>Sync your calendar to view meetings and schedule bookings</p>
          </div>
          <div className="integration-status">
            {integrations.googleCalendar.loading ? (
              <Loader2 size={16} className="spin" />
            ) : integrations.googleCalendar.connected ? (
              <>
                <span className="status-badge connected"><Check size={12} /> Connected</span>
                <button className="btn-link" onClick={disconnectGoogle}>Disconnect</button>
              </>
            ) : (
              <button className="btn-primary-sm" onClick={connectGoogle}>
                <Link2 size={14} />
                Connect
              </button>
            )}
          </div>
        </div>

        {/* Slack */}
        <div className={`integration-card ${integrations.slack.connected ? 'expanded' : ''}`}>
          <div className="integration-card-header">
            <div className="integration-icon slack">
              <MessageSquare size={24} />
            </div>
            <div className="integration-info">
              <h3>Slack</h3>
              <p>View mentions, DMs, and receive notifications</p>
              {integrations.slack.connected && integrations.slack.teamName && (
                <span className="integration-detail">Workspace: {integrations.slack.teamName}</span>
              )}
            </div>
            <div className="integration-status">
              {integrations.slack.loading || slackConnecting ? (
                <Loader2 size={16} className="spin" />
              ) : integrations.slack.connected ? (
                <>
                  <span className="status-badge connected"><Check size={12} /> Connected</span>
                  <button className="btn-link" onClick={disconnectSlack}>Disconnect</button>
                </>
              ) : (
                <button className="btn-primary-sm" onClick={connectSlack}>
                  <Link2 size={14} />
                  Connect with Slack
                </button>
              )}
            </div>
          </div>
          {integrations.slack.connected && (
            <div className="integration-notice warning">
              <AlertCircle size={14} />
              <div>
                <strong>Send functionality pending approval</strong>
                <p>Sending messages, replies, and updates is disabled until the Slack app is approved by workspace admins. You can still view your inbox and mentions.</p>
              </div>
            </div>
          )}
        </div>

        {/* Jira */}
        <div className={`integration-card ${showJiraForm ? 'expanded' : ''}`}>
          <div className="integration-card-header">
            <div className="integration-icon jira">
              <ExternalLink size={24} />
            </div>
            <div className="integration-info">
              <h3>Jira</h3>
              <p>Link bets to Jira epics and sync task progress</p>
              {integrations.jira.configured && integrations.jira.email && (
                <span className="integration-detail">{integrations.jira.email}</span>
              )}
            </div>
            <div className="integration-status">
              {integrations.jira.loading ? (
                <Loader2 size={16} className="spin" />
              ) : integrations.jira.configured ? (
                <>
                  <span className="status-badge connected"><Check size={12} /> Connected</span>
                  <button className="btn-link" onClick={() => setShowJiraForm(!showJiraForm)}>
                    {showJiraForm ? 'Cancel' : 'Update'}
                  </button>
                </>
              ) : (
                <button className="btn-primary-sm" onClick={() => setShowJiraForm(!showJiraForm)}>
                  <Key size={14} />
                  Add API Key
                </button>
              )}
            </div>
          </div>

          {showJiraForm && (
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
                  type="password"
                  placeholder="Paste your Jira API token"
                  value={jiraToken}
                  onChange={(e) => setJiraToken(e.target.value)}
                  className="form-input"
                  autoComplete="off"
                />
                <button type="submit" className="btn-primary-sm" disabled={jiraSaving || !jiraToken.trim()}>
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
  margin: 0 auto;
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

/* Integration Cards */
.integration-cards {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.integration-card {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 16px;
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
  border-radius: 8px;
}

.integration-icon {
  width: 48px;
  height: 48px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.integration-icon.google {
  background: rgba(66, 133, 244, 0.1);
  color: #4285f4;
}

.integration-icon.slack {
  background: rgba(74, 21, 75, 0.1);
  color: #4a154b;
}

.integration-icon.jira {
  background: rgba(0, 82, 204, 0.1);
  color: #0052cc;
}

.integration-info {
  flex: 1;
  min-width: 0;
}

.integration-info h3 {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0 0 4px 0;
}

.integration-info p {
  font-size: 13px;
  color: var(--text-secondary);
  margin: 0;
}

.integration-status {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-shrink: 0;
}

.status-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border-radius: 12px;
  font-size: 12px;
  font-weight: 500;
}

.status-badge.connected {
  background: rgba(26, 127, 55, 0.1);
  color: var(--accent-green);
}

.status-badge.disconnected {
  background: rgba(207, 34, 46, 0.1);
  color: var(--accent-red);
}

.status-badge.not-configured {
  background: var(--bg-tertiary);
  color: var(--text-muted);
}

.status-mode {
  font-size: 12px;
  color: var(--text-muted);
}

/* Settings content - prevent layout shift */
.settings-content {
  min-height: 500px;
}

/* Integration card expanded state */
.integration-card.expanded {
  flex-direction: column;
  align-items: stretch;
}

.integration-card-header {
  display: flex;
  align-items: center;
  gap: 16px;
}

.integration-detail {
  display: block;
  font-size: 11px;
  color: var(--text-muted);
  margin-top: 4px;
}

/* Integration form */
.integration-form {
  margin-top: 16px;
  padding-top: 16px;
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

/* Integration notices */
.integration-notice {
  display: flex;
  gap: 10px;
  margin-top: 16px;
  padding: 12px;
  border-radius: 6px;
  font-size: 13px;
}

.integration-notice.warning {
  background: rgba(207, 106, 0, 0.1);
  border: 1px solid rgba(207, 106, 0, 0.2);
  color: var(--accent-amber);
}

.integration-notice svg {
  flex-shrink: 0;
  margin-top: 2px;
}

.integration-notice strong {
  display: block;
  margin-bottom: 4px;
  color: var(--text-primary);
}

.integration-notice p {
  margin: 0;
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1.4;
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

.integration-help {
  margin-top: 24px;
  padding: 12px 16px;
  background: var(--bg-tertiary);
  border-radius: 8px;
  font-size: 13px;
  color: var(--text-secondary);
}

.integration-help a {
  color: var(--accent-blue);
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
