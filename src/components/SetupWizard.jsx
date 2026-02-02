import { useState, useEffect } from 'react'
import { Folder, Check, X, AlertCircle, ChevronRight, RefreshCw, ExternalLink } from 'lucide-react'

const STEPS = [
  { id: 'welcome', title: 'Welcome' },
  { id: 'workspace', title: 'Workspace' },
  { id: 'tools', title: 'CLI Tools' },
  { id: 'complete', title: 'Complete' }
]

function SetupWizard({ onComplete }) {
  const [currentStep, setCurrentStep] = useState(0)
  const [workspacePath, setWorkspacePath] = useState('')
  const [toolsStatus, setToolsStatus] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  // Check CLI tools on mount
  useEffect(() => {
    if (window.electronAPI) {
      checkTools()
    }
  }, [])

  const checkTools = async () => {
    if (!window.electronAPI) return
    setLoading(true)
    try {
      const status = await window.electronAPI.checkCliTools()
      setToolsStatus(status)
    } catch (e) {
      console.error('Failed to check CLI tools:', e)
    } finally {
      setLoading(false)
    }
  }

  const selectFolder = async () => {
    if (!window.electronAPI) return
    const path = await window.electronAPI.selectWorkspaceFolder()
    if (path) {
      setWorkspacePath(path)
    }
  }

  const handleComplete = async () => {
    if (!window.electronAPI) {
      onComplete?.()
      return
    }

    setLoading(true)
    setError(null)

    try {
      await window.electronAPI.completeSetup({
        workspacePath,
        credentials: {}
      })
      onComplete?.()
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  const canProceed = () => {
    switch (STEPS[currentStep].id) {
      case 'welcome':
        return true
      case 'workspace':
        return !!workspacePath
      case 'tools':
        return toolsStatus?.allRequiredInstalled !== false
      case 'complete':
        return true
      default:
        return true
    }
  }

  const nextStep = () => {
    if (currentStep < STEPS.length - 1 && canProceed()) {
      setCurrentStep(currentStep + 1)
    }
  }

  const prevStep = () => {
    if (currentStep > 0) {
      setCurrentStep(currentStep - 1)
    }
  }

  const renderStepContent = () => {
    switch (STEPS[currentStep].id) {
      case 'welcome':
        return <WelcomeStep />
      case 'workspace':
        return (
          <WorkspaceStep
            workspacePath={workspacePath}
            onSelectFolder={selectFolder}
          />
        )
      case 'tools':
        return (
          <ToolsStep
            toolsStatus={toolsStatus}
            loading={loading}
            onRefresh={checkTools}
          />
        )
      case 'complete':
        return <CompleteStep workspacePath={workspacePath} />
      default:
        return null
    }
  }

  return (
    <div className="setup-wizard">
      <div className="setup-wizard-container">
        {/* Progress bar */}
        <div className="setup-progress">
          {STEPS.map((step, index) => (
            <div
              key={step.id}
              className={`setup-progress-step ${index <= currentStep ? 'active' : ''} ${index < currentStep ? 'completed' : ''}`}
            >
              <div className="step-indicator">
                {index < currentStep ? (
                  <Check size={14} />
                ) : (
                  <span>{index + 1}</span>
                )}
              </div>
              <span className="step-title">{step.title}</span>
            </div>
          ))}
        </div>

        {/* Content */}
        <div className="setup-content">
          {renderStepContent()}
        </div>

        {/* Error message */}
        {error && (
          <div className="setup-error">
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        {/* Navigation */}
        <div className="setup-nav">
          {currentStep > 0 && currentStep < STEPS.length - 1 && (
            <button className="setup-btn secondary" onClick={prevStep}>
              Back
            </button>
          )}
          <div className="setup-nav-spacer" />
          {currentStep < STEPS.length - 1 ? (
            <button
              className="setup-btn primary"
              onClick={nextStep}
              disabled={!canProceed()}
            >
              Continue
              <ChevronRight size={16} />
            </button>
          ) : (
            <button
              className="setup-btn primary"
              onClick={handleComplete}
              disabled={loading}
            >
              {loading ? 'Setting up...' : 'Launch PM OS'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function WelcomeStep() {
  return (
    <div className="setup-step welcome-step">
      <div className="welcome-icon">
        <span className="logo-text">PM OS</span>
      </div>
      <h1>Welcome to PM OS</h1>
      <p className="welcome-subtitle">
        Your Product Management Operating System
      </p>
      <div className="welcome-features">
        <div className="feature">
          <div className="feature-icon">📋</div>
          <div className="feature-text">
            <strong>Manage Bets & Ideas</strong>
            <span>Track product bets from idea to delivery</span>
          </div>
        </div>
        <div className="feature">
          <div className="feature-icon">📅</div>
          <div className="feature-text">
            <strong>Integrated Calendar</strong>
            <span>See your meetings with context</span>
          </div>
        </div>
        <div className="feature">
          <div className="feature-icon">💬</div>
          <div className="feature-text">
            <strong>Slack Integration</strong>
            <span>Never miss important conversations</span>
          </div>
        </div>
        <div className="feature">
          <div className="feature-icon">📊</div>
          <div className="feature-text">
            <strong>Metrics Dashboard</strong>
            <span>Query BigQuery and visualize data</span>
          </div>
        </div>
      </div>
    </div>
  )
}

function WorkspaceStep({ workspacePath, onSelectFolder }) {
  return (
    <div className="setup-step workspace-step">
      <h2>Choose Your Workspace</h2>
      <p>
        Select a folder for your PM workspace. This is where your domains,
        bets, and documents will be stored.
      </p>

      <div className="workspace-selector">
        {workspacePath ? (
          <div className="workspace-selected">
            <Folder size={24} />
            <div className="workspace-path">
              <span className="path-label">Selected folder:</span>
              <span className="path-value">{workspacePath}</span>
            </div>
            <button className="change-btn" onClick={onSelectFolder}>
              Change
            </button>
          </div>
        ) : (
          <button className="select-folder-btn" onClick={onSelectFolder}>
            <Folder size={32} />
            <span>Select Workspace Folder</span>
          </button>
        )}
      </div>

      <div className="workspace-tips">
        <h4>Tips:</h4>
        <ul>
          <li>Use a Git repository for version control and sync</li>
          <li>Choose a location that won't move (not Downloads or Desktop)</li>
          <li>You can change this later in Preferences</li>
        </ul>
      </div>
    </div>
  )
}

function ToolsStep({ toolsStatus, loading, onRefresh }) {
  const tools = toolsStatus?.tools || []

  return (
    <div className="setup-step tools-step">
      <h2>CLI Tools Check</h2>
      <p>
        PM OS works best with these command-line tools installed.
        Required tools must be present to continue.
      </p>

      <div className="tools-list">
        {loading ? (
          <div className="tools-loading">
            <RefreshCw size={24} className="spin" />
            <span>Checking installed tools...</span>
          </div>
        ) : tools.length === 0 ? (
          <div className="tools-empty">
            <span>Unable to check tools in this environment</span>
          </div>
        ) : (
          tools.map(tool => (
            <div
              key={tool.name}
              className={`tool-item ${tool.installed ? 'installed' : 'missing'} ${tool.required ? 'required' : 'optional'}`}
            >
              <div className="tool-status">
                {tool.installed ? (
                  <Check size={18} className="status-icon success" />
                ) : (
                  <X size={18} className="status-icon error" />
                )}
              </div>
              <div className="tool-info">
                <div className="tool-name">
                  <code>{tool.name}</code>
                  {tool.required && <span className="required-badge">Required</span>}
                </div>
                <div className="tool-description">{tool.description}</div>
                {tool.version && (
                  <div className="tool-version">{tool.version}</div>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      <div className="tools-actions">
        <button className="refresh-btn" onClick={onRefresh} disabled={loading}>
          <RefreshCw size={16} className={loading ? 'spin' : ''} />
          Refresh
        </button>
      </div>

      {toolsStatus && !toolsStatus.allRequiredInstalled && (
        <div className="tools-warning">
          <AlertCircle size={16} />
          <span>
            Please install required tools before continuing.
            You can use Homebrew: <code>brew install git node</code>
          </span>
        </div>
      )}
    </div>
  )
}

function CompleteStep({ workspacePath }) {
  return (
    <div className="setup-step complete-step">
      <div className="complete-icon">
        <Check size={48} />
      </div>
      <h2>You're All Set!</h2>
      <p>
        PM OS is ready to launch. Your workspace is configured at:
      </p>
      <code className="workspace-path-final">{workspacePath}</code>

      <div className="complete-tips">
        <h4>Getting Started:</h4>
        <ul>
          <li>Press <kbd>Ctrl</kbd>+<kbd>`</kbd> to open the terminal</li>
          <li>Use the sidebar to navigate between views</li>
          <li>Create your first bet in a domain folder</li>
          <li>Connect your Google Calendar and Slack in settings</li>
        </ul>
      </div>
    </div>
  )
}

export default SetupWizard
