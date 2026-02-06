import { useState, useEffect } from 'react'
import { 
  Check, 
  AlertCircle, 
  Loader2, 
  RefreshCw, 
  Link2,
  Unlink,
  Copy,
  CircleDot
} from 'lucide-react'

const STATUS_CONFIG = {
  connected: { label: 'Connected', icon: Check, className: 'connected' },
  disconnected: { label: 'Link account required', icon: CircleDot, className: 'disconnected' },
  error: { label: 'Connection failed', icon: AlertCircle, className: 'error' }
}

// Helper to start an OAuth flow (handles Electron vs browser)
function startOAuthFlow(path, user) {
  const authUrl = `${path}?user=${encodeURIComponent(user)}`
  if (window.electronAPI?.isElectron) {
    window.electronAPI.openExternal(`http://localhost:3001${authUrl}`)
  } else {
    window.location.href = authUrl
  }
}

// Connect actions mapped by integration id
const CONNECT_ACTIONS = {
  'google-calendar': (user) => startOAuthFlow('/api/auth/google', user),
  'slack': (user) => startOAuthFlow('/api/auth/slack', user),
  'jira': () => { window.location.href = '/report' }
}

const DISCONNECT_ACTIONS = {
  'google-calendar': async (user) => {
    await fetch(`/api/auth/google/logout?user=${encodeURIComponent(user)}`, { method: 'POST' })
  },
  'slack': async (user) => {
    await fetch(`/api/auth/slack/logout?user=${encodeURIComponent(user)}`, { method: 'POST' })
  },
  'jira': async (user) => {
    await fetch(`/api/jira/logout?user=${encodeURIComponent(user)}`, { method: 'POST' })
  }
}

function IntegrationsPage({ currentUser }) {
  const [integrations, setIntegrations] = useState([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)

  const loadIntegrations = async () => {
    if (!currentUser) return
    try {
      const res = await fetch(`/api/integrations/status?user=${encodeURIComponent(currentUser)}`)
      const data = await res.json()
      setIntegrations(data.integrations || [])
    } catch (e) {
      console.error('Failed to load integrations:', e)
    } finally {
      setLoading(false)
    }
  }

  const refreshIntegrations = async () => {
    setRefreshing(true)
    await loadIntegrations()
    setRefreshing(false)
  }

  useEffect(() => { loadIntegrations() }, [currentUser])

  const handleConnect = async (integration) => {
    const action = CONNECT_ACTIONS[integration.id]
    if (action) {
      await action(currentUser)
      await refreshIntegrations()
    }
  }

  const handleDisconnect = async (integration) => {
    const action = DISCONNECT_ACTIONS[integration.id]
    if (action) {
      await action(currentUser)
      await refreshIntegrations()
    }
  }

  const copyEndpoint = (endpoint) => {
    navigator.clipboard.writeText(endpoint)
  }

  const connectedCount = integrations.filter(i => i.status === 'connected').length
  const totalCount = integrations.length

  if (loading) {
    return (
      <>
        <header className="content-header">
          <h2>Integrations</h2>
        </header>
        <div className="content-body">
          <div className="integrations-loading">
            <Loader2 className="spinner" size={24} />
            <span>Checking integrations...</span>
          </div>
        </div>
      </>
    )
  }

  return (
    <>
      <header className="content-header">
        <h2>Integrations</h2>
        <div className="toolbar-actions">
          <div className="integrations-summary">
            <span className="summary-count">{connectedCount}/{totalCount}</span>
            <span className="summary-label">connected</span>
          </div>
          <button className="btn" onClick={refreshIntegrations} disabled={refreshing}>
            <RefreshCw size={14} className={refreshing ? 'spinner' : ''} />
            Refresh
          </button>
        </div>
      </header>
      <div className="content-body">
      <div className="integrations-grid">
        {integrations.map((integration) => {
          const statusConf = STATUS_CONFIG[integration.status] || STATUS_CONFIG.disconnected
          const StatusIcon = statusConf.icon
          const canConnect = !!CONNECT_ACTIONS[integration.id]
          const canDisconnect = !!DISCONNECT_ACTIONS[integration.id]

          return (
            <div key={integration.id} className={`integration-card ${integration.status}`}>
              {/* Status badge */}
              <div className={`integration-status-pill ${statusConf.className}`}>
                <StatusIcon size={12} />
                <span>{integration.status === 'error' && integration.error
                  ? `Error: ${integration.error.substring(0, 50)}`
                  : statusConf.label
                }</span>
              </div>

              {/* Name + type */}
              <div className="integration-card-top">
                <div className="integration-name-row">
                  <h3>{integration.name}</h3>
                  <span className={`integration-tag ${integration.type.toLowerCase()}`}>{integration.type}</span>
                </div>
                <p className="integration-description">{integration.description}</p>
              </div>

              {/* Endpoint */}
              <div className="integration-card-middle">
                {integration.endpoint && (
                  <div className="integration-endpoint">
                    <div className="endpoint-value">
                      <code>{integration.endpoint}</code>
                      <button
                        className="endpoint-copy"
                        onClick={() => copyEndpoint(integration.endpoint)}
                        title="Copy endpoint"
                      >
                        <Copy size={11} />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Footer CTA */}
              <div className="integration-card-footer">
                {integration.isAutoConfigured && integration.status === 'connected' ? (
                  <span className="integration-cta auto-connected">
                    <Check size={12} />
                    Auto Connected
                  </span>
                ) : integration.isAutoConfigured && integration.status === 'error' ? (
                  <span className="integration-cta env-issue">
                    <AlertCircle size={12} />
                    Requires VPN or internal network
                  </span>
                ) : integration.status === 'error' && canConnect ? (
                  <button
                    className="integration-cta connect-btn"
                    onClick={() => handleConnect(integration)}
                  >
                    <Link2 size={12} />
                    Reconnect
                  </button>
                ) : integration.status === 'error' ? (
                  <button
                    className="integration-cta retry-btn"
                    onClick={refreshIntegrations}
                    disabled={refreshing}
                  >
                    <RefreshCw size={12} className={refreshing ? 'spinner' : ''} />
                    Retry
                  </button>
                ) : integration.status === 'connected' ? (
                  <span className="integration-cta connected">
                    <Check size={12} />
                    Connected
                  </span>
                ) : canConnect ? (
                  <button
                    className="integration-cta connect-btn"
                    onClick={() => handleConnect(integration)}
                  >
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
            </div>
          )
        })}
      </div>
      </div>
    </>
  )
}

export default IntegrationsPage
