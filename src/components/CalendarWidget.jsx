import { useState, useEffect } from 'react'
import { Calendar, Clock, Video, ExternalLink } from 'lucide-react'

function CalendarWidget({ refreshKey, currentUser }) {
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
    window.location.href = `http://localhost:3001/api/auth/google?user=${encodeURIComponent(currentUser)}`
  }

  const formatTime = (dateTime) => {
    if (!dateTime) return ''
    const date = new Date(dateTime)
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  }

  // Filter out meetings that have already ended and all-day events
  const upcomingMeetings = meetings.filter(meeting => {
    if (meeting.allDay) return false
    const endTime = new Date(meeting.end)
    return endTime > new Date()
  })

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

  if (!authStatus.authenticated) {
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
    <div className="card">
      <div className="card-header">
        <a
          href="https://calendar.google.com"
          target="_blank"
          rel="noopener noreferrer"
          style={{ textDecoration: 'none', color: 'inherit', display: 'flex', alignItems: 'center', gap: 6 }}
        >
          <h3>Upcoming ({upcomingMeetings.length})</h3>
          <ExternalLink size={14} style={{ color: 'var(--text-muted)' }} />
        </a>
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
                <div className="meeting-time">
                  <Clock size={12} />
                  {meeting.allDay ? 'All day' : (
                    <>
                      {formatTime(meeting.start)} - {formatTime(meeting.end)}
                    </>
                  )}
                </div>
                <div className="meeting-title">{meeting.summary || 'No title'}</div>
                {meeting.hangoutLink && (
                  <a
                    href={meeting.hangoutLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="meeting-link"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Video size={12} />
                    Join
                  </a>
                )}
              </div>
            ))}
            {upcomingMeetings.length > 5 && (
              <div style={{ padding: '8px 16px', fontSize: 12, color: 'var(--text-muted)' }}>
                +{upcomingMeetings.length - 5} more meetings
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export default CalendarWidget
