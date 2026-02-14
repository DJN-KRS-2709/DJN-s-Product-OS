import { useState, useRef, useEffect, useCallback } from 'react'

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition

export default function useVoiceInput() {
  const [isListening, setIsListening] = useState(false)
  const [error, setError] = useState(null)
  const isListeningRef = useRef(false)
  const recognitionRef = useRef(null)
  const onTranscriptRef = useRef(null)
  const onInterimRef = useRef(null)

  const isSupported = !!SpeechRecognition

  const stopListening = useCallback(() => {
    isListeningRef.current = false
    setIsListening(false)
    if (recognitionRef.current) {
      recognitionRef.current.abort()
      recognitionRef.current = null
    }
  }, [])

  const startListening = useCallback((onTranscript, onInterim) => {
    if (!SpeechRecognition) return

    // Stop any existing session
    if (recognitionRef.current) {
      recognitionRef.current.abort()
      recognitionRef.current = null
    }

    onTranscriptRef.current = onTranscript
    onInterimRef.current = onInterim || null
    setError(null)

    const recognition = new SpeechRecognition()
    recognition.continuous = true
    recognition.interimResults = !!onInterim
    recognition.lang = 'en-US'
    recognitionRef.current = recognition

    recognition.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) {
          const text = event.results[i][0].transcript
          onInterimRef.current?.('')
          onTranscriptRef.current?.(text)
        } else if (onInterimRef.current) {
          const text = event.results[i][0].transcript
          onInterimRef.current(text)
        }
      }
    }

    recognition.onerror = (event) => {
      // Silent errors — don't stop listening
      if (event.error === 'no-speech' || event.error === 'aborted') return

      if (event.error === 'not-allowed') {
        const isElectron = !!window.electronAPI
        setError(isElectron
          ? 'Microphone blocked. Check System Settings > Privacy > Microphone.'
          : 'Microphone blocked. Allow access in your browser settings.')
      } else {
        setError(`Speech error: ${event.error}`)
      }
      stopListening()
    }

    recognition.onend = () => {
      // Auto-restart if user hasn't explicitly stopped (handles Chrome's silent timeout)
      if (isListeningRef.current) {
        try {
          recognition.start()
        } catch {
          // Already started or disposed — ignore
        }
      }
    }

    try {
      recognition.start()
      isListeningRef.current = true
      setIsListening(true)
    } catch (err) {
      setError(`Could not start: ${err.message}`)
    }
  }, [stopListening])

  const toggleListening = useCallback((onTranscript, onInterim) => {
    if (isListeningRef.current) {
      stopListening()
    } else {
      startListening(onTranscript, onInterim)
    }
  }, [startListening, stopListening])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.abort()
        recognitionRef.current = null
      }
    }
  }, [])

  return { isListening, isSupported, error, startListening, stopListening, toggleListening }
}
