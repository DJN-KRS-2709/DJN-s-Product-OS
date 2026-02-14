import { useEffect, useRef, useState, forwardRef, useImperativeHandle } from 'react'
import { Terminal as XTerm } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'

const MAX_RECONNECT_DELAY = 30000 // 30 seconds max
const MAX_RECONNECT_ATTEMPTS = 10 // Stop after 10 failed attempts

const Terminal = forwardRef(function Terminal({ id, isVisible, startupCommand, initialPrompt }, ref) {
  const startupSentRef = useRef(false)
  const promptSentRef = useRef(false)
  const containerRef = useRef(null)
  const terminalRef = useRef(null)
  const fitAddonRef = useRef(null)
  const wsRef = useRef(null)
  const reconnectTimeoutRef = useRef(null)
  const reconnectAttemptsRef = useRef(0)
  const isConnectedRef = useRef(false)
  const hasReceivedDataRef = useRef(false)
  const pendingPromptRef = useRef(initialPrompt)
  const outputBufferRef = useRef('')
  const promptTimeoutRef = useRef(null)
  const [isLoading, setIsLoading] = useState(true)
  const [connectionError, setConnectionError] = useState(null)

  useImperativeHandle(ref, () => ({
    sendInput(text) {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'input', data: text }))
      }
    }
  }))

  // Initialize terminal and WebSocket once when first visible.
  // Uses terminalRef.current as the guard: null means needs init, set means already alive.
  // This works with React StrictMode (which does mount→unmount→remount in dev):
  //   - unmount cleanup nulls terminalRef → remount correctly re-initializes
  // And with tab switches (isVisible toggles):
  //   - no cleanup runs → terminalRef stays set → correctly skips re-init
  useEffect(() => {
    if (!containerRef.current || terminalRef.current || !isVisible) return

    const terminal = new XTerm({
      theme: {
        background: '#0d1117',
        foreground: '#e6edf3',
        cursor: '#58a6ff',
        cursorAccent: '#0d1117',
        selectionBackground: '#3392FF44',
        black: '#0d1117',
        red: '#f85149',
        green: '#3fb950',
        yellow: '#d29922',
        blue: '#58a6ff',
        magenta: '#a371f7',
        cyan: '#56d4dd',
        white: '#e6edf3',
        brightBlack: '#6e7681',
        brightRed: '#f85149',
        brightGreen: '#3fb950',
        brightYellow: '#d29922',
        brightBlue: '#58a6ff',
        brightMagenta: '#a371f7',
        brightCyan: '#56d4dd',
        brightWhite: '#ffffff'
      },
      fontFamily: "'JetBrains Mono', 'Menlo', 'Monaco', monospace",
      fontSize: 13,
      lineHeight: 1.2,
      cursorBlink: true,
      cursorStyle: 'bar',
      scrollback: 10000,
      allowProposedApi: true
    })

    const fitAddon = new FitAddon()
    terminal.loadAddon(fitAddon)
    fitAddonRef.current = fitAddon

    // Set ref immediately so WebSocket onmessage can write data
    // (xterm buffers writes before open() is called)
    terminalRef.current = terminal

    // Defer terminal.open() to next animation frame to ensure the container
    // has been painted with its final dimensions (it may have just transitioned
    // from display:none / width:0 to visible).
    requestAnimationFrame(() => {
      if (!containerRef.current) return
      terminal.open(containerRef.current)

      // Fit after xterm has rendered into the container
      const fitTerminal = () => {
        if (fitAddon && containerRef.current) {
          try { fitAddon.fit() } catch {}
        }
      }
      requestAnimationFrame(fitTerminal)
      setTimeout(fitTerminal, 100)
    })

    // Handle input - send to WebSocket
    terminal.onData((data) => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'input', data }))
      }
    })

    // Connect function
    const connect = () => {
      if (wsRef.current?.readyState === WebSocket.OPEN ||
          wsRef.current?.readyState === WebSocket.CONNECTING) {
        return
      }

      const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
      const ws = new WebSocket(`${wsProtocol}//${window.location.host}/terminal`)
      wsRef.current = ws

      ws.onopen = () => {
        isConnectedRef.current = true
        reconnectAttemptsRef.current = 0 // Reset on successful connection
        // Send initial resize
        if (fitAddonRef.current) {
          const dims = fitAddonRef.current.proposeDimensions()
          if (dims?.cols && dims?.rows) {
            ws.send(JSON.stringify({ type: 'resize', cols: dims.cols, rows: dims.rows }))
          }
        }
        // Send startup command if provided (only once)
        if (startupCommand && !startupSentRef.current) {
          startupSentRef.current = true
          // Small delay to let the shell initialize
          setTimeout(() => {
            ws.send(JSON.stringify({ type: 'input', data: startupCommand + '\n' }))

            // Set a fallback timeout to send the prompt if detection doesn't work
            if (pendingPromptRef.current && !promptSentRef.current) {
              promptTimeoutRef.current = setTimeout(() => {
                if (pendingPromptRef.current && !promptSentRef.current && wsRef.current?.readyState === WebSocket.OPEN) {
                  promptSentRef.current = true
                  const prompt = pendingPromptRef.current
                  pendingPromptRef.current = null
                  // Send prompt with double newline to ensure submission
                  wsRef.current.send(JSON.stringify({ type: 'input', data: prompt + '\n\n' }))
                }
              }, 1500) // Fallback after 1.5 seconds if detection patterns don't match
            }
          }, 500)
        }
      }

      ws.onmessage = (event) => {
        // Check if this is a JSON error message from the server
        try {
          if (event.data.startsWith('{')) {
            const msg = JSON.parse(event.data)
            if (msg.type === 'error' || msg.error) {
              const errorInfo = {
                type: msg.errorType || 'unknown',
                message: msg.error,
                hint: msg.hint,
                shell: msg.shell,
                cwd: msg.cwd
              }
              setConnectionError(errorInfo)

              // Display error in terminal with formatting
              if (terminalRef.current) {
                terminalRef.current.write('\r\n\x1b[31m━━━ Terminal Error ━━━\x1b[0m\r\n\r\n')
                terminalRef.current.write(`\x1b[31m${msg.error}\x1b[0m\r\n\r\n`)
                if (msg.hint) {
                  terminalRef.current.write(`\x1b[33mHint:\x1b[0m ${msg.hint}\r\n\r\n`)
                }
                if (msg.shell) {
                  terminalRef.current.write(`\x1b[90mShell: ${msg.shell}\x1b[0m\r\n`)
                }
                if (msg.cwd) {
                  terminalRef.current.write(`\x1b[90mDirectory: ${msg.cwd}\x1b[0m\r\n`)
                }
                terminalRef.current.write('\r\n\x1b[90mCheck /api/health/integrations for more diagnostics.\x1b[0m\r\n')
              }
              return
            }
          }
        } catch {
          // Not JSON, treat as terminal output
        }

        if (terminalRef.current) {
          terminalRef.current.write(event.data)
        }

        // Check if Claude is ready and we have a pending prompt
        if (pendingPromptRef.current && !promptSentRef.current) {
          // Accumulate output to detect Claude's ready state
          outputBufferRef.current += event.data
          // Keep buffer from growing too large
          if (outputBufferRef.current.length > 5000) {
            outputBufferRef.current = outputBufferRef.current.slice(-2000)
          }

          // Claude Code shows various patterns when ready for input
          // Check for common Claude CLI ready indicators
          const buffer = outputBufferRef.current
          const recentBuffer = buffer.slice(-200)
          const isClaudeReady = buffer.includes('Tips for getting started') ||
                               buffer.includes('What would you like to do?') ||
                               buffer.includes('How can I help') ||
                               buffer.includes('claude-code-guide') ||
                               recentBuffer.includes('╭') ||
                               recentBuffer.includes('│') ||
                               />\s*$/.test(recentBuffer) ||
                               /╭─/.test(recentBuffer) ||
                               /\$\s*$/.test(recentBuffer) ||
                               /❯\s*$/.test(recentBuffer)

          if (isClaudeReady) {
            promptSentRef.current = true
            const prompt = pendingPromptRef.current
            pendingPromptRef.current = null
            // Cancel the fallback timeout since we detected readiness
            if (promptTimeoutRef.current) {
              clearTimeout(promptTimeoutRef.current)
              promptTimeoutRef.current = null
            }
            // Small delay to ensure Claude is fully ready
            setTimeout(() => {
              if (wsRef.current?.readyState === WebSocket.OPEN) {
                // Send prompt with double newline to ensure submission
                wsRef.current.send(JSON.stringify({ type: 'input', data: prompt + '\n\n' }))
              }
            }, 100)
          }
        }
      }

      ws.onclose = () => {
        const wasConnected = isConnectedRef.current
        isConnectedRef.current = false

        // Don't reconnect if we have a terminal error (e.g., shell not found)
        if (connectionError) {
          return
        }

        if (terminalRef.current) {
          // Check if we've exceeded max reconnect attempts
          if (reconnectAttemptsRef.current >= MAX_RECONNECT_ATTEMPTS) {
            terminalRef.current.write('\r\n\x1b[31m━━━ Connection Failed ━━━\x1b[0m\r\n\r\n')
            terminalRef.current.write('\x1b[31mUnable to connect to terminal server after multiple attempts.\x1b[0m\r\n\r\n')
            terminalRef.current.write('\x1b[33mPossible causes:\x1b[0m\r\n')
            terminalRef.current.write('  • Server is not running (check if backend is started)\r\n')
            terminalRef.current.write('  • WebSocket connection blocked by firewall/proxy\r\n')
            terminalRef.current.write('  • Server crashed or restarted\r\n\r\n')
            terminalRef.current.write('\x1b[90mRefresh the page to try again.\x1b[0m\r\n')
            setConnectionError({ type: 'max_retries', message: 'Connection failed after multiple attempts' })
            return
          }

          // Only show message if we were previously connected
          if (wasConnected) {
            terminalRef.current.write('\r\n\x1b[33mConnection closed. Reconnecting...\x1b[0m\r\n')
          }
          // Exponential backoff for reconnection
          const delay = Math.min(1000 * Math.pow(2, reconnectAttemptsRef.current), MAX_RECONNECT_DELAY)
          reconnectAttemptsRef.current++
          reconnectTimeoutRef.current = setTimeout(connect, delay)
        }
      }

      ws.onerror = (error) => {
        // Only show error if we were previously connected
        if (isConnectedRef.current && terminalRef.current) {
          terminalRef.current.write('\r\n\x1b[31mConnection error. Attempting to reconnect...\x1b[0m\r\n')
        }
      }
    }

    // Initial connection
    connect()

    // No cleanup here — terminal persists across tab switches.
    // Cleanup is handled by the unmount-only effect below.
  }, [isVisible]) // eslint-disable-line react-hooks/exhaustive-deps

  // Cleanup on unmount only — not on tab switches
  useEffect(() => {
    return () => {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current)
      }
      if (promptTimeoutRef.current) {
        clearTimeout(promptTimeoutRef.current)
      }
      if (wsRef.current) {
        wsRef.current.close()
        wsRef.current = null
      }
      if (terminalRef.current) {
        terminalRef.current.dispose()
        terminalRef.current = null
      }
      fitAddonRef.current = null
    }
  }, [])

  // Handle resize when visible
  useEffect(() => {
    if (!isVisible) return

    const handleResize = () => {
      if (fitAddonRef.current && terminalRef.current) {
        fitAddonRef.current.fit()
        const dims = fitAddonRef.current.proposeDimensions()
        if (dims?.cols && dims?.rows && wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'resize', cols: dims.cols, rows: dims.rows }))
        }
      }
    }

    const resizeObserver = new ResizeObserver(handleResize)
    if (containerRef.current) {
      resizeObserver.observe(containerRef.current)
    }

    window.addEventListener('resize', handleResize)

    // Fit immediately when becoming visible, then again after a short delay
    // to ensure the container has its final dimensions
    requestAnimationFrame(handleResize)
    const delayedFit = setTimeout(handleResize, 50)

    return () => {
      resizeObserver.disconnect()
      window.removeEventListener('resize', handleResize)
      clearTimeout(delayedFit)
    }
  }, [isVisible])

  // Focus terminal when becoming visible
  useEffect(() => {
    if (isVisible && terminalRef.current) {
      requestAnimationFrame(() => {
        terminalRef.current.focus()
      })
    }
  }, [isVisible])

  return (
    <div
      ref={containerRef}
      className="terminal-instance"
      style={{
        display: isVisible ? 'block' : 'none'
      }}
    />
  )
})

export default Terminal
