import { useState, useEffect, useCallback, lazy, Suspense } from 'react'
import { Routes, Route, useNavigate, useLocation, Navigate } from 'react-router-dom'
import { useAnalytics } from './hooks/useAnalytics'
import Sidebar from './components/Sidebar'
import UserPrompt from './components/UserPrompt'
import GoogleSignIn from './components/GoogleSignIn'
import OnboardingTour from './components/OnboardingTour'
import ErrorBoundary from './components/ErrorBoundary'
import UpdateBanner from './components/UpdateBanner'

// Lazy load page components for code splitting
const Dashboard = lazy(() => import('./components/Dashboard'))
const TaskBoard = lazy(() => import('./components/TaskBoard'))
const MetricsPage = lazy(() => import('./components/MetricsPage'))
const OKRsPage = lazy(() => import('./components/OKRsPage'))
const DocumentViewer = lazy(() => import('./components/DocumentViewer'))
const BetViewer = lazy(() => import('./components/BetViewer'))
const FolderBrowser = lazy(() => import('./components/FolderBrowser'))
const CalendarPage = lazy(() => import('./components/CalendarPage'))
const UpdatesPage = lazy(() => import('./components/UpdatesPage'))
const SettingsPage = lazy(() => import('./components/SettingsPage'))
const ExcalidrawPage = lazy(() => import('./components/ExcalidrawPage'))
const TerminalPanel = lazy(() => import('./components/TerminalPanel'))
const VoiceOverlay = lazy(() => import('./components/VoiceOverlay'))
const ActionQueue = lazy(() => import('./components/ActionQueue'))
const ContradictionsPage = lazy(() => import('./components/ContradictionsPage'))

// Loading fallback component
function PageLoader() {
  return <div className="page-loader">Loading...</div>
}

const CURRENT_USER_KEY = 'pm-os-current-user'
const CURRENT_USER_DATA_KEY = 'pm-os-current-user-data'
const TOUR_COMPLETED_KEY = 'pm-os-tour-completed'

// Safe localStorage helper (handles private browsing, quota exceeded, etc.)
const safeLocalStorage = {
  getItem: (key) => {
    try {
      return localStorage.getItem(key)
    } catch (e) {
      console.warn('localStorage.getItem failed:', e)
      return null
    }
  },
  setItem: (key, value) => {
    try {
      localStorage.setItem(key, value)
      return true
    } catch (e) {
      console.warn('localStorage.setItem failed:', e)
      return false
    }
  }
}

