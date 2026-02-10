/**
 * Hook for managing multiple Excalidraw diagrams in localStorage.
 * Supports tabs with create, switch, rename, and delete operations.
 */
import { useState, useEffect, useCallback, useRef } from 'react'

const STORAGE_KEY = 'pm-os-excalidraw-diagrams'

const generateId = () => `diagram-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`

const createNewDiagram = (name = 'Untitled') => ({
  id: generateId(),
  name,
  elements: [],
  appState: {
    viewBackgroundColor: '#ffffff',
    theme: 'light',
  },
  files: {},
  updatedAt: Date.now(),
})

const defaultState = {
  diagrams: {},
  activeDiagramId: null,
  diagramOrder: [], // Track order for tabs
}

/**
 * Hook for managing multiple Excalidraw diagrams with localStorage persistence.
 */
export function useLocalDiagrams() {
  const [state, setState] = useState(null)
  const [isLoaded, setIsLoaded] = useState(false)
  const saveTimeoutRef = useRef(null)

  // Load from localStorage on mount
  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY)
      if (stored) {
        const parsed = JSON.parse(stored)
        // Ensure we have at least one diagram
        if (!parsed.activeDiagramId || !parsed.diagrams[parsed.activeDiagramId]) {
          const newDiagram = createNewDiagram()
          parsed.diagrams = { [newDiagram.id]: newDiagram }
          parsed.activeDiagramId = newDiagram.id
          parsed.diagramOrder = [newDiagram.id]
        }
        // Ensure diagramOrder exists and is valid
        if (!parsed.diagramOrder || !Array.isArray(parsed.diagramOrder)) {
          parsed.diagramOrder = Object.keys(parsed.diagrams)
        }
        setState(parsed)
      } else {
        // Create initial diagram
        const newDiagram = createNewDiagram()
        setState({
          diagrams: { [newDiagram.id]: newDiagram },
          activeDiagramId: newDiagram.id,
          diagramOrder: [newDiagram.id],
        })
      }
    } catch {
      const newDiagram = createNewDiagram()
      setState({
        diagrams: { [newDiagram.id]: newDiagram },
        activeDiagramId: newDiagram.id,
        diagramOrder: [newDiagram.id],
      })
    }
    setIsLoaded(true)
  }, [])

  // Debounced save to localStorage
  const saveToStorage = useCallback((newState) => {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current)
    }
    saveTimeoutRef.current = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(newState))
      } catch {
        // Storage full or unavailable
        console.warn('Failed to save diagrams to localStorage')
      }
    }, 300)
  }, [])

  // Track current state in ref for saving without re-renders
  const stateRef = useRef(state)
  useEffect(() => {
    stateRef.current = state
  }, [state])

  // Save diagram content (called on Excalidraw onChange)
  // IMPORTANT: Don't update React state here to avoid infinite re-render loops
  // Only save to localStorage - state is updated on tab switch/create/delete
  const saveDiagramContent = useCallback((elements, appState, files) => {
    const currentState = stateRef.current
    if (!currentState || !currentState.activeDiagramId) return

    const newState = {
      ...currentState,
      diagrams: {
        ...currentState.diagrams,
        [currentState.activeDiagramId]: {
          ...currentState.diagrams[currentState.activeDiagramId],
          elements,
          appState: {
            viewBackgroundColor: appState.viewBackgroundColor,
            scrollX: appState.scrollX,
            scrollY: appState.scrollY,
            zoom: appState.zoom,
            theme: appState.theme,
          },
          files,
          updatedAt: Date.now(),
        },
      },
    }
    // Update ref for next save
    stateRef.current = newState
    // Only save to localStorage, don't trigger React re-render
    saveToStorage(newState)
  }, [saveToStorage])

  // Create a new diagram
  const createDiagram = useCallback((name = 'Untitled') => {
    const newDiagram = createNewDiagram(name)
    setState(prev => {
      const newState = {
        ...prev,
        diagrams: {
          ...prev.diagrams,
          [newDiagram.id]: newDiagram,
        },
        activeDiagramId: newDiagram.id,
        diagramOrder: [...prev.diagramOrder, newDiagram.id],
      }
      saveToStorage(newState)
      return newState
    })
    return newDiagram.id
  }, [saveToStorage])

  // Switch to a different diagram
  const switchDiagram = useCallback((diagramId) => {
    setState(prev => {
      if (!prev.diagrams[diagramId]) return prev
      const newState = {
        ...prev,
        activeDiagramId: diagramId,
      }
      saveToStorage(newState)
      return newState
    })
  }, [saveToStorage])

  // Rename a diagram
  const renameDiagram = useCallback((diagramId, newName) => {
    setState(prev => {
      if (!prev.diagrams[diagramId]) return prev
      const newState = {
        ...prev,
        diagrams: {
          ...prev.diagrams,
          [diagramId]: {
            ...prev.diagrams[diagramId],
            name: newName,
            updatedAt: Date.now(),
          },
        },
      }
      saveToStorage(newState)
      return newState
    })
  }, [saveToStorage])

  // Delete a diagram
  const deleteDiagram = useCallback((diagramId) => {
    setState(prev => {
      const diagramIds = prev.diagramOrder.filter(id => id !== diagramId)

      // Don't delete the last diagram
      if (diagramIds.length === 0) {
        return prev
      }

      const newDiagrams = { ...prev.diagrams }
      delete newDiagrams[diagramId]

      // If deleting active diagram, switch to another
      let newActiveId = prev.activeDiagramId
      if (prev.activeDiagramId === diagramId) {
        const currentIndex = prev.diagramOrder.indexOf(diagramId)
        // Try to switch to previous, otherwise next
        newActiveId = diagramIds[Math.max(0, currentIndex - 1)]
      }

      const newState = {
        ...prev,
        diagrams: newDiagrams,
        activeDiagramId: newActiveId,
        diagramOrder: diagramIds,
      }
      saveToStorage(newState)
      return newState
    })
  }, [saveToStorage])

  // Reorder diagrams (for drag-and-drop)
  const reorderDiagrams = useCallback((newOrder) => {
    setState(prev => {
      const newState = {
        ...prev,
        diagramOrder: newOrder,
      }
      saveToStorage(newState)
      return newState
    })
  }, [saveToStorage])

  // Get the active diagram data
  const activeDiagram = state?.diagrams[state?.activeDiagramId] || null

  // Get ordered list of diagrams for tabs
  const orderedDiagrams = state?.diagramOrder
    .map(id => state.diagrams[id])
    .filter(Boolean) || []

  return {
    // State
    isLoaded,
    activeDiagramId: state?.activeDiagramId,
    activeDiagram,
    diagrams: state?.diagrams || {},
    orderedDiagrams,
    diagramCount: state?.diagramOrder.length || 0,

    // Actions
    saveDiagramContent,
    createDiagram,
    switchDiagram,
    renameDiagram,
    deleteDiagram,
    reorderDiagrams,
  }
}
