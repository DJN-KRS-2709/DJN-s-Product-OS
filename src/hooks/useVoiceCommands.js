import { useState, useRef, useCallback } from 'react'

const MAX_HISTORY = 10

export default function useVoiceCommands() {
  const [history, setHistory] = useState([])
  const [isProcessing, setIsProcessing] = useState(false)
  const [lastAction, setLastAction] = useState(null)
  const historyRef = useRef([])

  const processTranscript = useCallback(async (transcript, context) => {
    setIsProcessing(true)
    setLastAction(null)

    // Add user message to history
    const userMsg = { role: 'user', content: transcript }
    const updatedHistory = [...historyRef.current, userMsg].slice(-MAX_HISTORY)
    historyRef.current = updatedHistory
    setHistory(updatedHistory)

    try {
      const res = await fetch('/api/voice/process', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transcript,
          history: historyRef.current.slice(0, -1), // exclude current message
          context
        })
      })

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Request failed' }))
        const errorReply = err.error || 'Something went wrong'
        setIsProcessing(false)
        return { action: { type: 'none' }, reply: errorReply }
      }

      const data = await res.json()

      // Add assistant reply to history
      const assistantMsg = { role: 'assistant', content: data.reply || '' }
      const finalHistory = [...historyRef.current, assistantMsg].slice(-MAX_HISTORY)
      historyRef.current = finalHistory
      setHistory(finalHistory)
      setLastAction(data.action)
      setIsProcessing(false)

      return data
    } catch (e) {
      setIsProcessing(false)
      return { action: { type: 'none' }, reply: 'Failed to reach the server.' }
    }
  }, [])

  return { processTranscript, history, isProcessing, lastAction }
}
