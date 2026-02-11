import { useState, useEffect, useCallback } from 'react'
import { FileText, Send, Eye, Check, X, AlertCircle, Loader2, Key, LogOut, Link2, Search, Plus, Sparkles, Edit3, RotateCcw, RefreshCw, Undo2 } from 'lucide-react'

// Demo reports for onboarding tour
const DEMO_REPORTS = [
  {
    id: 'demo-1',
    bet: 'Self-Serve Cost Allocation',
    domain: 'financial-platform',
    jiraTicket: 'FTI-142',
    grooveEpic: 'EPIC-2847',
    grooveDoD: 'DOD-891',
    grooveInitiative: 'INIT-816',
    statusPath: 'domains/financial-platform/01_active_bets/self-serve-cost-allocation/status.md',
    updateText: `## Status Update - Self-Serve Cost Allocation

**Phase:** Discovery → Design
**Progress:** On track

### What we learned
- Interviewed 5 Finance partners; main pain point is manual cost center mapping
- Current process takes ~2 hours per request

### Next steps
- Draft PRD for self-serve UI
- Review with Engineering lead Thursday

### Blockers
None`
  },
  {
    id: 'demo-2',
    bet: 'Real-Time Revenue Dashboard',
    domain: 'monetization',
    jiraTicket: 'FTI-156',
    grooveEpic: 'EPIC-2901',
    grooveDoD: 'DOD-903',
    grooveInitiative: 'INIT-816',
    statusPath: 'domains/monetization/01_active_bets/realtime-revenue/status.md',
    updateText: `## Status Update - Real-Time Revenue Dashboard

**Phase:** Implementation
**Progress:** On track

### Completed
- BigQuery streaming pipeline deployed
- Dashboard prototype reviewed with stakeholders

### Next steps
- Add filtering by market and product
- User testing with FP&A team

### Blockers
None`
  },
  {
    id: 'demo-3',
    bet: 'Automated Reconciliation',
    domain: 'financial-platform',
    jiraTicket: null,
    grooveEpic: null,
    grooveDoD: null,
    grooveInitiative: null,
    statusPath: 'domains/financial-platform/01_active_bets/auto-reconciliation/status.md',
    updateText: `## Status Update - Automated Reconciliation

**Phase:** Exploration
**Progress:** Early stage

### What we're exploring
- Evaluating ML-based matching approaches
- Benchmarking against current manual process

### Next steps
- Link this bet to Groove
- Schedule discovery with Accounting team`
  }
]

