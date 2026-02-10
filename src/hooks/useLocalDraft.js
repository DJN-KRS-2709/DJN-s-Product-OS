/**
 * Simple local storage persistence for Excalidraw diagrams.
 */
import { useState, useEffect, useCallback } from 'react'

const STORAGE_KEY = 'pm-os-excalidraw-draft'

const defaultData = {
  elements: [],
  appState: {
    viewBackgroundColor: '#ffffff',
    theme: 'light',
  },
  files: {},
}

/**
 * Hook for persisting Excalidraw diagram data to localStorage.
 */
export function useLocalDraft() {
  const [data, setData] = useState(null)
  const [isLoaded, setIsLoaded] = useState(false)

  // Load from localStorage on mount
  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY)
      if (stored) {
        const parsed = JSON.parse(stored)
        setData(parsed)
      } else {
        setData(defaultData)
      }
    } catch {
      setData(defaultData)
    }
    setIsLoaded(true)
  }, [])

  // Save to localStorage - don't update state to avoid re-render loops
  const save = useCallback((newData) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(newData))
    } catch {
      // Storage full or unavailable
    }
  }, [])

  // Clear local draft
  const clear = useCallback(() => {
    setData(defaultData)
    try {
      localStorage.removeItem(STORAGE_KEY)
    } catch {
      // Ignore
    }
  }, [])

  return {
    data,
    isLoaded,
    save,
    clear,
  }
}
