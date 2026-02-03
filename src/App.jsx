import { useState, useEffect, useCallback, lazy, Suspense } from 'react'
import { Routes, Route, useNavigate, useLocation } from 'react-router-dom'
import Sidebar from './components/Sidebar'
import UserPrompt from './components/UserPrompt'
import OnboardingTour from './components/OnboardingTour'

// Lazy load page components for code splitting
const Dashboard = lazy(() => import('./components/Dashboard'))
const TaskBoard = lazy(() => import('./components/TaskBoard'))
const GoalsPage = lazy(() => import('./components/GoalsPage'))
const DocumentViewer = lazy(() => import('./components/DocumentViewer'))
const BetViewer = lazy(() => import('./components/BetViewer'))
const FolderBrowser = lazy(() => import('./components/FolderBrowser'))
const CalendarPage = lazy(() => import('./components/CalendarPage'))
const ReportPage = lazy(() => import('./components/ReportPage'))
const SlackPage = lazy(() => import('./components/SlackPage'))
const MetricsPage = lazy(() => import('./components/MetricsPage'))
const ExcalidrawPage = lazy(() => import('./components/ExcalidrawPage'))
const TerminalPanel = lazy(() => import('./components/TerminalPanel'))

// Loading fallback component
function PageLoader() {
  return <div className="page-loader">Loading...</div>
}

const CURRENT_USER_KEY = 'pm-os-current-user'
const TOUR_COMPLETED_KEY = 'pm-os-tour-completed'

function App() {
  const [structure, setStructure] = useState({ domains: [], strategy: [] })
  const [loading, setLoading] = useState(true)
  const [refreshKey, setRefreshKey] = useState(0)
  const [terminalOpen, setTerminalOpen] = useState(false)
  const [currentUser, setCurrentUser] = useState(() => {
    return localStorage.getItem(CURRENT_USER_KEY) || null
  })
  const [showTour, setShowTour] = useState(() => {
    return !localStorage.getItem(TOUR_COMPLETED_KEY)
  })
  const navigate = useNavigate()
  const location = useLocation()

  const handleSetUser = (username) => {
    localStorage.setItem(CURRENT_USER_KEY, username)
    setCurrentUser(username)
  }

  const completeTour = useCallback(() => {
    localStorage.setItem(TOUR_COMPLETED_KEY, 'true')
    setShowTour(false)
  }, [])

  const toggleTerminal = useCallback(() => {
    setTerminalOpen(prev => !prev)
  }, [])

  const openTerminal = useCallback(() => {
    setTerminalOpen(true)
  }, [])

  useEffect(() => {
    fetchStructure()

    // Set up SSE for live updates
    const eventSource = new EventSource('/api/events')
    eventSource.addEventListener('fileChange', () => {
      fetchStructure()
      setRefreshKey(k => k + 1)
    })
    eventSource.addEventListener('refresh', () => {
      fetchStructure()
      setRefreshKey(k => k + 1)
    })

    return () => eventSource.close()
  }, [])

  // Keyboard shortcut for terminal toggle (Ctrl+`)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.ctrlKey && e.key === '`') {
        e.preventDefault()
        toggleTerminal()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [toggleTerminal])

  const fetchStructure = async () => {
    try {
      const res = await fetch('/api/structure')
      const data = await res.json()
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

  // Show user prompt if no user is set
  if (!currentUser) {
    return <UserPrompt onSubmit={handleSetUser} />
  }

  return (
    <div className={`app ${terminalOpen ? 'terminal-visible' : ''}`}>
      <Sidebar
        structure={structure}
        currentView={currentView}
        onNavigate={navigate}
        terminalOpen={terminalOpen}
        onToggleTerminal={toggleTerminal}
        currentUser={currentUser}
        demoMode={showTour}
      />
      <main className="main-content">
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/" element={<Dashboard structure={structure} onNavigate={navigate} refreshKey={refreshKey} currentUser={currentUser} demoMode={showTour} />} />
            <Route path="/tasks" element={<TaskBoard refreshKey={refreshKey} currentUser={currentUser} demoMode={showTour} />} />
            <Route path="/goals" element={<GoalsPage structure={structure} onNavigate={navigate} refreshKey={refreshKey} demoMode={showTour} />} />
            <Route path="/calendar" element={<CalendarPage refreshKey={refreshKey} currentUser={currentUser} />} />
            <Route path="/report" element={<ReportPage currentUser={currentUser} demoMode={showTour} />} />
            <Route path="/slack" element={<SlackPage currentUser={currentUser} demoMode={showTour} />} />
            <Route path="/metrics" element={<MetricsPage currentUser={currentUser} />} />
            <Route path="/draw" element={<ExcalidrawPage />} />
            <Route path="/strategy/:file" element={<DocumentViewer basePath="/00_strategy" refreshKey={refreshKey} />} />
            <Route path="/domain/:domain/bet/:bet/*" element={<BetViewer refreshKey={refreshKey} />} />
            <Route path="/domain/:domain/*" element={<FolderBrowser refreshKey={refreshKey} />} />
            <Route path="/document" element={<DocumentViewer refreshKey={refreshKey} />} />
          </Routes>
        </Suspense>
      </main>
      <Suspense fallback={null}>
        <TerminalPanel isOpen={terminalOpen} onClose={toggleTerminal} onRequestOpen={openTerminal} />
      </Suspense>
      {showTour && <OnboardingTour onComplete={completeTour} openTerminal={openTerminal} closeTerminal={() => setTerminalOpen(false)} />}
    </div>
  )
}

export default App