function ReportPage({ currentUser, demoMode, embedded = false }) {
  const [reports, setReports] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [selectedTickets, setSelectedTickets] = useState(new Set())
  const [sending, setSending] = useState(false)
  const [results, setResults] = useState(null)
  const [previewTicket, setPreviewTicket] = useState(null)
  const [linkingBet, setLinkingBet] = useState(null)

  // Editing state - tracks user modifications to update text
  const [editedUpdates, setEditedUpdates] = useState({}) // { reportId: editedText }
  const [refiningReport, setRefiningReport] = useState(null) // reportId being refined
  const [undoStacks, setUndoStacks] = useState({}) // { reportId: [previous texts] } - for AI undo

  // Groove linking modal state
  const [grooveModal, setGrooveModal] = useState(null) // { report, searchQuery, results, searching, selected }

  // Description update state
  const [updatingDescription, setUpdatingDescription] = useState(null) // reportId being updated
  const [descriptionSuccess, setDescriptionSuccess] = useState(null) // reportId that just succeeded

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

  const [tokenError, setTokenError] = useState(null)
  const [tokenSuccess, setTokenSuccess] = useState(null)

  const saveToken = async () => {
    if (!tokenInput.trim()) return
    setSavingToken(true)
    setTokenError(null)
    setTokenSuccess(null)
    try {
      const res = await fetch('/api/jira/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user: currentUser, token: tokenInput.trim() })
      })
      const data = await res.json()
      if (res.ok && data.success) {
        setTokenSuccess(data.displayName ? `Connected as ${data.displayName}` : 'Token verified and saved!')
        setTimeout(() => {
          setJiraAuthenticated(true)
          setTokenInput('')
        }, 1500)
      } else {
        setTokenError({
          message: data.error || 'Failed to save token',
          hint: data.hint
        })
      }
    } catch (e) {
      console.error('Error saving token:', e)
      setTokenError({
        message: 'Network error',
        hint: 'Could not connect to the server. Please try again.'
      })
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

  // Get the update text (edited or original)
  const getUpdateText = (report) => {
    return editedUpdates[report.id] !== undefined ? editedUpdates[report.id] : report.updateText
  }

  // Update the edited text
  const handleUpdateEdit = (reportId, newText) => {
    setEditedUpdates(prev => ({ ...prev, [reportId]: newText }))
  }

  // Reset to original text
  const resetUpdate = (reportId) => {
    setEditedUpdates(prev => {
      const next = { ...prev }
      delete next[reportId]
      return next
    })
  }

  // Refine update with AI
  const refineWithAI = async (report) => {
    setRefiningReport(report.id)
    try {
      const currentText = getUpdateText(report)

      // Save current text to undo stack before refining
      setUndoStacks(prev => ({
        ...prev,
        [report.id]: [...(prev[report.id] || []), currentText]
      }))

      const response = await fetch('/api/report/refine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          updateText: currentText,
          betName: report.bet,
          domain: report.domain,
          user: currentUser
        })
      })
      const data = await response.json()
      if (data.refinedText) {
        setEditedUpdates(prev => ({ ...prev, [report.id]: data.refinedText }))
      } else if (data.error) {
        setError(data.error)
        // Remove the undo entry if refinement failed
        setUndoStacks(prev => ({
          ...prev,
          [report.id]: (prev[report.id] || []).slice(0, -1)
        }))
      }
    } catch (e) {
      setError('Failed to refine update: ' + e.message)
      // Remove the undo entry if refinement failed
      setUndoStacks(prev => ({
        ...prev,
        [report.id]: (prev[report.id] || []).slice(0, -1)
      }))
    } finally {
      setRefiningReport(null)
    }
  }

  // Undo AI refinement
  const undoRefine = (reportId) => {
    const stack = undoStacks[reportId] || []
    if (stack.length === 0) return
    const previousText = stack[stack.length - 1]
    setEditedUpdates(prev => ({ ...prev, [reportId]: previousText }))
    setUndoStacks(prev => ({
      ...prev,
      [reportId]: stack.slice(0, -1)
    }))
  }

  // Update Jira epic description from bet documents
  const updateDescription = async (report) => {
    if (!report.jiraTicket) return
    setUpdatingDescription(report.id)
    setDescriptionSuccess(null)
    try {
      // Convert statusPath to betPath (remove /status.md and leading slash)
      const betPath = report.statusPath.replace('/status.md', '').replace(/^\//, '')
      const response = await fetch('/api/jira/update-description', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          betPath,
          jiraTicket: report.jiraTicket,
          user: currentUser
        })
      })
      const data = await response.json()
      if (data.success) {
        setDescriptionSuccess(report.id)
        setTimeout(() => setDescriptionSuccess(null), 3000)
      } else if (data.error) {
        setError(data.error)
      }
    } catch (e) {
      setError('Failed to update description: ' + e.message)
    } finally {
      setUpdatingDescription(null)
    }
  }

  useEffect(() => {
    fetchReports()
  }, [])

  const fetchReports = async () => {
    // Always use demo reports during tour
    if (demoMode) {
      setReports(DEMO_REPORTS)
      setSelectedTickets(new Set(DEMO_REPORTS.filter(r => r.jiraTicket).map(r => r.id)))
      setLoading(false)
      return
    }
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
      .map(r => ({ jiraTicket: r.jiraTicket, updateText: getUpdateText(r) }))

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
        <div className="report-header">
          <div className="report-title">
            <FileText size={24} />
            <h1>Jira Updates</h1>
          </div>
        </div>
        <p className="report-subtitle">
          Send status updates to Jira tickets for all active bets
        </p>
        <div className="report-list">
          {[1, 2, 3].map((i) => (
            <div key={i} className="report-item skeleton-item">
              <div className="report-item-header">
                <label className="report-checkbox disabled">
                  <div className="skeleton skeleton-checkbox"></div>
                </label>
                <div className="report-item-info">
                  <div className="skeleton skeleton-text skeleton-text-lg"></div>
                  <div className="skeleton skeleton-text skeleton-text-sm"></div>
                </div>
                <div className="report-links">
                  <div className="skeleton skeleton-badge"></div>
                  <div className="skeleton skeleton-badge"></div>
                </div>
                <div className="skeleton skeleton-button"></div>
              </div>
            </div>
          ))}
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

  // Show Jira authentication UI if not authenticated (skip in demo mode)
  if (!jiraAuthenticated && !demoMode) {
    return (
      <div className={`report-page ${embedded ? 'embedded' : ''}`} data-tour="report-page">
        {!embedded && (
          <div className="report-header">
            <div className="report-title">
              <FileText size={24} />
              <h1>Jira Updates</h1>
            </div>
            <p className="report-subtitle">
              Send status updates to Jira tickets for all active bets
            </p>
          </div>
        )}

        <div className="jira-auth-card" data-tour="jira-auth">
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
          {tokenError && (
            <div className="jira-token-error">
              <AlertCircle size={16} />
              <div>
                <strong>{tokenError.message}</strong>
                {tokenError.hint && <p>{tokenError.hint}</p>}
              </div>
            </div>
          )}
          {tokenSuccess && (
            <div className="jira-token-success">
              <Check size={16} />
              <span>{tokenSuccess}</span>
            </div>
          )}
          <p className="jira-auth-note">
            Your token will be stored securely in Secret Manager and used with your email: <strong>{currentUser}@spotify.com</strong>
          </p>
          <details className="jira-auth-help">
            <summary>How to create a Jira API token</summary>
            <ol>
              <li>Click the link above to open Atlassian account settings</li>
              <li>Click <strong>"Create API token"</strong></li>
              <li>Give it a name like "PM OS"</li>
              <li>Copy the generated token and paste it above</li>
            </ol>
            <p><em>Note: The token is only shown once. If you lose it, create a new one.</em></p>
          </details>
        </div>
      </div>
    )
  }

  return (
    <div className={`report-page ${embedded ? 'embedded' : ''}`} data-tour="report-page">
      {!embedded && (
        <>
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
        </>
      )}

      {reports.length === 0 ? (
        <div className="report-empty">
          <AlertCircle size={40} />
          <h3>No active bets found</h3>
          <p>Create bets in your domains' <code>01_active_bets</code> directories to see them here.</p>
        </div>
      ) : (
        <>
          <div className="report-controls" data-tour="report-controls">
            <button className="report-select-all" onClick={toggleAll}>
              {selectedTickets.size === reports.filter(r => r.jiraTicket).length ? 'Deselect All' : 'Select All'}
            </button>
            <span className="report-count">
              {selectedTickets.size} of {reports.filter(r => r.jiraTicket).length} linked bets selected
            </span>
            <div className="report-actions" data-tour="report-send">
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

          <div className="report-list" data-tour="report-list">
            {reports.map((report, index) => (
              <div key={report.id} className={`report-item ${!report.grooveEpic && !report.jiraTicket ? 'unlinked' : ''}`} data-tour={index === 0 ? 'report-item-first' : undefined}>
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
                        data-tour={index === 0 ? 'report-groove-btn' : undefined}
                      >
                        {linkingBet === report.bet ? (
                          <Loader2 size={12} className="spinner" />
                        ) : (
                          <Link2 size={12} />
                        )}
                        Link to Groove
                      </button>
                    )}
                    {report.jiraTicket && (
                      <button
                        onClick={() => updateDescription(report)}
                        className="report-update-desc-btn"
                        disabled={updatingDescription === report.id}
                        title="Update epic description from bet docs"
                      >
                        {updatingDescription === report.id ? (
                          <Loader2 size={12} className="spinner" />
                        ) : descriptionSuccess === report.id ? (
                          <Check size={12} />
                        ) : (
                          <RefreshCw size={12} />
                        )}
                        {descriptionSuccess === report.id ? 'Updated' : 'Sync Desc'}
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
                    <div className="report-preview-toolbar">
                      <button
                        className="report-refine-btn"
                        onClick={() => refineWithAI(report)}
                        disabled={refiningReport === report.id}
                        title="Refine with AI"
                      >
                        {refiningReport === report.id ? (
                          <Loader2 size={14} className="spinner" />
                        ) : (
                          <Sparkles size={14} />
                        )}
                        Refine with AI
                      </button>
                      {(undoStacks[report.id]?.length > 0) && (
                        <button
                          className="report-undo-btn"
                          onClick={() => undoRefine(report.id)}
                          title="Undo last AI change"
                        >
                          <Undo2 size={14} />
                          Undo
                        </button>
                      )}
                      {editedUpdates[report.id] !== undefined && (
                        <button
                          className="report-reset-btn"
                          onClick={() => resetUpdate(report.id)}
                          title="Reset to original"
                        >
                          <RotateCcw size={14} />
                          Reset
                        </button>
                      )}
                      {editedUpdates[report.id] !== undefined && (
                        <span className="report-edited-badge">
                          <Edit3 size={12} />
                          Edited
                        </span>
                      )}
                    </div>
                    <textarea
                      className={`report-update-textarea ${!getUpdateText(report) ? 'empty' : ''}`}
                      value={getUpdateText(report)}
                      onChange={(e) => handleUpdateEdit(report.id, e.target.value)}
                      placeholder="No update content found. Add a '## Current Status' section with **Phase:** and **Summary:** to your status.md file, or type your update here."
                      rows={8}
                    />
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
