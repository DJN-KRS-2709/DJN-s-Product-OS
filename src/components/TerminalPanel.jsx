import { useState, useCallback, useRef, useEffect } from 'react'
import { X, Plus, Terminal as TerminalIcon, Maximize2, Minimize2, PanelRightClose, PanelLeftClose } from 'lucide-react'
import Terminal from './Terminal'
import useVoiceInput from '../hooks/useVoiceInput'
import DictationButton from './DictationButton'

const MIN_WIDTH = 300
const MAX_WIDTH = 1200
const DEFAULT_WIDTH = 480
const FOCUS_MODE_WIDTH = 9999 // Full width to sidebar (focus mode)

function TerminalPanel({ isOpen, onClose, onRequestOpen }) {
  // Use a ref for the ID counter to avoid StrictMode double-invocation issues
  // with module-level mutable state in useState initializers
  const nextIdRef = useRef(2)
  const [terminals, setTerminals] = useState([
    { id: 1, name: 'Terminal 1', startupCommand: 'claude' }
  ])
  const [activeTerminalId, setActiveTerminalId] = useState(1)
  const [width, setWidth] = useState(() => {
    const saved = localStorage.getItem('terminal-panel-width')
    return saved ? parseInt(saved, 10) : DEFAULT_WIDTH
  })
  const [isMaximized, setIsMaximized] = useState(false)
  const isResizing = useRef(false)
  const panelRef = useRef(null)
  const terminalRefs = useRef({})
  const { isListening, isSupported, error: dictationError, toggleListening } = useVoiceInput()

  const isFocusMode = width > MAX_WIDTH

  const enterFocusMode = useCallback(() => {
    setWidth(FOCUS_MODE_WIDTH)
  }, [])

  const exitFocusMode = useCallback(() => {
    setWidth(DEFAULT_WIDTH)
    localStorage.setItem('terminal-panel-width', DEFAULT_WIDTH.toString())
  }, [])

  const toggleMaximize = useCallback(() => {
    setIsMaximized(prev => !prev)
  }, [])

  // Escape to exit maximized mode
  useEffect(() => {
    if (!isMaximized) return

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsMaximized(false)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isMaximized])

  // Cmd+Shift+D to toggle dictation
  useEffect(() => {
    if (!isOpen || !isSupported) return

    const handleKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key === 'D') {
        e.preventDefault()
        toggleListening((text) => {
          terminalRefs.current[activeTerminalId]?.sendInput(text)
        })
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, isSupported, toggleListening, activeTerminalId])

  // Exit focus mode when navigating to a new page
  useEffect(() => {
    if (!isFocusMode) return

    const handleNavigation = () => {
      exitFocusMode()
    }

    // Listen for popstate (browser back/forward)
    window.addEventListener('popstate', handleNavigation)

    // Listen for custom navigation event from sidebar clicks
    window.addEventListener('sidebar-navigation', handleNavigation)

    return () => {
      window.removeEventListener('popstate', handleNavigation)
      window.removeEventListener('sidebar-navigation', handleNavigation)
    }
  }, [isFocusMode, exitFocusMode])

  useEffect(() => {
    const handleMouseMove = (e) => {
      if (!isResizing.current) return

      const newWidth = window.innerWidth - e.clientX
      const clampedWidth = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, newWidth))
      setWidth(clampedWidth)
    }

    const handleMouseUp = () => {
      if (isResizing.current) {
        isResizing.current = false
        document.body.style.cursor = ''
        document.body.style.userSelect = ''
        localStorage.setItem('terminal-panel-width', width.toString())
      }
    }

    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)

    return () => {
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
    }
  }, [width])

  const startResize = useCallback((e) => {
    e.preventDefault()
    isResizing.current = true
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }, [])

  const addTerminal = useCallback((name, startupCommand, initialPrompt) => {
    const newId = nextIdRef.current++
    const newTerminal = {
      id: newId,
      name: name || `Terminal ${newId}`,
      startupCommand: startupCommand || undefined,
      initialPrompt: initialPrompt || undefined
    }
    setTerminals(prev => [...prev, newTerminal])
    setActiveTerminalId(newId)
    return newId
  }, [])

  // Listen for task click events to open Claude with a prompt
  useEffect(() => {
    const handleOpenClaudeTask = (event) => {
      const { task, prompt } = event.detail

      // Request the panel to open (if not already)
      onRequestOpen?.()

      // Expand terminal to full width when opening from task
      setWidth(FOCUS_MODE_WIDTH)

      const taskName = task.title.length > 20
        ? task.title.substring(0, 20) + '...'
        : task.title

      // Start Claude and pass the prompt as initial input after a delay
      // This avoids complex shell escaping issues
      addTerminal(`Claude: ${taskName}`, 'claude', prompt)
    }

    const handleOpenClaudeMeeting = (event) => {
      const { meeting, prompt } = event.detail

      onRequestOpen?.()

      // Expand terminal to full width when opening from meeting
      setWidth(FOCUS_MODE_WIDTH)

      const meetingName = meeting.summary.length > 20
        ? meeting.summary.substring(0, 20) + '...'
        : meeting.summary

      addTerminal(`Prep: ${meetingName}`, 'claude', prompt)
    }

    const handleOpenClaudeSlack = (event) => {
      const { message, prompt } = event.detail

      onRequestOpen?.()

      // Expand terminal to full width when opening from Slack
      setWidth(FOCUS_MODE_WIDTH)

      const userName = message.userName.length > 15
        ? message.userName.substring(0, 15) + '...'
        : message.userName

      addTerminal(`Reply: ${userName}`, 'claude', prompt)
    }

    const handleOpenClaudeInitiative = (event) => {
      const { prompt } = event.detail

      onRequestOpen?.()

      // Expand terminal to full width when opening from initiative
      setWidth(FOCUS_MODE_WIDTH)

      addTerminal('My Initiative', 'claude', prompt)
    }

    const handleTerminalSendInput = (event) => {
      const { text } = event.detail
      if (text) {
        onRequestOpen?.()
        terminalRefs.current[activeTerminalId]?.sendInput(text)
      }
    }

    const handleOpenClaudeVoice = (event) => {
      const { prompt } = event.detail

      onRequestOpen?.()
      addTerminal('Voice', 'claude', prompt)
    }

    const handleTerminalMaximize = () => {
      setIsMaximized(true)
    }

    const handleTerminalNewTab = () => {
      onRequestOpen?.()
      addTerminal()
    }

    window.addEventListener('open-claude-task', handleOpenClaudeTask)
    window.addEventListener('open-claude-meeting', handleOpenClaudeMeeting)
    window.addEventListener('open-claude-slack', handleOpenClaudeSlack)
    window.addEventListener('open-claude-initiative', handleOpenClaudeInitiative)
    window.addEventListener('terminal-send-input', handleTerminalSendInput)
    window.addEventListener('open-claude-voice', handleOpenClaudeVoice)
    window.addEventListener('terminal-maximize', handleTerminalMaximize)
    window.addEventListener('terminal-new-tab', handleTerminalNewTab)
    return () => {
      window.removeEventListener('open-claude-task', handleOpenClaudeTask)
      window.removeEventListener('open-claude-meeting', handleOpenClaudeMeeting)
      window.removeEventListener('open-claude-slack', handleOpenClaudeSlack)
      window.removeEventListener('open-claude-initiative', handleOpenClaudeInitiative)
      window.removeEventListener('terminal-send-input', handleTerminalSendInput)
      window.removeEventListener('open-claude-voice', handleOpenClaudeVoice)
      window.removeEventListener('terminal-maximize', handleTerminalMaximize)
      window.removeEventListener('terminal-new-tab', handleTerminalNewTab)
    }
  }, [addTerminal, activeTerminalId, onRequestOpen])

  const closeTerminal = useCallback((id, e) => {
    e.stopPropagation()
    setTerminals(prev => {
      const newTerminals = prev.filter(t => t.id !== id)
      if (newTerminals.length === 0) {
        // If closing last terminal, close the panel
        onClose()
        return prev
      }
      // If closing active terminal, switch to another one
      if (id === activeTerminalId) {
        const idx = prev.findIndex(t => t.id === id)
        const newActiveIdx = idx > 0 ? idx - 1 : 0
        const newActive = newTerminals[newActiveIdx]
        if (newActive) {
          setActiveTerminalId(newActive.id)
        }
      }
      return newTerminals
    })
  }, [activeTerminalId, onClose])

  return (
    <div
      ref={panelRef}
      className={`terminal-panel ${isOpen ? 'open' : 'closed'}${isMaximized ? ' maximized' : ''}`}
      style={isMaximized ? undefined : { width: `${width}px` }}
      data-tour="terminal-panel"
    >
      {!isMaximized && <div className="terminal-resize-handle" onMouseDown={startResize} />}
      <div className="terminal-panel-header" data-tour="terminal-header">
        <div className="terminal-tabs">
          {terminals.map(term => (
            <div
              key={term.id}
              className={`terminal-tab ${term.id === activeTerminalId ? 'active' : ''}`}
              onClick={() => setActiveTerminalId(term.id)}
            >
              <TerminalIcon size={12} />
              <span className="terminal-tab-name">{term.name}</span>
              <button
                className="terminal-tab-close"
                onClick={(e) => closeTerminal(term.id, e)}
                title="Close terminal"
              >
                <X size={12} />
              </button>
            </div>
          ))}
          <button
            className="terminal-add-btn"
            onClick={() => addTerminal()}
            title="New terminal"
          >
            <Plus size={14} />
          </button>
        </div>
        <div className="terminal-header-actions" data-tour="terminal-actions">
          <DictationButton
            isListening={isListening}
            isSupported={isSupported}
            error={dictationError}
            onToggle={() => toggleListening((text) => {
              terminalRefs.current[activeTerminalId]?.sendInput(text)
            })}
          />
          {!isMaximized && (
            isFocusMode ? (
              <button className="terminal-collapse-btn" onClick={exitFocusMode} title="Exit focus mode">
                <PanelRightClose size={14} />
              </button>
            ) : (
              <button className="terminal-focus-btn" onClick={enterFocusMode} title="Focus mode">
                <PanelLeftClose size={14} />
              </button>
            )
          )}
          <button className="terminal-maximize-btn" onClick={toggleMaximize} title={isMaximized ? "Restore (Esc)" : "Maximize"} data-tour="terminal-maximize">
            {isMaximized ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
          <button className="terminal-close-btn" onClick={onClose} title="Close panel (Ctrl+`)" data-tour="terminal-close">
            <X size={16} />
          </button>
        </div>
      </div>
      <div className="terminal-panel-body">
        {terminals.map((term) => (
          <Terminal
            key={term.id}
            ref={el => { terminalRefs.current[term.id] = el }}
            id={term.id}
            isVisible={isOpen && term.id === activeTerminalId}
            startupCommand={term.startupCommand}
            initialPrompt={term.initialPrompt}
          />
        ))}
      </div>
    </div>
  )
}

export default TerminalPanel
