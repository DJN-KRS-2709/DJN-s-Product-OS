import { useState, useEffect } from 'react'
import { FileText, Send, Eye, Check, X, AlertCircle, Loader2, Key, LogOut } from 'lucide-react'

function ReportPage({ currentUser }) {
  const [reports, setReports] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [selectedTickets, setSelectedTickets] = useState(new Set())
  const [sending, setSending] = useState(false)
  const [results, setResults] = useState(null)
  const [previewTicket, setPreviewTicket] = useState(null)

  // Jira authentication state
  const [jiraAuthenticated, setJiraAuthenticated] = useState(false)
  const [checkingJira, setCheckingJira] = useState(true)
  const [tokenInput, setTokenInput] = useState('')
  const [savingToken, setSavingToken] = useState(false)

  // Check Jira auth status on mount
  useEffect(() => {
    if (currentUser) {
      checkJiraStatus()
    }
  }, [currentUser])

  const checkJiraStatus = async () => {
    setCheckingJira(true)
    try {
      const res = await fetch(`/api/jira/status?user=${encodeURIComponent(currentUser)}`)
      const data = await res.json()
      setJiraAuthenticated(data.authenticated)
    } catch (e) {
      console.error('Error checking Jira status:', e)
    } finally {
      setCheckingJira(false)
    }
  }

  const saveToken = async () => {
    if (!tokenInput.trim()) return
    setSavingToken(true)
    try {
      const res = await fetch('/api/jira/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user: currentUser, token: tokenInput.trim() })
      })
      if (res.ok) {
        setJiraAuthenticated(true)
        setTokenInput('')
      }
    } catch (e) {
      console.error('Error saving token:', e)
    } finally {
      setSavingToken(false)
    }
  }

  const logout = async () => {
    try {
      await fetch(`/api/jira/logout?user=${encodeURIComponent(currentUser)}`, { method: 'POST' })
      setJiraAuthenticated(false)
    } catch (e) {
      console.error('Error logging out:', e)
    }
  }

  useEffect(() => {
    fetchReports()
  }, [])

  const fetchReports = async () => {
    try {
      const response = await fetch('/api/report/preview')
      if (!response.ok) throw new Error('Failed to fetch reports')
      const data = await response.json()
      setReports(data.reports)
      // Select all tickets by default
      setSelectedTickets(new Set(data.reports.map(r => r.jiraTicket)))
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  const toggleTicket = (ticket) => {
    setSelectedTickets(prev => {
      const next = new Set(prev)
      if (next.has(ticket)) {
        next.delete(ticket)
      } else {
        next.add(ticket)
      }
      return next
    })
  }

  const toggleAll = () => {
    if (selectedTickets.size === reports.length) {
      setSelectedTickets(new Set())
    } else {
      setSelectedTickets(new Set(reports.map(r => r.jiraTicket)))
    }
  }

  const sendUpdates = async (dryRun = false) => {
    setSending(true)
    setResults(null)

    const tickets = reports
      .filter(r => selectedTickets.has(r.jiraTicket))
      .map(r => ({ jiraTicket: r.jiraTicket, updateText: r.updateText }))

    try {
      const response = await fetch('/api/report/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tickets, dryRun, user: currentUser })
      })
      const data = await response.json()
      if (data.error) {
        setError(data.error)
      } else {
        setResults(data.results)
      }
    } catch (e) {
      setError(e.message)
    } finally {
      setSending(false)
    }
  }

  if (loading || checkingJira) {
    return (
      <div className="report-page">
        <div className="report-loading">
          <Loader2 className="spinner" size={24} />
          Loading...
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="report-page">
        <div className="report-error">
          <AlertCircle size={20} />
          {error}
          <button onClick={() => setError(null)} className="report-btn" style={{ marginLeft: 12 }}>
            Dismiss
          </button>
        </div>
      </div>
    )
  }

  // Show Jira authentication UI if not authenticated
  if (!jiraAuthenticated) {
    return (
      <div className="report-page">
        <div className="report-header">
          <div className="report-title">
            <FileText size={24} />
            <h1>Jira Updates</h1>
          </div>
          <p className="report-subtitle">
            Send status updates to Jira tickets for all active bets
          </p>
        </div>

        <div className="jira-auth-card">
          <Key size={32} className="jira-auth-icon" />
          <h3>Connect to Jira</h3>
          <p>Enter your Jira API token to send updates. You can generate one at:</p>
          <a
            href="https://id.atlassian.com/manage-profile/security/api-tokens"
            target="_blank"
            rel="noopener noreferrer"
            className="jira-auth-link"
          >
            id.atlassian.com/manage-profile/security/api-tokens
          </a>
          <div className="jira-token-input-group">
            <input
              type="password"
              placeholder="Paste your API token here"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && saveToken()}
              className="jira-token-input"
            />
            <button
              onClick={saveToken}
              disabled={!tokenInput.trim() || savingToken}
              className="report-btn send"
            >
              {savingToken ? <Loader2 className="spinner" size={16} /> : <Key size={16} />}
              Save Token
            </button>
          </div>
          <p className="jira-auth-note">
            Your token will be stored securely in Secret Manager and used with your email: <strong>{currentUser}@spotify.com</strong>
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="report-page">
      <div className="report-header">
        <div className="report-title">
          <FileText size={24} />
          <h1>Jira Updates</h1>
        </div>
        <div className="report-header-right">
          <span className="jira-connected">
            <Check size={14} />
            Connected as {currentUser}@spotify.com
          </span>
          <button onClick={logout} className="jira-logout-btn" title="Disconnect from Jira">
            <LogOut size={14} />
          </button>
        </div>
      </div>
      <p className="report-subtitle">
        Send status updates to Jira tickets for all active bets
      </p>

      {reports.length === 0 ? (
        <div className="report-empty">
          <AlertCircle size={40} />
          <h3>No bets with Jira tickets</h3>
          <p>Add a Jira ticket to your bet's status.md file using the format:<br />
          <code>**Jira Ticket:** FTI-123</code></p>
        </div>
      ) : (
        <>
          <div className="report-controls">
            <button className="report-select-all" onClick={toggleAll}>
              {selectedTickets.size === reports.length ? 'Deselect All' : 'Select All'}
            </button>
            <span className="report-count">
              {selectedTickets.size} of {reports.length} selected
            </span>
            <div className="report-actions">
              <button
                className="report-btn preview"
                onClick={() => sendUpdates(true)}
                disabled={sending || selectedTickets.size === 0}
              >
                <Eye size={16} />
                Dry Run
              </button>
              <button
                className="report-btn send"
                onClick={() => sendUpdates(false)}
                disabled={sending || selectedTickets.size === 0}
              >
                {sending ? <Loader2 className="spinner" size={16} /> : <Send size={16} />}
                Send Updates
              </button>
            </div>
          </div>

          {results && (
            <div className="report-results">
              <h3>Results</h3>
              {results.map((result, i) => (
                <div key={i} className={`report-result ${result.success ? 'success' : 'error'}`}>
                  {result.success ? <Check size={16} /> : <X size={16} />}
                  <a
                    href={`https://spotify.atlassian.net/browse/${result.jiraTicket}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="result-ticket-link"
                  >
                    {result.jiraTicket}
                  </a>
                  <span className="result-message">{result.message}</span>
                </div>
              ))}
            </div>
          )}

          <div className="report-list">
            {reports.map(report => (
              <div key={report.jiraTicket} className="report-item">
                <div className="report-item-header">
                  <label className="report-checkbox">
                    <input
                      type="checkbox"
                      checked={selectedTickets.has(report.jiraTicket)}
                      onChange={() => toggleTicket(report.jiraTicket)}
                    />
                    <span className="checkmark"></span>
                  </label>
                  <div className="report-item-info">
                    <span className="report-bet-name">{report.bet}</span>
                    <span className="report-domain">{report.domain}</span>
                  </div>
                  <a
                    href={`https://spotify.atlassian.net/browse/${report.jiraTicket}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="report-ticket-link"
                  >
                    {report.jiraTicket}
                  </a>
                  <button
                    className="report-preview-btn"
                    onClick={() => setPreviewTicket(previewTicket === report.jiraTicket ? null : report.jiraTicket)}
                  >
                    <Eye size={14} />
                    {previewTicket === report.jiraTicket ? 'Hide' : 'Preview'}
                  </button>
                </div>
                {previewTicket === report.jiraTicket && (
                  <div className="report-preview">
                    <pre>{report.updateText}</pre>
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

export default ReportPage
