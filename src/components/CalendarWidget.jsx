import { useState, useEffect } from 'react'
import { Calendar, Clock, Video, ExternalLink } from 'lucide-react'

// Demo meetings for onboarding tour
const getDemoMeetings = () => {
  const now = new Date()
  const inOneHour = new Date(now.getTime() + 60 * 60 * 1000)
  const inTwoHours = new Date(now.getTime() + 2 * 60 * 60 * 1000)
  const inThreeHours = new Date(now.getTime() + 3 * 60 * 60 * 1000)

  return [
    {
      id: 'demo-1',
      summary: 'Product Strategy Sync',
      start: inOneHour.toISOString(),
      end: new Date(inOneHour.getTime() + 30 * 60 * 1000).toISOString(),
      hangoutLink: '#',
      attendees: [{ email: 'pm-lead@company.com' }, { email: 'eng-lead@company.com' }],
      description: 'Weekly sync to review product roadmap and priorities'
    },
    {
      id: 'demo-2',
      summary: '1:1 with Engineering Lead',
      start: inTwoHours.toISOString(),
      end: new Date(inTwoHours.getTime() + 30 * 60 * 1000).toISOString(),
      hangoutLink: '#',
      attendees: [{ email: 'eng-lead@company.com' }]
    },
    {
      id: 'demo-3',
      summary: 'Q1 Planning Review',
      start: inThreeHours.toISOString(),
      end: new Date(inThreeHours.getTime() + 60 * 60 * 1000).toISOString(),
      hangoutLink: '#',
      attendees: [{ email: 'stakeholder@company.com' }]
    }
  ]
}

function CalendarWidget({ refreshKey, currentUser, demoMode }) {
  const [authStatus, setAuthStatus] = useState({ authenticated: false, loading: true })
  const [meetings, setMeetings] = useState([])
  const [loadingMeetings, setLoadingMeetings] = useState(false)

  useEffect(() => {
    if (currentUser) {
      checkAuthStatus()
    }
  }, [refreshKey, currentUser])

  useEffect(() => {
    if (authStatus.authenticated && currentUser) {
      fetchTodaysMeetings()
    }
  }, [authStatus.authenticated, refreshKey, currentUser])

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

  const fetchTodaysMeetings = async () => {
    setLoadingMeetings(true)
    try {
      const res = await fetch(`/api/calendar/today?user=${encodeURIComponent(currentUser)}`)
      if (res.ok) {
        const data = await res.json()
        setMeetings(data.events || [])
      }
    } catch (error) {
      console.error('Failed to fetch meetings:', error)
    } finally {
      setLoadingMeetings(false)
    }
  }

  const handleConnect = () => {
    // Use relative URL - works in both dev (proxied) and production (same origin)
    window.location.href = `/api/auth/google?user=${encodeURIComponent(currentUser)}`
  }

  const formatTime = (dateTime) => {
    if (!dateTime) return ''
    const date = new Date(dateTime)
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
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

    window.dispatchEvent(new CustomEvent('open-claude-task', {
      detail: {
        task: { title: meeting.summary || 'Meeting Prep' },
        prompt
      }
    }))
  }

  // Filter out meetings that have already ended and all-day events
  const realUpcomingMeetings = meetings.filter(meeting => {
    if (meeting.allDay) return false
    const endTime = new Date(meeting.end)
    return endTime > new Date()
  })

  // Always use demo meetings during tour
  const upcomingMeetings = demoMode ? getDemoMeetings() : realUpcomingMeetings

  if (authStatus.loading) {
    return (
      <div className="card">
        <div className="card-header">
          <h3>Today's Meetings</h3>
          <Calendar size={18} style={{ color: 'var(--accent-blue)' }} />
        </div>
        <div className="card-body">
          <div className="stat-label">Loading...</div>
        </div>
      </div>
    )
  }

  // In demo mode, skip auth check and show demo data
  if (!authStatus.authenticated && !demoMode) {
    return (
      <div className="card">
        <div className="card-header">
          <h3>Today's Meetings</h3>
          <Calendar size={18} style={{ color: 'var(--text-muted)' }} />
        </div>
        <div className="card-body">
          <div className="auth-prompt">
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 12 }}>
              Connect your Google Calendar to see today's meetings
            </p>
            <button className="btn primary" onClick={handleConnect}>
              Connect Calendar
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="card calendar-card" data-tour="calendar-widget">
      <div className="card-header">
        <div className="calendar-header-content">
          <a
            href="https://calendar.google.com"
            target="_blank"
            rel="noopener noreferrer"
            style={{ textDecoration: 'none', color: 'inherit', display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <h3>Upcoming</h3>
            <ExternalLink size={14} style={{ color: 'var(--text-muted)' }} />
          </a>
          <span className="calendar-badge">{upcomingMeetings.length}</span>
        </div>
        <Calendar size={18} style={{ color: 'var(--accent-blue)' }} />
      </div>
      <div className="card-body" style={{ padding: loadingMeetings ? 16 : 0 }}>
        {loadingMeetings ? (
          <div className="stat-label">Loading meetings...</div>
        ) : upcomingMeetings.length === 0 ? (
          <div style={{ padding: 16, textAlign: 'center' }}>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              No more meetings today
            </div>
          </div>
        ) : (
          <div className="calendar-widget-meetings">
            {upcomingMeetings.slice(0, 5).map((meeting, index) => (
              <div key={meeting.id || index} className="meeting-item">
                <div className="meeting-item-indicator">
                  <div className="meeting-indicator-dot"></div>
                </div>
                <div className="meeting-item-content">
                  <div className="meeting-title">{meeting.summary || 'No title'}</div>
                  <div className="meeting-time">
                    <Clock size={11} />
                    {meeting.allDay ? 'All day' : (
                      <>
                        {formatTime(meeting.start)} - {formatTime(meeting.end)}
                      </>
                    )}
                  </div>
                </div>
                <div className="meeting-item-action">
                  <button
                    className="meeting-action-btn"
                    onClick={(e) => {
                      e.stopPropagation()
                      handlePrepare(meeting)
                    }}
                    title="Prepare for this meeting with Claude"
                    data-tour={index === 0 ? 'meeting-prepare' : undefined}
                  >
                    <span className="action-hint">Prepare</span>
                  </button>
                  {meeting.hangoutLink && (
                    <a
                      href={meeting.hangoutLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="meeting-join-btn"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Video size={12} />
                    </a>
                  )}
                </div>
              </div>
            ))}
            {upcomingMeetings.length > 5 && (
              <div className="calendar-meetings-more">
                <span className="more-count">{upcomingMeetings.length - 5}</span> more meetings
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export default CalendarWidget
