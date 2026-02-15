import { useState, useEffect, useRef } from 'react'
import { Calendar, Clock, Video, LogOut, ExternalLink, ChevronLeft, ChevronRight, AlertTriangle, RefreshCw, Sparkles } from 'lucide-react'

function CalendarPage({ refreshKey, currentUser }) {
  const [authStatus, setAuthStatus] = useState({ authenticated: false, loading: true })
  const [oauthConfigured, setOauthConfigured] = useState(true)  // assume configured until we know otherwise
  const [weekMeetings, setWeekMeetings] = useState({})
  const [loadingMeetings, setLoadingMeetings] = useState(false)
  const [weekOffset, setWeekOffset] = useState(0)
  const [error, setError] = useState(null)
  const [authError, setAuthError] = useState(null)

  useEffect(() => {
    if (currentUser) {
      checkAuthStatus()
      checkIntegrationStatus()
    }
    // Check for auth errors in URL
    const params = new URLSearchParams(window.location.search)
    const urlAuthError = params.get('auth_error')
    if (urlAuthError) {
      setAuthError(decodeURIComponent(urlAuthError))
      window.history.replaceState({}, '', window.location.pathname)
    }
  }, [refreshKey, currentUser])

  // Voice control for calendar navigation
  useEffect(() => {
    const handleVoiceCalendar = (event) => {
      const { direction } = event.detail
      if (direction === 'prev') setWeekOffset(w => w - 1)
      else if (direction === 'next') setWeekOffset(w => w + 1)
      else if (direction === 'today') setWeekOffset(0)
    }
    window.addEventListener('voice-calendar', handleVoiceCalendar)
    return () => window.removeEventListener('voice-calendar', handleVoiceCalendar)
  }, [])

  useEffect(() => {
    if (authStatus.authenticated && currentUser) {
      fetchWeekMeetings()
    }
  }, [authStatus.authenticated, refreshKey, weekOffset, currentUser])

  const checkAuthStatus = async () => {
    try {
      const res = await fetch(`/api/auth/google/status?user=${encodeURIComponent(currentUser)}`)
      const data = await res.json()
      setAuthStatus({ authenticated: data.authenticated, loading: false })
    } catch (error) {
      console.error('Failed to check auth status:', error)
      setAuthStatus({ authenticated: false, loading: false })
    }
  }

  const checkIntegrationStatus = async () => {
    try {
      const res = await fetch(`/api/health/integrations?user=${encodeURIComponent(currentUser)}`)
      const data = await res.json()
      if (data.integrations?.googleCalendar) {
        setOauthConfigured(data.integrations.googleCalendar.configured)
      }
    } catch (e) {
      // Ignore - health check is optional
    }
  }

  const getWeekDates = () => {
    const today = new Date()
    const dayOfWeek = today.getDay()
    const monday = new Date(today)
    monday.setDate(today.getDate() - (dayOfWeek === 0 ? 6 : dayOfWeek - 1) + (weekOffset * 7))

    const days = []
    for (let i = 0; i < 5; i++) {
      const date = new Date(monday)
      date.setDate(monday.getDate() + i)
      days.push(date)
    }
    return days
  }

  const fetchWeekMeetings = async () => {
    setLoadingMeetings(true)
    setError(null)
    try {
      const weekDates = getWeekDates()
      const startDate = weekDates[0].toISOString()
      const endDate = new Date(weekDates[4])
      endDate.setDate(endDate.getDate() + 1)

      const res = await fetch(`/api/calendar/week?start=${startDate}&end=${endDate.toISOString()}&user=${encodeURIComponent(currentUser)}`)
      if (!res.ok) throw new Error('Failed to load calendar')
      const data = await res.json()

      // Group meetings by day
      const grouped = {}
      weekDates.forEach(date => {
        const key = date.toISOString().split('T')[0]
        grouped[key] = []
      })

      ;(data.events || []).forEach(meeting => {
        const meetingDate = new Date(meeting.start).toISOString().split('T')[0]
        if (grouped[meetingDate]) {
          grouped[meetingDate].push(meeting)
        }
      })

      setWeekMeetings(grouped)
    } catch (err) {
      console.error('Failed to fetch meetings:', err)
      setError('Failed to load calendar events. Please try again.')
    } finally {
      setLoadingMeetings(false)
    }
  }

  const openGoogleCalendar = () => {
    window.open('https://calendar.google.com/calendar/u/0/r', '_blank')
  }

  // Track polling for cleanup
  const pollIntervalRef = useRef(null)
  const pollTimeoutRef = useRef(null)

  // Cleanup polling on unmount
  useEffect(() => {
    return () => {
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current)
      if (pollTimeoutRef.current) clearTimeout(pollTimeoutRef.current)
    }
  }, [])

  const [connecting, setConnecting] = useState(false)

  const handleConnect = async () => {
    const authUrl = `/api/auth/google?user=${encodeURIComponent(currentUser)}`;
    setConnecting(true)
    setAuthError(null)

    // First check if OAuth is configured by making a preflight request
    try {
      const checkRes = await fetch(authUrl, { method: 'GET', redirect: 'manual' })
      // If we get a JSON error response, show it
      if (checkRes.type === 'opaqueredirect' || checkRes.status === 302) {
        // Good - it's trying to redirect to Google OAuth
        // Continue with the actual redirect
      } else if (!checkRes.ok) {
        const errorData = await checkRes.json().catch(() => ({}))
        setAuthError(errorData.details || errorData.error || 'Failed to start OAuth flow')
        setConnecting(false)
        // Re-check integration status
        checkIntegrationStatus()
        return
      }
    } catch (e) {
      // Network error or redirect - proceed with redirect
    }

    // In Electron, open OAuth in external browser for better UX
    if (window.electronAPI?.isElectron) {
      // Use window.location.origin to get the correct server URL
      window.electronAPI.openExternal(`${window.location.origin}${authUrl}`);
      setConnecting(false)
      // Poll for auth completion since callback goes to browser
      pollIntervalRef.current = setInterval(async () => {
        try {
          const res = await fetch(`/api/auth/google/status?user=${encodeURIComponent(currentUser)}`);
          const data = await res.json();
          if (data.authenticated) {
            if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
            pollIntervalRef.current = null;
            setAuthStatus({ authenticated: true, loading: false });
            fetchWeekMeetings();
          }
        } catch (e) {
          // Keep polling
        }
      }, 2000);
      // Stop polling after 5 minutes
      pollTimeoutRef.current = setTimeout(() => {
        if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
        pollIntervalRef.current = null;
      }, 300000);
    } else {
      window.location.href = authUrl;
    }
  }

  const handleDisconnect = async () => {
    try {
      await fetch(`/api/auth/google/logout?user=${encodeURIComponent(currentUser)}`, { method: 'POST' })
      setAuthStatus({ authenticated: false, loading: false })
      setWeekMeetings({})
    } catch (error) {
      console.error('Failed to disconnect:', error)
    }
  }

  const formatTime = (dateTime) => {
    if (!dateTime) return ''
    const date = new Date(dateTime)
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  }

  const formatTimeRange = (meeting) => {
    if (meeting.allDay) return 'All day'
    return `${formatTime(meeting.start)} - ${formatTime(meeting.end)}`
  }

  const isCurrentMeeting = (meeting) => {
    if (meeting.allDay) return false
    const now = new Date()
    const start = new Date(meeting.start)
    const end = new Date(meeting.end)
    return now >= start && now <= end
  }

  const isUpcoming = (meeting) => {
    if (meeting.allDay) return false
    const now = new Date()
    const start = new Date(meeting.start)
    const thirtyMinutes = 30 * 60 * 1000
    return start > now && start - now <= thirtyMinutes
  }

  const handlePrepare = (meeting) => {
    const startTime = new Date(meeting.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    const meetingDate = new Date(meeting.start).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })

    const attendeesList = meeting.attendees?.length > 0
      ? `\nAttendees: ${meeting.attendees.map(a => a.email || a.displayName || a).join(', ')}`
      : ''

    const description = meeting.description
      ? `\nDescription: ${meeting.description.substring(0, 500)}${meeting.description.length > 500 ? '...' : ''}`
      : ''

    const prompt = `Help me prepare for this meeting:

**${meeting.summary || 'Meeting'}**
Date: ${meetingDate} at ${startTime}${attendeesList}${description}

Please help me:
1. Identify key topics to discuss based on the meeting title and context
2. Suggest 2-3 questions I should ask or be prepared to answer
3. Note any preparation I should do beforehand
4. Draft a brief opening or agenda if this is a meeting I'm leading

Consider my role as a PM in Financial Engineering at Spotify.`

    // Dispatch custom event to open Claude with this prompt
    window.dispatchEvent(new CustomEvent('open-claude-task', {
      detail: {
        task: { title: meeting.summary || 'Meeting Prep' },
        prompt
      }
    }))
  }

  if (authStatus.loading) {
    return (
      <>
        <header className="content-header">
          <h2>Calendar</h2>
        </header>
        <div className="content-body">
          <div className="empty-state">
            <Calendar />
            <h3>Loading...</h3>
          </div>
        </div>
      </>
    )
  }

  if (!authStatus.authenticated) {
    return (
      <>
        <header className="content-header">
          <h2>Calendar</h2>
        </header>
        <div className="content-body">
          <div className="calendar-page">
            <div className="card" style={{ maxWidth: 500, margin: '0 auto' }}>
              <div className="card-header">
                <h3>Connect Google Calendar</h3>
                <Calendar size={18} style={{ color: 'var(--accent-blue)' }} />
              </div>
              <div className="card-body" style={{ textAlign: 'center' }}>
                {authError && (
                  <div style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 10,
                    padding: '12px 16px',
                    background: 'rgba(248, 81, 73, 0.1)',
                    border: '1px solid rgba(248, 81, 73, 0.3)',
                    borderRadius: 8,
                    color: 'var(--accent-red)',
                    fontSize: 13,
                    marginBottom: 16,
                    textAlign: 'left'
                  }}>
                    <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                    <div>
                      <strong>Authentication failed</strong>
                      <p style={{ margin: '4px 0 0', color: 'var(--text-secondary)' }}>{authError}</p>
                    </div>
                  </div>
                )}

                {!oauthConfigured ? (
                  <div style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 10,
                    padding: '12px 16px',
                    background: 'rgba(210, 153, 34, 0.1)',
                    border: '1px solid rgba(210, 153, 34, 0.3)',
                    borderRadius: 8,
                    fontSize: 13,
                    textAlign: 'left'
                  }}>
                    <AlertTriangle size={16} style={{ color: 'var(--accent-orange)', flexShrink: 0, marginTop: 2 }} />
                    <div>
                      <strong style={{ color: 'var(--accent-orange)' }}>Google OAuth not configured</strong>
                      <p style={{ margin: '8px 0', color: 'var(--text-secondary)' }}>
                        To enable Google Calendar, an admin needs to configure the Google OAuth client secret:
                      </p>
                      <ul style={{ margin: 0, paddingLeft: 20, color: 'var(--text-secondary)' }}>
                        <li>Set <code style={{ background: 'var(--bg-tertiary)', padding: '2px 6px', borderRadius: 4, fontSize: 12 }}>GOOGLE_CLIENT_SECRET</code> env variable</li>
                        <li>Or add <code style={{ background: 'var(--bg-tertiary)', padding: '2px 6px', borderRadius: 4, fontSize: 12 }}>google-oauth-client-secret</code> to Secret Manager</li>
                      </ul>
                    </div>
                  </div>
                ) : (
                  <>
                    <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 20 }}>
                      Connect your Google Calendar to see your meetings for today.
                      Only read access is requested.
                    </p>
                    <button className="btn primary" onClick={handleConnect} disabled={connecting}>
                      {connecting ? (
                        <>
                          <RefreshCw size={14} className="spinner" style={{ marginRight: 6 }} />
                          Connecting...
                        </>
                      ) : (
                        'Connect Google Calendar'
                      )}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </>
    )
  }

  return (
    <>
      <header className="content-header">
        <h2>Calendar</h2>
        <div className="toolbar-actions">
          <button className="btn" onClick={openGoogleCalendar}>
            <ExternalLink size={14} />
            Open Google Calendar
          </button>
          <button className="btn" onClick={handleDisconnect}>
            <LogOut size={14} />
            Disconnect
          </button>
        </div>
      </header>
      <div className="content-body">
        <div className="calendar-page">
          <div className="calendar-week-header">
            <button className="btn" onClick={() => setWeekOffset(w => w - 1)}>
              <ChevronLeft size={16} />
            </button>
            <div className="calendar-week-title">
              {weekOffset === 0 ? 'This Week' : weekOffset === 1 ? 'Next Week' : weekOffset === -1 ? 'Last Week' : `Week of ${getWeekDates()[0].toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`}
            </div>
            <button className="btn" onClick={() => setWeekOffset(w => w + 1)}>
              <ChevronRight size={16} />
            </button>
            {weekOffset !== 0 && (
              <button className="btn" onClick={() => setWeekOffset(0)} style={{ marginLeft: 8 }}>
                Today
              </button>
            )}
          </div>

          {error ? (
            <div className="error-state" style={{ padding: 60 }}>
              <AlertTriangle size={32} />
              <h3>Unable to load calendar</h3>
              <p>{error}</p>
              <button className="btn primary" onClick={fetchWeekMeetings}>
                <RefreshCw size={14} />
                Try Again
              </button>
            </div>
          ) : loadingMeetings ? (
            <div className="empty-state" style={{ padding: 60 }}>
              <Calendar />
              <h3>Loading meetings...</h3>
            </div>
          ) : (
            <div className="calendar-week-grid">
              {getWeekDates().map(date => {
                const dateKey = date.toISOString().split('T')[0]
                const dayMeetings = weekMeetings[dateKey] || []
                const isToday = new Date().toISOString().split('T')[0] === dateKey

                return (
                  <div key={dateKey} className={`calendar-day-column ${isToday ? 'today' : ''}`}>
                    <div className="calendar-day-header">
                      <span className="calendar-day-name">{date.toLocaleDateString('en-US', { weekday: 'short' })}</span>
                      <span className={`calendar-day-date ${isToday ? 'today' : ''}`}>{date.getDate()}</span>
                    </div>
                    <div className="calendar-day-meetings">
                      {dayMeetings.length === 0 ? (
                        <div className="calendar-day-empty">No meetings</div>
                      ) : (
                        dayMeetings.map((meeting, index) => (
                          <div
                            key={meeting.id || index}
                            className={`calendar-meeting-card compact ${isCurrentMeeting(meeting) ? 'current' : ''} ${isUpcoming(meeting) ? 'upcoming' : ''}`}
                          >
                            <div className="calendar-meeting-time">
                              <Clock size={12} />
                              <span>{formatTimeRange(meeting)}</span>
                              {isCurrentMeeting(meeting) && <span className="status-badge active" style={{ fontSize: 10, padding: '1px 6px' }}>Now</span>}
                            </div>
                            <div className="calendar-meeting-title">{meeting.summary || 'No title'}</div>
                            <div className="calendar-meeting-actions">
                              <button
                                className="btn"
                                style={{ fontSize: 11, padding: '4px 8px' }}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  handlePrepare(meeting)
                                }}
                                title="Prepare for this meeting with Claude"
                              >
                                <Sparkles size={12} />
                                Prepare
                              </button>
                              {meeting.hangoutLink && (
                                <a
                                  href={meeting.hangoutLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="btn primary"
                                  style={{ fontSize: 11, padding: '4px 8px' }}
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <Video size={12} />
                                  Join
                                </a>
                              )}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </>
  )
}

export default CalendarPage
