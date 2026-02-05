import { useState, useEffect } from 'react'
import { MessageSquare, FileText } from 'lucide-react'
import SlackPage from './SlackPage'
import ReportPage from './ReportPage'

function UpdatesPage({ currentUser, demoMode }) {
  const [activeSection, setActiveSection] = useState('slack')

  // Mark Slack as seen when navigating away from Slack section
  useEffect(() => {
    if (activeSection !== 'slack' && currentUser) {
      fetch(`/api/slack/mark-seen?user=${encodeURIComponent(currentUser)}`, { method: 'POST' })
        .catch(() => {})
    }
  }, [activeSection, currentUser])

  return (
    <div className="updates-page">
      <div className="updates-tabs">
        <button
          className={`updates-tab ${activeSection === 'slack' ? 'active' : ''}`}
          onClick={() => setActiveSection('slack')}
        >
          <MessageSquare size={16} />
          Slack
        </button>
        <button
          className={`updates-tab ${activeSection === 'jira' ? 'active' : ''}`}
          onClick={() => setActiveSection('jira')}
        >
          <FileText size={16} />
          Jira
        </button>
      </div>

      <div className="updates-content">
        {activeSection === 'slack' ? (
          <SlackPage currentUser={currentUser} demoMode={demoMode} embedded />
        ) : (
          <ReportPage currentUser={currentUser} demoMode={demoMode} embedded />
        )}
      </div>
    </div>
  )
}

export default UpdatesPage