function App() {
  const [structure, setStructure] = useState({ domains: [], strategy: [] })
  const [loading, setLoading] = useState(true)
  const [refreshKey, setRefreshKey] = useState(0)
  const [terminalOpen, setTerminalOpen] = useState(false)
  const [currentUser, setCurrentUser] = useState(() => {
    return safeLocalStorage.getItem(CURRENT_USER_KEY) || null
  })
  const [currentUserData, setCurrentUserData] = useState(() => {
    try {
      const stored = safeLocalStorage.getItem(CURRENT_USER_DATA_KEY)
      return stored ? JSON.parse(stored) : null
    } catch { return null }
  })
  const [showManualLogin, setShowManualLogin] = useState(false)
  const [showTour, setShowTour] = useState(() => {
    return !safeLocalStorage.getItem(TOUR_COMPLETED_KEY)
  })
  const [actionCount, setActionCount] = useState(0)
  const navigate = useNavigate()
  const location = useLocation()

  // Initialize analytics tracking
  const { trackFeature, trackClick } = useAnalytics({ user: currentUser || 'anonymous' })

  const handleSetUser = (username) => {
    safeLocalStorage.setItem(CURRENT_USER_KEY, username)
    setCurrentUser(username)
  }

  const handleSsoSuccess = (user) => {
    safeLocalStorage.setItem(CURRENT_USER_KEY, user.username)
    safeLocalStorage.setItem(CURRENT_USER_DATA_KEY, JSON.stringify(user))
    setCurrentUser(user.username)
    setCurrentUserData(user)
  }

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/sso/logout', { method: 'POST', credentials: 'include' })
    } catch {}
    safeLocalStorage.setItem(CURRENT_USER_KEY, '')
    safeLocalStorage.setItem(CURRENT_USER_DATA_KEY, '')
    localStorage.removeItem('pm_os_session_id')
    setCurrentUser(null)
    setCurrentUserData(null)
  }

  // Check SSO session on mount
  useEffect(() => {
    if (currentUser) return // Already logged in

    fetch('/api/auth/sso/status', { credentials: 'include' })
      .then(r => r.json())
      .then(data => {
        if (data.authenticated && data.user) {
          handleSsoSuccess(data.user)
        }
      })
      .catch(() => {})
  }, [])

  const completeTour = useCallback(() => {
    safeLocalStorage.setItem(TOUR_COMPLETED_KEY, 'true')
    setShowTour(false)
  }, [])

  const [voiceOverlayOpen, setVoiceOverlayOpen] = useState(false)

  const toggleTerminal = useCallback(() => {
    setTerminalOpen(prev => !prev)
  }, [])

  const openTerminal = useCallback(() => {
    setTerminalOpen(true)
  }, [])

  const toggleVoiceOverlay = useCallback(() => {
    setVoiceOverlayOpen(prev => !prev)
  }, [])

  useEffect(() => {
    fetchStructure()

    // Fetch initial action count
    fetch('/api/actions/count')
      .then(r => r.ok ? r.json() : { count: 0 })
      .then(d => setActionCount(d.count))
      .catch(() => {})

    // Set up SSE for live updates with reconnection
    let eventSource = null
    let reconnectTimeout = null
    let reconnectAttempts = 0
    const MAX_RECONNECT_DELAY = 30000 // 30 seconds max

    const connect = () => {
      eventSource = new EventSource('/api/events')

      eventSource.addEventListener('fileChange', () => {
        fetchStructure()
        setRefreshKey(k => k + 1)
      })
      eventSource.addEventListener('refresh', () => {
        fetchStructure()
        setRefreshKey(k => k + 1)
      })

      // Action queue SSE events
      eventSource.addEventListener('action:created', () => {
        setActionCount(c => c + 1)
      })
      eventSource.addEventListener('action:batch-created', (e) => {
        try {
          const actions = JSON.parse(e.data)
          setActionCount(c => c + actions.length)
        } catch {}
      })
      eventSource.addEventListener('action:updated', (e) => {
        try {
          const action = JSON.parse(e.data)
          // Decrement if action left pending status
          if (action.status !== 'pending') {
            setActionCount(c => Math.max(0, c - 1))
          }
        } catch {}
      })
      eventSource.addEventListener('action:expired', (e) => {
        try {
          const actions = JSON.parse(e.data)
          setActionCount(c => Math.max(0, c - actions.length))
        } catch {}
      })

      eventSource.onopen = () => {
        reconnectAttempts = 0 // Reset on successful connection
      }

      eventSource.onerror = () => {
        eventSource.close()
        // Exponential backoff for reconnection
        const delay = Math.min(1000 * Math.pow(2, reconnectAttempts), MAX_RECONNECT_DELAY)
        reconnectAttempts++
        reconnectTimeout = setTimeout(connect, delay)
      }
    }

    connect()

    return () => {
      if (reconnectTimeout) clearTimeout(reconnectTimeout)
      if (eventSource) eventSource.close()
    }
  }, [])

  // Keyboard shortcuts for terminal (Ctrl+`) and voice overlay (Ctrl+Shift+V)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.ctrlKey && e.key === '`') {
        e.preventDefault()
        toggleTerminal()
      }
      if (e.ctrlKey && e.shiftKey && e.key === 'V') {
        e.preventDefault()
        toggleVoiceOverlay()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [toggleTerminal, toggleVoiceOverlay])

  // Add 'electron' class to body when running in Electron (for traffic light spacing)
  useEffect(() => {
    if (window.electronAPI?.isElectron) {
      document.body.classList.add('electron')
    }
    return () => {
      document.body.classList.remove('electron')
    }
  }, [])

  const fetchStructure = async () => {
    try {
      const res = await fetch('/api/structure')
      const data = await res.json()
      if (!res.ok) {
        console.error('Structure API error:', data.error || res.statusText)
        setStructure({ domains: [], strategy: [], error: data.error, hint: data.hint })
        return
      }
      setStructure(data)
    } catch (error) {
      console.error('Failed to fetch structure:', error)
    } finally {
      setLoading(false)
    }
  }

  const handleRefresh = async () => {
    try {
      await fetch('/api/refresh', { method: 'POST' })
      await fetchStructure()
      setRefreshKey(k => k + 1)
    } catch (error) {
      console.error('Failed to refresh:', error)
    }
  }

  const currentView = location.pathname.split('/')[1] || 'dashboard'

  // Show sign-in screen if no user is set
  if (!currentUser) {
    if (!showManualLogin) {
      return (
        <GoogleSignIn
          onSuccess={handleSsoSuccess}
          onFallback={() => setShowManualLogin(true)}
        />
      )
    }
    return <UserPrompt onSubmit={handleSetUser} />
  }

  return (
    <div className={`app ${terminalOpen ? 'terminal-visible' : ''}`}>
      <UpdateBanner />
      <Sidebar
        structure={structure}
        currentView={currentView}
        onNavigate={navigate}
        terminalOpen={terminalOpen}
        onToggleTerminal={toggleTerminal}
        voiceOverlayOpen={voiceOverlayOpen}
        onToggleVoiceOverlay={toggleVoiceOverlay}
        currentUser={currentUser}
        currentUserData={currentUserData}
        onLogout={handleLogout}
        demoMode={showTour}
        actionCount={actionCount}
      />
      <main className="main-content">
        <ErrorBoundary>
          <Suspense fallback={<PageLoader />}>
            <Routes>
              <Route path="/" element={<Dashboard structure={structure} onNavigate={navigate} refreshKey={refreshKey} currentUser={currentUser} demoMode={showTour} actionCount={actionCount} />} />
              <Route path="/tasks" element={<TaskBoard refreshKey={refreshKey} currentUser={currentUser} demoMode={showTour} />} />
              <Route path="/metrics" element={<MetricsPage refreshKey={refreshKey} demoMode={showTour} />} />
              <Route path="/okrs" element={<OKRsPage structure={structure} onNavigate={navigate} refreshKey={refreshKey} demoMode={showTour} />} />
              <Route path="/calendar" element={<CalendarPage refreshKey={refreshKey} currentUser={currentUser} />} />
              <Route path="/actions" element={<ActionQueue currentUser={currentUser} />} />
              <Route path="/contradictions" element={<ContradictionsPage refreshKey={refreshKey} />} />
              <Route path="/updates" element={<UpdatesPage currentUser={currentUser} demoMode={showTour} />} />
              <Route path="/settings" element={<SettingsPage currentUser={currentUser} refreshKey={refreshKey} demoMode={showTour} />} />
              <Route path="/settings/:tab" element={<SettingsPage currentUser={currentUser} refreshKey={refreshKey} demoMode={showTour} />} />
              <Route path="/draw" element={<ExcalidrawPage />} />
              <Route path="/diagrams" element={<ExcalidrawPage />} />
              <Route path="/strategy/:file" element={<DocumentViewer basePath="/00_strategy" refreshKey={refreshKey} />} />
              <Route path="/domain/:domain/bet/:bet/*" element={<BetViewer refreshKey={refreshKey} />} />
              <Route path="/domain/:domain/*" element={<FolderBrowser refreshKey={refreshKey} />} />
              <Route path="/document" element={<DocumentViewer refreshKey={refreshKey} />} />

            </Routes>
          </Suspense>
        </ErrorBoundary>
      </main>
      <Suspense fallback={null}>
        <TerminalPanel isOpen={terminalOpen} onClose={toggleTerminal} onRequestOpen={openTerminal} />
      </Suspense>
      <Suspense fallback={null}>
        <VoiceOverlay
          isOpen={voiceOverlayOpen}
          onClose={() => setVoiceOverlayOpen(false)}
          onNavigate={navigate}
          onToggleTerminal={toggleTerminal}
          onOpenTerminal={openTerminal}
          structure={structure}
          currentUser={currentUser}
        />
      </Suspense>
      {showTour && <OnboardingTour onComplete={completeTour} openTerminal={openTerminal} closeTerminal={() => setTerminalOpen(false)} />}
    </div>
  )
}

export default App
