import { useEffect, useRef, useCallback } from 'react'
import { useLocation } from 'react-router-dom'

// Generate a session ID
function generateSessionId() {
  return 'sess_' + Date.now().toString(36) + Math.random().toString(36).substr(2, 9)
}

// Get or create session ID from sessionStorage
function getSessionId() {
  let sessionId = sessionStorage.getItem('pm-os-session-id')
  if (!sessionId) {
    sessionId = generateSessionId()
    sessionStorage.setItem('pm-os-session-id', sessionId)
  }
  return sessionId
}

// Users to exclude from tracking
const EXCLUDED_USERS = ['anonymous', 'demo-user', 'testuser']

function isExcludedUser(user) {
  if (!user) return true
  const lowerUser = user.toLowerCase()
  return EXCLUDED_USERS.some(excluded => lowerUser === excluded || lowerUser.startsWith('test'))
}

// Event batching
const eventBuffer = []
let flushTimeout = null
const FLUSH_INTERVAL = 3000 // 3 seconds

async function flushEvents(user) {
  if (eventBuffer.length === 0) return

  const eventsToSend = [...eventBuffer]
  eventBuffer.length = 0

  try {
    await fetch(`/api/analytics/events?user=${encodeURIComponent(user)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-pm-session': getSessionId()
      },
      body: JSON.stringify({ events: eventsToSend })
    })
  } catch (e) {
    // Silently fail - analytics shouldn't break the app
    console.debug('Analytics flush failed:', e)
  }
}

function scheduleFlush(user) {
  if (flushTimeout) return
  flushTimeout = setTimeout(() => {
    flushTimeout = null
    flushEvents(user)
  }, FLUSH_INTERVAL)
}

function bufferEvent(event, user) {
  // Skip tracking for excluded users
  if (isExcludedUser(user)) return

  eventBuffer.push(event)
  scheduleFlush(user)
}

/**
 * Analytics hook for tracking page views, feature usage, and sessions
 *
 * @param {Object} options
 * @param {string} options.user - Current user identifier
 * @returns {Object} Analytics functions: trackFeature, trackClick
 */
export function useAnalytics({ user = 'anonymous' } = {}) {
  const location = useLocation()
  const sessionStarted = useRef(false)
  const lastPath = useRef(null)
  const heartbeatInterval = useRef(null)

  // Start session on mount
  useEffect(() => {
    // Skip tracking for excluded users
    if (isExcludedUser(user)) return

    if (sessionStarted.current) return
    sessionStarted.current = true

    const sessionId = getSessionId()

    // Send session start
    fetch(`/api/analytics/session?user=${encodeURIComponent(user)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'start', sessionId })
    }).catch(() => {})

    // Heartbeat every 5 minutes
    heartbeatInterval.current = setInterval(() => {
      fetch(`/api/analytics/session?user=${encodeURIComponent(user)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'heartbeat', sessionId })
      }).catch(() => {})
    }, 5 * 60 * 1000)

    // Send session end on unload
    const handleUnload = () => {
      // Skip for excluded users
      if (isExcludedUser(user)) return

      // Flush remaining events synchronously
      if (eventBuffer.length > 0) {
        const eventsToSend = [...eventBuffer]
        eventBuffer.length = 0
        navigator.sendBeacon(
          `/api/analytics/events?user=${encodeURIComponent(user)}`,
          JSON.stringify({ events: eventsToSend })
        )
      }

      // Send session end
      navigator.sendBeacon(
        `/api/analytics/session?user=${encodeURIComponent(user)}`,
        JSON.stringify({ action: 'end', sessionId })
      )
    }

    window.addEventListener('beforeunload', handleUnload)

    return () => {
      window.removeEventListener('beforeunload', handleUnload)
      if (heartbeatInterval.current) {
        clearInterval(heartbeatInterval.current)
      }
    }
  }, [user])

  // Track page views on route changes
  useEffect(() => {
    const path = location.pathname
    if (path === lastPath.current) return
    lastPath.current = path

    bufferEvent({
      type: 'page_view',
      action: 'view',
      target: path,
      metadata: { search: location.search },
      sessionId: getSessionId(),
      timestamp: Date.now(),
      date: new Date().toISOString().split('T')[0]
    }, user)
  }, [location, user])

  // Track feature usage
  const trackFeature = useCallback((featureName, metadata = {}) => {
    bufferEvent({
      type: 'feature_usage',
      action: 'use',
      target: featureName,
      metadata,
      sessionId: getSessionId(),
      timestamp: Date.now(),
      date: new Date().toISOString().split('T')[0]
    }, user)
  }, [user])

  // Track button/element clicks
  const trackClick = useCallback((buttonName, metadata = {}) => {
    bufferEvent({
      type: 'click',
      action: 'click',
      target: buttonName,
      metadata,
      sessionId: getSessionId(),
      timestamp: Date.now(),
      date: new Date().toISOString().split('T')[0]
    }, user)
  }, [user])

  return { trackFeature, trackClick }
}

export default useAnalytics
