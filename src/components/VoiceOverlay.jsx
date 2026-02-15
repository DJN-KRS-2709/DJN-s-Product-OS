import { useState, useEffect, useRef, useCallback } from 'react'
import { useLocation } from 'react-router-dom'
import { X, Mic, MicOff, User, Bot } from 'lucide-react'
import useVoiceInput from '../hooks/useVoiceInput'
import useVoiceCommands from '../hooks/useVoiceCommands'

const MAX_ENTRIES = 30
const DEBOUNCE_MS = 1500 // Wait 1.5s after last fragment before processing

function VoiceOverlay({ isOpen, onClose, onNavigate, onToggleTerminal, onOpenTerminal, structure, currentUser }) {
  const [entries, setEntries] = useState([])
  const [interim, setInterim] = useState('')
  const [position, setPosition] = useState(null) // null = default CSS position
  const scrollRef = useRef(null)
  const overlayRef = useRef(null)
  const dragRef = useRef({ dragging: false, startX: 0, startY: 0, startLeft: 0, startTop: 0 })
  const location = useLocation()
  const { isListening, isSupported, error, startListening, stopListening } = useVoiceInput()
  const { processTranscript, isProcessing } = useVoiceCommands()

  // Debounce state for accumulating speech fragments
  const pendingTextRef = useRef('')
  const debounceTimerRef = useRef(null)

  // Drag handlers — hold 200ms before drag activates
  const holdTimerRef = useRef(null)

  const handlePointerDown = useCallback((e) => {
    if (e.target.closest('button')) return
    const el = overlayRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const info = { startX: e.clientX, startY: e.clientY, startLeft: rect.left, startTop: rect.top, pointerId: e.pointerId }
    dragRef.current = { dragging: false, held: false, ...info }
    holdTimerRef.current = setTimeout(() => {
      dragRef.current.held = true
      dragRef.current.dragging = true
      if (!position) {
        setPosition({ left: info.startLeft, top: info.startTop })
      }
      el.setPointerCapture(info.pointerId)
    }, 200)
  }, [position])

  const handlePointerMove = useCallback((e) => {
    const d = dragRef.current
    if (!d.dragging) return
    const dx = e.clientX - d.startX
    const dy = e.clientY - d.startY
    setPosition({ left: d.startLeft + dx, top: d.startTop + dy })
  }, [])

  const handlePointerUp = useCallback(() => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current)
      holdTimerRef.current = null
    }
    dragRef.current.dragging = false
    dragRef.current.held = false
  }, [])

  const addEntry = useCallback((type, text) => {
    setEntries(prev => [...prev, { type, text, id: Date.now() + Math.random() }].slice(-MAX_ENTRIES))
  }, [])

  // Extract the current domain from URL (e.g. /domain/booking → "booking")
  const getCurrentDomain = useCallback(() => {
    const match = location.pathname.match(/^\/domain\/([^/]+)/)
    return match ? match[1] : null
  }, [location.pathname])

  const processAccumulated = useCallback(async (fullText) => {
    const trimmed = fullText.trim()
    if (!trimmed) return

    addEntry('user', trimmed)

    const domains = (structure?.domains || []).map(d => ({
      name: d.name,
      bets: (d.activeBets || []).map(b => ({ name: b.name, path: `/domain/${d.name}/bet/${b.name.replace(/ /g, '-')}` })),
      goals: (d.goals || []).map(g => typeof g === 'string' ? g : g.name || g.title || '')
    }))

    // Fetch tasks summary for context
    let tasksSummary = ''
    try {
      const tasksRes = await fetch('/api/tasks')
      if (tasksRes.ok) {
        const tasksData = await tasksRes.json()
        if (tasksData.content) {
          tasksSummary = tasksData.content.slice(0, 2000)
        }
      }
    } catch { /* ignore */ }

    const context = {
      currentPage: location.pathname,
      currentDomain: getCurrentDomain(),
      domains,
      tasks: tasksSummary,
      user: currentUser
    }

    const result = await processTranscript(trimmed, context)

    if (result?.reply) {
      addEntry('assistant', result.reply)
    }

    if (result?.action) {
      const { type, path, text, prompt, filter, mode } = result.action
      if (type === 'navigate' && path) {
        onNavigate(path)
      } else if (type === 'open-terminal') {
        onOpenTerminal()
      } else if (type === 'close-terminal') {
        onToggleTerminal()
      } else if (type === 'maximize-terminal') {
        onOpenTerminal()
        window.dispatchEvent(new CustomEvent('terminal-maximize'))
      } else if (type === 'new-terminal') {
        onOpenTerminal()
        window.dispatchEvent(new CustomEvent('terminal-new-tab'))
      } else if (type === 'terminal-input' && text) {
        onOpenTerminal()
        setTimeout(() => {
          window.dispatchEvent(new CustomEvent('terminal-send-input', { detail: { text: text + '\r' } }))
        }, 100)
      } else if (type === 'claude' && prompt) {
        window.dispatchEvent(new CustomEvent('open-claude-voice', { detail: { prompt } }))
      } else if (type === 'calendar-prev') {
        window.dispatchEvent(new CustomEvent('voice-calendar', { detail: { direction: 'prev' } }))
      } else if (type === 'calendar-next') {
        window.dispatchEvent(new CustomEvent('voice-calendar', { detail: { direction: 'next' } }))
      } else if (type === 'calendar-today') {
        window.dispatchEvent(new CustomEvent('voice-calendar', { detail: { direction: 'today' } }))
      } else if (type === 'tasks-filter') {
        window.dispatchEvent(new CustomEvent('voice-tasks', { detail: { action: 'filter', filter } }))
      } else if (type === 'tasks-edit') {
        window.dispatchEvent(new CustomEvent('voice-tasks', { detail: { action: 'edit' } }))
      } else if (type === 'tasks-save') {
        window.dispatchEvent(new CustomEvent('voice-tasks', { detail: { action: 'save' } }))
      } else if (type === 'tasks-cancel') {
        window.dispatchEvent(new CustomEvent('voice-tasks', { detail: { action: 'cancel' } }))
      } else if (type === 'theme') {
        window.dispatchEvent(new CustomEvent('voice-theme', { detail: { mode } }))
      }
    }
  }, [addEntry, processTranscript, structure, location.pathname, getCurrentDomain, currentUser, onNavigate, onToggleTerminal, onOpenTerminal])

  const handleTranscript = useCallback((text) => {
    const trimmed = text.trim()
    if (!trimmed) return

    // Accumulate fragments with debounce
    pendingTextRef.current = (pendingTextRef.current + ' ' + trimmed).trim()

    // Clear existing timer
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current)
    }

    // Set new timer — process after pause in speech
    debounceTimerRef.current = setTimeout(() => {
      const accumulated = pendingTextRef.current
      pendingTextRef.current = ''
      debounceTimerRef.current = null
      processAccumulated(accumulated)
    }, DEBOUNCE_MS)
  }, [processAccumulated])

  const handleInterim = useCallback((text) => {
    // Show accumulated + current interim
    const accumulated = pendingTextRef.current
    const full = accumulated ? accumulated + ' ' + text : text
    setInterim(full)
  }, [])

  // Auto-start listening when opened, stop when closed
  useEffect(() => {
    if (isOpen && isSupported) {
      startListening(handleTranscript, handleInterim)
      setPosition(null) // Reset to centered position on reopen
    } else {
      stopListening()
      setInterim('')
      // Flush any pending text
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current)
        debounceTimerRef.current = null
      }
      pendingTextRef.current = ''
    }
  }, [isOpen]) // eslint-disable-line react-hooks/exhaustive-deps

  // Cleanup debounce on unmount
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current)
      }
    }
  }, [])

  // Auto-scroll transcript
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [entries, interim, isProcessing])

  const toggleMic = useCallback(() => {
    if (isListening) {
      stopListening()
    } else {
      startListening(handleTranscript, handleInterim)
    }
  }, [isListening, stopListening, startListening, handleTranscript, handleInterim])

  if (!isOpen) return null

  return (
    <div
      className="voice-overlay"
      ref={overlayRef}
      style={position ? { left: position.left, top: position.top, bottom: 'auto', transform: 'none' } : undefined}
    >
      <div
        className="voice-overlay-header"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        style={{ cursor: 'grab' }}
      >
        <button
          className={`voice-overlay-mic ${isListening ? 'listening' : ''}`}
          onClick={toggleMic}
          title={isListening ? 'Stop listening' : 'Start listening'}
        >
          {isListening ? <MicOff size={16} /> : <Mic size={16} />}
        </button>
        <span className="voice-overlay-title">Voice</span>
        <button className="voice-overlay-close" onClick={onClose} title="Close (Ctrl+Shift+V)">
          <X size={16} />
        </button>
      </div>

      <div className="voice-overlay-transcript" ref={scrollRef}>
        {entries.length === 0 && !interim && !isProcessing && (
          <div className="voice-overlay-empty">
            {error || (isListening ? 'Listening... try saying something' : 'Click the mic to start')}
          </div>
        )}
        {entries.map(entry => (
          <div key={entry.id} className={`voice-entry voice-entry-${entry.type}`}>
            <span className="voice-entry-icon">
              {entry.type === 'user' ? <User size={14} /> : <Bot size={14} />}
            </span>
            <span className="voice-entry-text">{entry.text}</span>
          </div>
        ))}
        {interim && (
          <div className="voice-entry voice-entry-interim">
            <span className="voice-entry-icon"><User size={14} /></span>
            <span className="voice-entry-text">{interim}</span>
          </div>
        )}
        {isProcessing && (
          <div className="voice-entry voice-entry-processing">
            <span className="voice-entry-icon"><Bot size={14} /></span>
            <span className="voice-processing-dot" />
          </div>
        )}
      </div>

      <div className="voice-overlay-hints">
        Try: "go to tasks" &middot; "what are my bets?" &middot; "run ls in terminal"
      </div>
    </div>
  )
}

export default VoiceOverlay
