import { useState, useEffect, useCallback } from 'react'
import { FileText, Send, Eye, Check, X, AlertCircle, Loader2, Key, LogOut, Link2, Search, Plus } from 'lucide-react'

function ReportPage({ currentUser }) {
  const [reports, setReports] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [selectedTickets, setSelectedTickets] = useState(new Set())
  const [sending, setSending] = useState(false)
  const [results, setResults] = useState(null)
  const [previewTicket, setPreviewTicket] = useState(null)
  const [linkingBet, setLinkingBet] = useState(null)

  // Groove linking modal state
  const [grooveModal, setGrooveModal] = useState(null) // { report, searchQuery, results, searching, selected }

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
      // Select all tickets that have Jira links by default
      setSelectedTickets(new Set(data.reports.filter(r => r.jiraTicket).map(r => r.id)))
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
    const linkedReports = reports.filter(r => r.jiraTicket)
    if (selectedTickets.size === linkedReports.length) {
      setSelectedTickets(new Set())
    } else {
      setSelectedTickets(new Set(linkedReports.map(r => r.id)))
    }
  }

  const sendUpdates = async (dryRun = false) => {
    setSending(true)
    setResults(null)

    const tickets = reports
      .filter(r => r.jiraTicket && selectedTickets.has(r.id))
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

  // Open the Groove linking modal
  const openGrooveModal = async (report) => {
    setGrooveModal({
      report,
      searchQuery: report.bet,
      results: [],
      searching: true,
      selected: null
    })
    // Initial search with bet name
    searchGrooveInitiatives(report.bet)
  }

  // Search for existing initiatives
  const searchGrooveInitiatives = useCallback(async (query) => {
    if (!query || query.length < 2) {
      setGrooveModal(prev => prev ? { ...prev, results: [], searching: false } : null)
      return
    }

    setGrooveModal(prev => prev ? { ...prev, searching: true } : null)

    try {
      const response = await fetch(`/api/groove/search?query=${encodeURIComponent(query)}`)
      const data = await response.json()
      setGrooveModal(prev => prev ? {
        ...prev,
        results: data.initiatives || [],
        searching: false
      } : null)
    } catch (e) {
      console.error('Search error:', e)
      setGrooveModal(prev => prev ? { ...prev, results: [], searching: false } : null)
    }
  }, [])

  // Debounce search
  useEffect(() => {
    if (!grooveModal?.searchQuery) return
    const timer = setTimeout(() => {
      searchGrooveInitiatives(grooveModal.searchQuery)
    }, 300)
    return () => clearTimeout(timer)
  }, [grooveModal?.searchQuery, searchGrooveInitiatives])

  // Complete the Groove linking
  const completeGrooveLink = async (existingInitiativeId = null) => {
    if (!grooveModal) return

    const { report } = grooveModal
    setLinkingBet(report.bet)
    setGrooveModal(null)

    try {
      const response = await fetch('/api/groove/link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          betName: report.bet,
          jiraTicket: report.jiraTicket,
          domain: report.domain,
          statusPath: report.statusPath,
          user: currentUser,
          existingInitiativeId
        })
      })
      const data = await response.json()
      if (data.error) {
        if (data.error.includes('401') || data.error.includes('authenticate')) {
          setError('Groove API authentication failed. Please check service account permissions.')
        } else {
          setError(data.error)
        }
      } else if (data.success) {
        fetchReports()
      }
    } catch (e) {
      setError(e.message)
    } finally {
      setLinkingBet(null)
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
          <h3>No active bets found</h3>
          <p>Create bets in your domains' <code>01_active_bets</code> directories to see them here.</p>
        </div>
      ) : (
        <>
          <div className="report-controls">
            <button className="report-select-all" onClick={toggleAll}>
              {selectedTickets.size === reports.filter(r => r.jiraTicket).length ? 'Deselect All' : 'Select All'}
            </button>
            <span className="report-count">
              {selectedTickets.size} of {reports.filter(r => r.jiraTicket).length} linked bets selected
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
              <div key={report.id} className={`report-item ${!report.grooveEpic && !report.jiraTicket ? 'unlinked' : ''}`}>
                <div className="report-item-header">
                  <label className={`report-checkbox ${!report.jiraTicket ? 'disabled' : ''}`}>
                    <input
                      type="checkbox"
                      checked={selectedTickets.has(report.id)}
                      onChange={() => toggleTicket(report.id)}
                      disabled={!report.jiraTicket}
                    />
                    <span className="checkmark"></span>
                  </label>
                  <div className="report-item-info">
                    <span className="report-bet-name">{report.bet}</span>
                    <span className="report-domain">{report.domain}</span>
                  </div>
                  <div className="report-links">
                    {report.jiraTicket ? (
                      <a
                        href={`https://spotify.atlassian.net/browse/${report.jiraTicket}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="report-ticket-link"
                      >
                        {report.jiraTicket}
                      </a>
                    ) : (
                      <span className="report-no-jira">No FTI link</span>
                    )}
                    {report.grooveEpic && (
                      <a
                        href={`https://groove.spotify.net/epic/${report.grooveEpic}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="report-groove-epic-link"
                        title="Groove Epic"
                      >
                        {report.grooveEpic}
                      </a>
                    )}
                    {report.grooveDoD && (
                      <a
                        href={`https://groove.spotify.net/definition-of-done/${report.grooveDoD}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="report-groove-link dod"
                        title="Groove DoD"
                      >
                        {report.grooveDoD}
                      </a>
                    )}
                    {report.grooveInitiative && (
                      <a
                        href={`https://groove.spotify.net/initiative/${report.grooveInitiative}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="report-groove-link"
                        title="Groove Initiative"
                      >
                        {report.grooveInitiative}
                      </a>
                    )}
                    {!report.grooveEpic && (
                      <button
                        onClick={() => openGrooveModal(report)}
                        className="report-link-groove-btn"
                        disabled={linkingBet === report.bet}
                        title="Link to Groove Initiative"
                      >
                        {linkingBet === report.bet ? (
                          <Loader2 size={12} className="spinner" />
                        ) : (
                          <Link2 size={12} />
                        )}
                        Link to Groove
                      </button>
                    )}
                  </div>
                  <button
                    className="report-preview-btn"
                    onClick={() => setPreviewTicket(previewTicket === report.id ? null : report.id)}
                  >
                    <Eye size={14} />
                    {previewTicket === report.id ? 'Hide' : 'Preview'}
                  </button>
                </div>
                {previewTicket === report.id && (
                  <div className="report-preview">
                    <pre>{report.updateText}</pre>
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      {/* Groove Linking Modal */}
      {grooveModal && (
        <div className="groove-modal-overlay" onClick={() => setGrooveModal(null)}>
          <div className="groove-modal" onClick={e => e.stopPropagation()}>
            <div className="groove-modal-header">
              <h3>Link to Groove</h3>
              <button className="groove-modal-close" onClick={() => setGrooveModal(null)}>
                <X size={18} />
              </button>
            </div>

            <div className="groove-modal-body">
              <p className="groove-modal-bet-name">
                Linking: <strong>{grooveModal.report.bet}</strong>
              </p>

              <div className="groove-search-input">
                <Search size={16} />
                <input
                  type="text"
                  placeholder="Search existing initiatives..."
                  value={grooveModal.searchQuery}
                  onChange={(e) => setGrooveModal(prev => ({ ...prev, searchQuery: e.target.value }))}
                  autoFocus
                />
                {grooveModal.searching && <Loader2 size={16} className="spinner" />}
              </div>

              <div className="groove-search-results">
                {grooveModal.results.length > 0 ? (
                  <>
                    <p className="groove-results-label">Existing initiatives:</p>
                    {grooveModal.results.map(init => (
                      <button
                        key={init.id}
                        className="groove-result-item"
                        onClick={() => completeGrooveLink(init.id)}
                      >
                        <div className="groove-result-info">
                          <span className="groove-result-id">{init.id}</span>
                          <span className="groove-result-title">{init.title}</span>
                        </div>
                        <span className={`groove-result-status ${init.status?.toLowerCase()}`}>
                          {init.status}
                        </span>
                      </button>
                    ))}
                  </>
                ) : !grooveModal.searching && grooveModal.searchQuery.length >= 2 ? (
                  <p className="groove-no-results">No matching initiatives found</p>
                ) : null}
              </div>
            </div>

            <div className="groove-modal-footer">
              <button
                className="groove-create-new-btn"
                onClick={() => completeGrooveLink(null)}
              >
                <Plus size={16} />
                Create New Initiative
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default ReportPage
