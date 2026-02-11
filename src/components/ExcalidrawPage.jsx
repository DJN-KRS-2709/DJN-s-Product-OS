import { useState, useEffect, useRef, useCallback, useMemo, lazy, Suspense } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Play, Pause, SkipBack, SkipForward, Trash2, ChevronLeft, ChevronRight, Download, Plus, GripVertical, Film, Loader2, X, Sparkles, Share2, Copy, Check, Link, ExternalLink, Code } from 'lucide-react'
import * as d3 from 'd3'
import { encode } from 'modern-gif'
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core'
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy, horizontalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useLocalDiagrams } from '../hooks/useLocalDiagrams'
import { useHandleLibrary } from '@excalidraw/excalidraw'
import { parseMermaidToExcalidraw } from '@excalidraw/mermaid-to-excalidraw'
import { convertToExcalidrawElements } from '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/index.css'

// Dynamically import Excalidraw to prevent issues (uses browser APIs)
const Excalidraw = lazy(() =>
  import('@excalidraw/excalidraw').then(mod => ({ default: mod.Excalidraw }))
)

const STORAGE_KEY = 'pm-os-excalidraw-animator-phases'
const generateId = () => `phase-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`

// Escape special XML characters
function escapeXml(str) {
  if (!str) return ''
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

// Parse transform to extract translate values
function parseTranslate(transformStr) {
  if (!transformStr) return { tx: 0, ty: 0 }
  let tx = 0, ty = 0
  const translateRegex = /translate\(\s*([+-]?[\d.]+)[\s,]+([+-]?[\d.]+)\s*\)/gi
  let match
  while ((match = translateRegex.exec(transformStr)) !== null) {
    tx += parseFloat(match[1]) || 0
    ty += parseFloat(match[2]) || 0
  }
  return { tx, ty }
}

// Parse SVG elements
function parseSVGElements(svgString) {
  const parser = new DOMParser()
  const doc = parser.parseFromString(svgString, 'image/svg+xml')
  const svg = doc.querySelector('svg')
  if (!svg) return { elements: [], viewBox: '0 0 800 600' }

  const viewBox = svg.getAttribute('viewBox') || '0 0 800 600'
  const elements = []

  function extractElements(node, transform = '') {
    const nodeTransform = node.getAttribute('transform') || ''
    const combinedTransform = `${transform} ${nodeTransform}`.trim()

    for (const child of node.children) {
      const tagName = child.tagName.toLowerCase()

      if (['g', 'svg'].includes(tagName)) {
        extractElements(child, combinedTransform)
        continue
      }

      const id = child.getAttribute('id') || child.getAttribute('data-id') || `auto-${elements.length}`
      const fill = child.getAttribute('fill') || 'none'
      const stroke = child.getAttribute('stroke') || 'none'
      const strokeWidth = child.getAttribute('stroke-width') || '1'
      const opacity = child.getAttribute('opacity') || '1'

      // Skip white background rectangles
      const isWhiteFill = fill === '#ffffff' || fill === 'white' || fill === '#fff'
      const hasNoStroke = !stroke || stroke === 'none' || stroke === 'transparent'
      if (tagName === 'rect' && isWhiteFill && hasNoStroke) continue

      if (tagName === 'text') {
        const x = parseFloat(child.getAttribute('x') || 0)
        const y = parseFloat(child.getAttribute('y') || 0)
        const { tx, ty } = parseTranslate(combinedTransform)
        const tspans = child.querySelectorAll('tspan')
        let textLines = []
        if (tspans.length > 0) {
          for (const tspan of tspans) {
            textLines.push({
              text: tspan.textContent || '',
              x: tspan.getAttribute('x'),
              y: tspan.getAttribute('y'),
              dy: tspan.getAttribute('dy')
            })
          }
        } else {
          textLines.push({ text: child.textContent || '', x: null, y: null, dy: null })
        }
        elements.push({
          id, type: 'text', textLines, x, y,
          actualX: x + tx, actualY: y + ty,
          fill,
          fontSize: child.getAttribute('font-size') || '16',
          fontFamily: child.getAttribute('font-family') || 'sans-serif',
          fontWeight: child.getAttribute('font-weight') || 'normal',
          textAnchor: child.getAttribute('text-anchor') || 'start',
          dominantBaseline: child.getAttribute('dominant-baseline') || 'auto',
          opacity: parseFloat(opacity),
          transform: combinedTransform
        })
        continue
      }

      let pathData = ''
      let cx = 0, cy = 0

      if (tagName === 'path') {
        pathData = child.getAttribute('d') || ''
      } else if (tagName === 'rect') {
        const rx = parseFloat(child.getAttribute('x') || 0)
        const ry = parseFloat(child.getAttribute('y') || 0)
        const w = parseFloat(child.getAttribute('width') || 0)
        const h = parseFloat(child.getAttribute('height') || 0)
        pathData = `M${rx},${ry}L${rx + w},${ry}L${rx + w},${ry + h}L${rx},${ry + h}Z`
        cx = rx + w / 2
        cy = ry + h / 2
      } else if (tagName === 'circle') {
        const ccx = parseFloat(child.getAttribute('cx') || 0)
        const ccy = parseFloat(child.getAttribute('cy') || 0)
        const r = parseFloat(child.getAttribute('r') || 0)
        pathData = `M${ccx - r},${ccy}A${r},${r} 0 1,0 ${ccx + r},${ccy}A${r},${r} 0 1,0 ${ccx - r},${ccy}Z`
        cx = ccx
        cy = ccy
      } else if (tagName === 'line') {
        const x1 = parseFloat(child.getAttribute('x1') || 0)
        const y1 = parseFloat(child.getAttribute('y1') || 0)
        const x2 = parseFloat(child.getAttribute('x2') || 0)
        const y2 = parseFloat(child.getAttribute('y2') || 0)
        pathData = `M${x1},${y1}L${x2},${y2}`
        cx = (x1 + x2) / 2
        cy = (y1 + y2) / 2
      }

      if (pathData) {
        const { tx, ty } = parseTranslate(combinedTransform)
        elements.push({
          id, type: tagName, pathData, fill, stroke, strokeWidth,
          opacity: parseFloat(opacity),
          transform: combinedTransform,
          cx: cx + tx, cy: cy + ty
        })
      }
    }
  }

  extractElements(svg)
  return { elements, viewBox }
}

function generateThumbnail(svgContent) {
  const parser = new DOMParser()
  const doc = parser.parseFromString(svgContent, 'image/svg+xml')
  const svg = doc.querySelector('svg')
  if (!svg) return ''
  svg.setAttribute('width', '100%')
  svg.setAttribute('height', '100%')
  return new XMLSerializer().serializeToString(svg)
}

function normalizePathData(pathData) {
  return pathData.replace(/\s+/g, ' ').trim().toLowerCase()
}

// Sortable tab item for diagram tabs
function SortableTabItem({ diagram, isActive, onSelect, onDelete, onRename, canDelete }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: diagram.id })
  const [isEditing, setIsEditing] = useState(false)
  const [editName, setEditName] = useState(diagram.name)
  const inputRef = useRef(null)

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  }

  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus()
      inputRef.current.select()
    }
  }, [isEditing])

  const handleDoubleClick = (e) => {
    e.stopPropagation()
    setIsEditing(true)
    setEditName(diagram.name)
  }

  const handleBlur = () => {
    setIsEditing(false)
    if (editName.trim() && editName !== diagram.name) {
      onRename(diagram.id, editName.trim())
    }
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') {
      handleBlur()
    } else if (e.key === 'Escape') {
      setIsEditing(false)
      setEditName(diagram.name)
    }
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`excalidraw-tab ${isActive ? 'active' : ''}`}
      onClick={() => !isEditing && onSelect(diagram.id)}
    >
      <div className="tab-drag-handle" {...attributes} {...listeners}>
        <GripVertical size={10} />
      </div>
      {isEditing ? (
        <input
          ref={inputRef}
          className="tab-name-input"
          value={editName}
          onChange={(e) => setEditName(e.target.value)}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          onClick={(e) => e.stopPropagation()}
        />
      ) : (
        <span className="tab-name" onDoubleClick={handleDoubleClick}>
          {diagram.name}
        </span>
      )}
      {canDelete && (
        <button
          className="tab-close"
          onClick={(e) => {
            e.stopPropagation()
            onDelete(diagram.id)
          }}
          title="Close diagram"
        >
          <X size={12} />
        </button>
      )}
    </div>
  )
}

// Sortable phase item
function SortablePhaseItem({ phase, index, isActive, onSelect, onDelete }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: phase.id })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`animator-phase-item ${isActive ? 'active' : ''}`}
      onClick={() => onSelect(index)}
    >
      <div className="phase-drag-handle" {...attributes} {...listeners}>
        <GripVertical size={12} />
      </div>
      <div className="phase-thumb" dangerouslySetInnerHTML={{ __html: phase.thumbnail }} />
      <span className="phase-number">{index + 1}</span>
      <button className="phase-delete" onClick={(e) => { e.stopPropagation(); onDelete(phase.id) }}>
        <Trash2 size={12} />
      </button>
    </div>
  )
}

// Wireframe-to-code toolbar button (rendered in Excalidraw's top-right UI)
function WireframeToCodeButton({ mode, hasSelection, onActivate, onConvert, onCancel }) {
  if (mode === 'generating') {
    return (
      <button className="w2c-toolbar-btn generating" disabled>
        <Loader2 className="spinner" size={14} />
        <span>Generating...</span>
      </button>
    )
  }
  if (mode === 'selecting') {
    return (
      <div className="w2c-toolbar-group">
        <button
          className={`w2c-toolbar-btn ${hasSelection ? 'convert' : ''}`}
          onClick={onConvert}
          disabled={!hasSelection}
          title={hasSelection ? 'Convert selected to code' : 'Select elements first'}
        >
          <Code size={14} />
          <span>{hasSelection ? 'Convert Selected' : 'Select elements...'}</span>
        </button>
        <button className="w2c-toolbar-btn cancel" onClick={onCancel}>
          <X size={12} />
        </button>
      </div>
    )
  }
  if (mode === 'results') return null
  return (
    <button className="w2c-toolbar-btn" onClick={onActivate} title="Convert wireframe to code">
      <Code size={14} />
      <span>Wireframe to Code</span>
    </button>
  )
}

function ExcalidrawPage() {
  const [theme, setTheme] = useState(() => {
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
  })
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [phases, setPhases] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      return saved ? JSON.parse(saved) : []
    } catch { return [] }
  })
  const [currentPhaseIndex, setCurrentPhaseIndex] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [isExporting, setIsExporting] = useState(false)
  const [phaseDuration, setPhaseDuration] = useState(1500)
  const [showExportMenu, setShowExportMenu] = useState(false)
  const [excalidrawAPI, setExcalidrawAPI] = useState(null)

  // Text-to-diagram state
  const [showTextToDiagram, setShowTextToDiagram] = useState(false)
  const [textPrompt, setTextPrompt] = useState('')
  const [isGenerating, setIsGenerating] = useState(false)
  const [generateError, setGenerateError] = useState(null)
  const [generatedMermaid, setGeneratedMermaid] = useState('')
  const [mermaidPreviewSvg, setMermaidPreviewSvg] = useState(null)
  const [conversationHistory, setConversationHistory] = useState([])
  const [previewElements, setPreviewElements] = useState(null)
  const [previewFiles, setPreviewFiles] = useState(null)
  const mermaidDebounceRef = useRef(null)

  // Bet-to-diagram state
  const [activeT2DTab, setActiveT2DTab] = useState('text') // 'text' | 'bet' | 'wireframe'
  const [availableBets, setAvailableBets] = useState([])

  // Wireframe-to-code state
  const [generatedHTML, setGeneratedHTML] = useState('')
  const [generatedCSS, setGeneratedCSS] = useState('')
  const [activeCodeTab, setActiveCodeTab] = useState('html') // 'html' | 'css'
  const [w2cError, setW2CError] = useState(null)
  const [codeCopied, setCodeCopied] = useState(false)
  const [w2cMode, setW2cMode] = useState('idle') // 'idle' | 'selecting' | 'generating' | 'results'
  const [w2cSketchImage, setW2cSketchImage] = useState(null) // base64 PNG of the original sketch
  const [w2cRefinePrompt, setW2cRefinePrompt] = useState('')
  const [w2cRefining, setW2cRefining] = useState(false)
  const [w2cHasSelection, setW2cHasSelection] = useState(false)
  const [selectedDomain, setSelectedDomain] = useState('')
  const [selectedBet, setSelectedBet] = useState('')
  const [selectedFiles, setSelectedFiles] = useState({
    hypothesis: true,
    prd: true,
    problem_frame: true,
    evidence: false,
    status: false
  })
  const [diagramType, setDiagramType] = useState('problem-solution')

  // Share dialog state
  const [showShareDialog, setShowShareDialog] = useState(false)
  const [isSharing, setIsSharing] = useState(false)
  const [shareUrl, setShareUrl] = useState(null)
  const [shareCopied, setShareCopied] = useState(false)

  // Shared diagram viewing state
  const [searchParams, setSearchParams] = useSearchParams()
  const sharedDiagramId = searchParams.get('id')
  const [sharedDiagram, setSharedDiagram] = useState(null)
  const [sharedDiagramLoading, setSharedDiagramLoading] = useState(false)
  const [sharedDiagramError, setSharedDiagramError] = useState(null)

  // Multi-diagram support with tabs
  const {
    isLoaded: isDraftLoaded,
    activeDiagramId,
    activeDiagram,
    orderedDiagrams,
    diagramCount,
    saveDiagramContent,
    createDiagram,
    switchDiagram,
    renameDiagram,
    deleteDiagram,
    reorderDiagrams,
  } = useLocalDiagrams()

  // Tab drag sensors
  const tabSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  const svgContainerRef = useRef(null)
  const animationRef = useRef(null)
  const startTimeRef = useRef(null)
  const isAnimatingRef = useRef(false)
  const exportMenuRef = useRef(null)

  const CANVAS_WIDTH = 400
  const CANVAS_HEIGHT = 300

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  // Save phases to localStorage
  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(phases)) } catch {}
  }, [phases])

  // Load shared diagram if URL has ?id= parameter
  useEffect(() => {
    if (!sharedDiagramId) {
      setSharedDiagram(null)
      return
    }

    setSharedDiagramLoading(true)
    setSharedDiagramError(null)

    fetch(`/api/diagrams/${sharedDiagramId}`)
      .then(res => {
        if (!res.ok) throw new Error('Diagram not found')
        return res.json()
      })
      .then(data => {
        setSharedDiagram(data)
      })
      .catch(err => {
        console.error('Failed to load shared diagram:', err)
        setSharedDiagramError(err.message)
      })
      .finally(() => {
        setSharedDiagramLoading(false)
      })
  }, [sharedDiagramId])

  // Load bets when text-to-diagram panel opens
  useEffect(() => {
    if (showTextToDiagram && activeT2DTab === 'bet' && availableBets.length === 0) {
      fetch('/api/bets')
        .then(res => res.json())
        .then(bets => setAvailableBets(bets))
        .catch(err => console.error('Failed to load bets:', err))
    }
  }, [showTextToDiagram, activeT2DTab, availableBets.length])

  // Handle Excalidraw changes - persist to localStorage + track selection
  const handleExcalidrawChange = useCallback((elements, appState, files) => {
    saveDiagramContent(elements, appState, files)
    const hasSelection = Object.keys(appState.selectedElementIds || {}).length > 0
    setW2cHasSelection(hasSelection)
  }, [saveDiagramContent])

  // Handle tab reordering
  const handleTabDragEnd = useCallback((event) => {
    const { active, over } = event
    if (over && active.id !== over.id) {
      const oldIndex = orderedDiagrams.findIndex(d => d.id === active.id)
      const newIndex = orderedDiagrams.findIndex(d => d.id === over.id)
      const newOrder = arrayMove(orderedDiagrams.map(d => d.id), oldIndex, newIndex)
      reorderDiagrams(newOrder)
    }
  }, [orderedDiagrams, reorderDiagrams])

  // Add current drawing as animation phase
  const addCurrentAsPhase = useCallback(async () => {
    if (!excalidrawAPI) return
    try {
      const elements = excalidrawAPI.getSceneElements()
      if (elements.length === 0) {
        alert('No elements to add. Draw something first!')
        return
      }
      // Export to SVG (standalone export in @excalidraw/excalidraw v0.18.x)
      const { exportToSvg } = await import('@excalidraw/excalidraw')
      const svg = await exportToSvg({
        elements,
        appState: { exportBackground: true },
        files: excalidrawAPI.getFiles(),
      })
      const svgString = new XMLSerializer().serializeToString(svg)
      const thumbnail = generateThumbnail(svgString)
      setPhases(prev => [...prev, {
        id: generateId(),
        label: `Phase ${prev.length + 1}`,
        svgContent: svgString,
        thumbnail
      }])
    } catch (err) {
      console.error('Failed to add phase:', err)
      alert('Failed to add phase: ' + err.message)
    }
  }, [excalidrawAPI])

  // Watch for theme changes
  useEffect(() => {
    const observer = new MutationObserver(() => {
      setTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light')
    })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => observer.disconnect()
  }, [])

  // Library persistence — save/load from server
  const libraryAdapter = useMemo(() => ({
    async load() {
      try {
        const res = await fetch('/api/excalidraw/library')
        if (!res.ok) return null
        const data = await res.json()
        return { libraryItems: data.libraryItems || [] }
      } catch {
        return null
      }
    },
    async save(libraryData) {
      try {
        await fetch('/api/excalidraw/library', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(libraryData),
        })
      } catch (err) {
        console.error('Failed to save library:', err)
      }
    },
  }), [])

  useHandleLibrary({
    excalidrawAPI,
    adapter: libraryAdapter,
  })

  // Close export menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target)) {
        setShowExportMenu(false)
      }
    }
    if (showExportMenu) {
      document.addEventListener('mousedown', handleClickOutside)
      return () => document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [showExportMenu])

  // Phase alignments (align to last phase)
  const phaseAlignments = useMemo(() => {
    if (phases.length === 0) return []
    const parsedPhases = phases.map(p => parseSVGElements(p.svgContent))
    const refIndex = phases.length - 1
    const refElements = parsedPhases[refIndex].elements

    const getFingerprint = (el) => el.type === 'text'
      ? `text:${el.textLines?.map(l => l.text).join('|') || ''}`
      : `path:${normalizePathData(el.pathData)}`

    const getCenter = (el) => el.type === 'text'
      ? { x: el.actualX ?? el.x, y: el.actualY ?? el.y }
      : { x: el.cx, y: el.cy }

    const refPositions = new Map()
    for (const el of refElements) {
      refPositions.set(getFingerprint(el), getCenter(el))
    }

    return parsedPhases.map((parsed, idx) => {
      if (idx === refIndex) return { offsetX: 0, offsetY: 0 }
      let totalDx = 0, totalDy = 0, count = 0
      for (const el of parsed.elements) {
        const refPos = refPositions.get(getFingerprint(el))
        if (refPos) {
          const elCenter = getCenter(el)
          totalDx += refPos.x - elCenter.x
          totalDy += refPos.y - elCenter.y
          count++
        }
      }
      return count > 0 ? { offsetX: totalDx / count, offsetY: totalDy / count } : { offsetX: 0, offsetY: 0 }
    })
  }, [phases])

  // Canvas transform
  const canvasTransform = useMemo(() => {
    if (phases.length === 0) return { scale: 1, offsetX: 0, offsetY: 0 }
    const lastPhase = phases[phases.length - 1]
    const { viewBox } = parseSVGElements(lastPhase.svgContent)
    const vbParts = viewBox.split(/\s+/).map(Number)
    const [vbMinX, vbMinY, vbWidth, vbHeight] = vbParts.length === 4 ? vbParts : [0, 0, 800, 600]
    const padding = 20
    const contentWidth = vbWidth + padding * 2
    const contentHeight = vbHeight + padding * 2
    const scale = Math.min(CANVAS_WIDTH / contentWidth, CANVAS_HEIGHT / contentHeight)
    const scaledWidth = contentWidth * scale
    const scaledHeight = contentHeight * scale
    return {
      scale,
      offsetX: (CANVAS_WIDTH - scaledWidth) / 2 - (vbMinX - padding) * scale,
      offsetY: (CANVAS_HEIGHT - scaledHeight) / 2 - (vbMinY - padding) * scale
    }
  }, [phases])

  // Computed values for bet selector
  const domains = useMemo(() => {
    const uniqueDomains = [...new Set(availableBets.map(b => b.domain))]
    return uniqueDomains.sort()
  }, [availableBets])

  const betsForDomain = useMemo(() => {
    if (!selectedDomain) return []
    return availableBets.filter(b => b.domain === selectedDomain)
  }, [availableBets, selectedDomain])

  // Handler to generate diagram from bet
  const handleGenerateFromBet = useCallback(async () => {
    if (!selectedDomain || !selectedBet) return

    setIsGenerating(true)
    setGenerateError(null)

    try {
      const response = await fetch('/api/excalidraw/bet-to-diagram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domain: selectedDomain,
          bet: selectedBet,
          files: Object.keys(selectedFiles).filter(k => selectedFiles[k]),
          diagramType
        })
      })

      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Generation failed')

      setGeneratedMermaid(data.mermaid)
      setConversationHistory([
        { role: 'user', content: `Generate ${diagramType.replace('-', ' ')} diagram from bet: ${selectedBet}` },
        { role: 'assistant', content: 'Generated diagram from bet documentation.' }
      ])

      // Convert to Excalidraw elements for preview
      const [{ parseMermaidToExcalidraw }, { convertToExcalidrawElements }] = await Promise.all([
        import('@excalidraw/mermaid-to-excalidraw'),
        import('@excalidraw/excalidraw')
      ])
      const { elements: skeletons, files } = await parseMermaidToExcalidraw(data.mermaid, { fontSize: 16 })
      const elements = convertToExcalidrawElements(skeletons)
      setPreviewElements(elements)
      setPreviewFiles(files)
    } catch (err) {
      console.error('Bet-to-diagram failed:', err)
      setGenerateError(err.message)
    } finally {
      setIsGenerating(false)
    }
  }, [selectedDomain, selectedBet, selectedFiles, diagramType])

  // Download generated code as HTML file
  const downloadGeneratedCode = useCallback(() => {
    const blob = new Blob([generatedHTML], { type: 'text/html' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'wireframe-generated.html'
    a.click()
    URL.revokeObjectURL(url)
  }, [generatedHTML])

  // Copy code to clipboard
  const copyGeneratedCode = useCallback(() => {
    navigator.clipboard.writeText(generatedHTML)
    setCodeCopied(true)
    setTimeout(() => setCodeCopied(false), 2000)
  }, [generatedHTML])

  // Handle wireframe-to-code from selected elements (toolbar flow)
  const handleWireframeToCode = useCallback(async () => {
    if (!excalidrawAPI) return
    const appState = excalidrawAPI.getAppState()
    const selectedIds = appState.selectedElementIds || {}
    if (Object.keys(selectedIds).length === 0) return

    setW2cMode('generating')
    setW2CError(null)

    try {
      const allElements = excalidrawAPI.getSceneElements()
      // Include directly selected elements + bound text elements (text inside shapes)
      // and frames containing selected elements
      const selectedIdSet = new Set(Object.keys(selectedIds))
      const selectedElements = allElements.filter(el =>
        selectedIdSet.has(el.id) ||
        (el.containerId && selectedIdSet.has(el.containerId)) ||
        (el.frameId && selectedIdSet.has(el.frameId))
      )
      if (selectedElements.length === 0) throw new Error('No elements selected')

      const { exportToBlob } = await import('@excalidraw/excalidraw')
      const blob = await exportToBlob({
        elements: selectedElements,
        appState: { exportBackground: true, viewBackgroundColor: '#ffffff' },
        files: excalidrawAPI.getFiles(),
        mimeType: 'image/png',
      })

      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onloadend = () => resolve(reader.result)
        reader.onerror = reject
        reader.readAsDataURL(blob)
      })

      setW2cSketchImage(base64)

      // Stream the response for progressive rendering
      setGeneratedHTML('')
      setW2cMode('results')

      const response = await fetch('/api/excalidraw/wireframe-to-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: base64 }),
      })

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}))
        throw new Error(errData.error || 'Generation failed')
      }

      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let streamedContent = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop()

        for (const line of lines) {
          const trimmed = line.trim()
          if (!trimmed || !trimmed.startsWith('data: ')) continue
          try {
            const data = JSON.parse(trimmed.slice(6))
            if (data.error) throw new Error(data.error)
            if (data.delta) {
              streamedContent += data.delta
              // Show raw streamed content in the code editor
              setGeneratedHTML(streamedContent)
            }
            if (data.done && data.html) {
              // Final parsed HTML replaces the raw stream
              setGeneratedHTML(data.html)
            }
          } catch (e) {
            if (e.message && !e.message.includes('JSON')) throw e
          }
        }
      }
    } catch (err) {
      console.error('Wireframe-to-code error:', err)
      setW2CError(err.message)
      setW2cMode('selecting')
    }
  }, [excalidrawAPI])

  // Refine generated code via follow-up prompt
  const handleW2cRefine = useCallback(async () => {
    if (!w2cRefinePrompt.trim() || !generatedHTML) return

    setW2cRefining(true)
    setW2CError(null)

    try {
      const response = await fetch('/api/excalidraw/wireframe-to-code/refine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentHtml: generatedHTML,
          prompt: w2cRefinePrompt.trim(),
          image: w2cSketchImage,
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Refinement failed')

      setGeneratedHTML(data.html)
      setW2cRefinePrompt('')
    } catch (err) {
      console.error('Wireframe refine error:', err)
      setW2CError(err.message)
    } finally {
      setW2cRefining(false)
    }
  }, [w2cRefinePrompt, generatedHTML, w2cSketchImage])

  // Add phase from clipboard
  const addPhaseFromClipboard = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText()
      if (text.includes('<svg') && text.includes('</svg>')) {
        const thumbnail = generateThumbnail(text)
        setPhases(prev => [...prev, { id: generateId(), label: `Phase ${prev.length + 1}`, svgContent: text, thumbnail }])
      } else {
        alert('No SVG found in clipboard. Select elements in Excalidraw and copy (Ctrl+C).')
      }
    } catch (err) {
      alert('Could not read clipboard. Make sure you have copied an SVG from Excalidraw.')
    }
  }, [])

  // Handle paste event
  useEffect(() => {
    const handlePaste = (e) => {
      if (!sidebarOpen) return
      const text = e.clipboardData?.getData('text/plain') || ''
      if (text.includes('<svg') && text.includes('</svg>')) {
        e.preventDefault()
        const thumbnail = generateThumbnail(text)
        setPhases(prev => [...prev, { id: generateId(), label: `Phase ${prev.length + 1}`, svgContent: text, thumbnail }])
      }
    }
    window.addEventListener('paste', handlePaste)
    return () => window.removeEventListener('paste', handlePaste)
  }, [sidebarOpen])

  const deletePhase = useCallback((id) => {
    setPhases(prev => {
      const newPhases = prev.filter(p => p.id !== id)
      if (currentPhaseIndex >= newPhases.length) setCurrentPhaseIndex(Math.max(0, newPhases.length - 1))
      return newPhases
    })
  }, [currentPhaseIndex])

  const handleDragEnd = useCallback((event) => {
    const { active, over } = event
    if (over && active.id !== over.id) {
      setPhases(prev => {
        const oldIndex = prev.findIndex(p => p.id === active.id)
        const newIndex = prev.findIndex(p => p.id === over.id)
        return arrayMove(prev, oldIndex, newIndex)
      })
    }
  }, [])

  // Render phase
  const renderPhase = useCallback((phaseIndex) => {
    if (!svgContainerRef.current || phaseIndex < 0 || phaseIndex >= phases.length) return
    const phase = phases[phaseIndex]
    const { elements } = parseSVGElements(phase.svgContent)
    const { scale, offsetX, offsetY } = canvasTransform
    const alignment = phaseAlignments[phaseIndex] || { offsetX: 0, offsetY: 0 }

    const container = d3.select(svgContainerRef.current)
    let svg = container.select('svg.preview-svg')
    if (svg.empty()) {
      container.selectAll('*').remove()
      svg = container.append('svg').attr('class', 'preview-svg')
    }
    svg.selectAll('*').remove()
    svg.attr('viewBox', `0 0 ${CANVAS_WIDTH} ${CANVAS_HEIGHT}`).attr('preserveAspectRatio', 'xMidYMid meet')

    const g = svg.append('g').attr('transform', `translate(${offsetX}, ${offsetY}) scale(${scale})`)
    const alignedGroup = g.append('g').attr('transform', `translate(${alignment.offsetX}, ${alignment.offsetY})`)

    for (const el of elements) {
      if (el.type === 'text') {
        const textEl = alignedGroup.append('text')
          .attr('x', el.x).attr('y', el.y).attr('fill', el.fill)
          .attr('font-size', el.fontSize).attr('font-family', el.fontFamily)
          .attr('font-weight', el.fontWeight).attr('text-anchor', el.textAnchor)
          .attr('dominant-baseline', el.dominantBaseline).attr('opacity', el.opacity)
        if (el.transform) textEl.attr('transform', el.transform)
        for (const line of el.textLines || []) {
          const tspan = textEl.append('tspan').text(line.text)
          if (line.x !== null) tspan.attr('x', line.x)
          if (line.y !== null) tspan.attr('y', line.y)
          if (line.dy !== null) tspan.attr('dy', line.dy)
        }
      } else {
        alignedGroup.append('path')
          .attr('d', el.pathData).attr('fill', el.fill).attr('stroke', el.stroke)
          .attr('stroke-width', el.strokeWidth).attr('opacity', el.opacity)
          .attr('transform', el.transform || '')
      }
    }
  }, [phases, canvasTransform, phaseAlignments])

  // Animate between phases
  const animateBetweenPhases = useCallback((fromIndex, toIndex, progress) => {
    if (!svgContainerRef.current || fromIndex < 0 || toIndex >= phases.length) return
    const { scale, offsetX, offsetY } = canvasTransform
    const fromAlignment = phaseAlignments[fromIndex] || { offsetX: 0, offsetY: 0 }
    const toAlignment = phaseAlignments[toIndex] || { offsetX: 0, offsetY: 0 }
    const fromParsed = parseSVGElements(phases[fromIndex].svgContent)
    const toParsed = parseSVGElements(phases[toIndex].svgContent)

    const container = d3.select(svgContainerRef.current)
    let svg = container.select('svg.preview-svg')
    if (svg.empty()) {
      container.selectAll('*').remove()
      svg = container.append('svg').attr('class', 'preview-svg')
    }
    svg.selectAll('*').remove()
    svg.attr('viewBox', `0 0 ${CANVAS_WIDTH} ${CANVAS_HEIGHT}`).attr('preserveAspectRatio', 'xMidYMid meet')

    const g = svg.append('g').attr('transform', `translate(${offsetX}, ${offsetY}) scale(${scale})`)
    const ease = d3.easeCubicInOut
    const easedProgress = ease(progress)

    const renderElements = (elements, alignment, opacity) => {
      const group = g.append('g').attr('transform', `translate(${alignment.offsetX}, ${alignment.offsetY})`)
      for (const el of elements) {
        if (el.type === 'text') {
          const textEl = group.append('text')
            .attr('x', el.x).attr('y', el.y).attr('fill', el.fill)
            .attr('font-size', el.fontSize).attr('font-family', el.fontFamily)
            .attr('font-weight', el.fontWeight).attr('text-anchor', el.textAnchor)
            .attr('dominant-baseline', el.dominantBaseline).attr('opacity', el.opacity * opacity)
          if (el.transform) textEl.attr('transform', el.transform)
          for (const line of el.textLines || []) {
            const tspan = textEl.append('tspan').text(line.text)
            if (line.x !== null) tspan.attr('x', line.x)
            if (line.y !== null) tspan.attr('y', line.y)
            if (line.dy !== null) tspan.attr('dy', line.dy)
          }
        } else {
          group.append('path')
            .attr('d', el.pathData).attr('fill', el.fill).attr('stroke', el.stroke)
            .attr('stroke-width', el.strokeWidth).attr('opacity', el.opacity * opacity)
            .attr('transform', el.transform || '')
        }
      }
    }

    renderElements(fromParsed.elements, fromAlignment, 1 - easedProgress)
    renderElements(toParsed.elements, toAlignment, easedProgress)
  }, [phases, canvasTransform, phaseAlignments])

  // Animation loop
  const runAnimation = useCallback(() => {
    if (!isPlaying || phases.length < 2) return
    isAnimatingRef.current = true

    const animate = (timestamp) => {
      if (!startTimeRef.current) startTimeRef.current = timestamp
      const elapsed = timestamp - startTimeRef.current
      const totalDuration = phaseDuration * (phases.length - 1)
      const overallProgress = Math.min(elapsed / totalDuration, 1)
      const transitionProgress = overallProgress * (phases.length - 1)
      const fromPhaseIdx = Math.min(Math.floor(transitionProgress), phases.length - 2)
      const localProgress = transitionProgress - fromPhaseIdx

      setCurrentPhaseIndex(fromPhaseIdx)

      if (localProgress > 0 && localProgress < 1) {
        animateBetweenPhases(fromPhaseIdx, fromPhaseIdx + 1, localProgress)
      } else if (localProgress >= 1) {
        renderPhase(fromPhaseIdx + 1)
      } else {
        renderPhase(fromPhaseIdx)
      }

      if (overallProgress < 1) {
        animationRef.current = requestAnimationFrame(animate)
      } else {
        isAnimatingRef.current = false
        setIsPlaying(false)
        setCurrentPhaseIndex(phases.length - 1)
        startTimeRef.current = null
      }
    }
    animationRef.current = requestAnimationFrame(animate)
  }, [isPlaying, phases, phaseDuration, animateBetweenPhases, renderPhase])

  useEffect(() => {
    if (isPlaying) runAnimation()
    return () => { if (animationRef.current) cancelAnimationFrame(animationRef.current) }
  }, [isPlaying, runAnimation])

  useEffect(() => {
    if (!isPlaying && !isAnimatingRef.current && phases.length > 0) renderPhase(currentPhaseIndex)
  }, [currentPhaseIndex, phases, isPlaying, renderPhase])

  const togglePlayback = () => {
    if (phases.length < 2) return
    if (isPlaying) {
      cancelAnimationFrame(animationRef.current)
      startTimeRef.current = null
      isAnimatingRef.current = false
    } else {
      setCurrentPhaseIndex(0)
    }
    setIsPlaying(!isPlaying)
  }

  // Export to HTML
  const exportToHTML = useCallback(() => {
    if (phases.length < 2) return
    const escapeSvg = (svg) => svg.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$/g, '\\$')
    const phasesData = phases.map(p => ({ label: p.label, svg: escapeSvg(p.svgContent) }))

    const html = `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><title>Diagram Animation</title>
<style>*{margin:0;padding:0;box-sizing:border-box}body{font-family:system-ui;background:#1a1a2e;color:#fff;min-height:100vh;display:flex;flex-direction:column}.container{flex:1;display:flex;flex-direction:column;max-width:1200px;margin:0 auto;padding:20px;width:100%}.canvas{flex:1;display:flex;align-items:center;justify-content:center;min-height:400px}.canvas svg{max-width:100%;max-height:100%}.controls{display:flex;align-items:center;gap:16px;padding:20px 0;justify-content:center}button{background:#6366f1;color:white;border:none;padding:12px 24px;border-radius:8px;cursor:pointer}button:hover{background:#4f46e5}button:disabled{background:#4b5563}</style></head>
<body><div class="container"><div class="canvas" id="canvas"></div>
<div class="controls"><button id="playBtn">▶ Play</button></div></div>
<script>
const phases=[${phasesData.map(p => `{svg:\`${p.svg}\`}`).join(',')}];
let current=0,playing=false,startTime=null;const canvas=document.getElementById('canvas'),playBtn=document.getElementById('playBtn');
function render(i){canvas.innerHTML=phases[i].svg}
function animate(ts){if(!startTime)startTime=ts;const p=Math.min((ts-startTime)/${phaseDuration * (phases.length - 1)},1);current=Math.min(Math.floor(p*(phases.length-1)),phases.length-2);render(current+(p>=1?1:0));if(p<1)requestAnimationFrame(animate);else{playing=false;playBtn.textContent='▶ Play';startTime=null}}
playBtn.onclick=()=>{if(playing)return;playing=true;current=0;playBtn.textContent='Playing...';requestAnimationFrame(animate)};
render(0);
<\/script></body></html>`

    const blob = new Blob([html], { type: 'text/html' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'diagram-animation.html'
    a.click()
    URL.revokeObjectURL(url)
  }, [phases, phaseDuration])

  // Helper to render SVG string to canvas
  const renderSVGToCanvas = (svgContent, ctx, width, height) => {
    return new Promise((resolve, reject) => {
      const img = new window.Image()
      img.onload = () => {
        ctx.clearRect(0, 0, width, height)
        ctx.drawImage(img, 0, 0)
        URL.revokeObjectURL(img.src)
        resolve()
      }
      img.onerror = () => {
        URL.revokeObjectURL(img.src)
        reject(new Error('Failed to load SVG'))
      }
      const blob = new Blob([svgContent], { type: 'image/svg+xml' })
      img.src = URL.createObjectURL(blob)
    })
  }

  // Build SVG string from parsed elements with proper escaping
  const buildSVGFrame = useCallback((width, height, fromIdx, toIdx, easedProgress) => {
    const { scale, offsetX, offsetY } = canvasTransform
    const fromAlignment = phaseAlignments[fromIdx] || { offsetX: 0, offsetY: 0 }
    const toAlignment = phaseAlignments[toIdx] || { offsetX: 0, offsetY: 0 }
    const fromParsed = parseSVGElements(phases[fromIdx].svgContent)
    const toParsed = parseSVGElements(phases[toIdx].svgContent)

    let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`
    svg += `<g transform="translate(${offsetX * 2}, ${offsetY * 2}) scale(${scale * 2})">`

    const renderElements = (elements, alignment, opacity) => {
      let s = `<g transform="translate(${alignment.offsetX}, ${alignment.offsetY})" opacity="${opacity}">`
      for (const el of elements) {
        if (el.type === 'text') {
          s += `<text x="${el.x}" y="${el.y}" fill="${escapeXml(el.fill)}" font-size="${el.fontSize}" font-family="${escapeXml(el.fontFamily)}" opacity="${el.opacity}"`
          if (el.transform) s += ` transform="${escapeXml(el.transform)}"`
          s += '>'
          for (const line of el.textLines || []) {
            s += `<tspan`
            if (line.x !== null) s += ` x="${line.x}"`
            if (line.y !== null) s += ` y="${line.y}"`
            if (line.dy !== null) s += ` dy="${line.dy}"`
            s += `>${escapeXml(line.text)}</tspan>`
          }
          s += '</text>'
        } else {
          s += `<path d="${escapeXml(el.pathData)}" fill="${escapeXml(el.fill)}" stroke="${escapeXml(el.stroke)}" stroke-width="${el.strokeWidth}" opacity="${el.opacity}"`
          if (el.transform) s += ` transform="${escapeXml(el.transform)}"`
          s += '/>'
        }
      }
      return s + '</g>'
    }

    svg += renderElements(fromParsed.elements, fromAlignment, 1 - easedProgress)
    svg += renderElements(toParsed.elements, toAlignment, easedProgress)
    svg += '</g></svg>'

    return svg
  }, [phases, canvasTransform, phaseAlignments])

  // Generate GIF blob with reconstructed SVG frames
  const generateGIF = useCallback(async () => {
    const width = 800, height = 600, fps = 30
    const frames = []
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')

    const totalFrames = Math.ceil((phaseDuration * (phases.length - 1)) / (1000 / fps))

    for (let frameIdx = 0; frameIdx <= totalFrames; frameIdx++) {
      const progress = frameIdx / totalFrames
      const transitionProgress = progress * (phases.length - 1)
      const fromIdx = Math.min(Math.floor(transitionProgress), phases.length - 2)
      const localProgress = transitionProgress - fromIdx
      const toIdx = fromIdx + 1

      const ease = (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
      const easedProgress = ease(localProgress)

      const svgContent = buildSVGFrame(width, height, fromIdx, toIdx, easedProgress)

      try {
        await renderSVGToCanvas(svgContent, ctx, width, height)
        frames.push({ imageData: ctx.getImageData(0, 0, width, height), delay: Math.round(1000 / fps) })
      } catch (e) {
        console.error('Frame render failed:', e, 'SVG sample:', svgContent.substring(0, 300))
        throw new Error(`Frame ${frameIdx} render failed: ${e.message}`)
      }
    }

    console.log('Encoding GIF with', frames.length, 'frames')
    const gif = await encode({ width, height, frames })
    return new Blob([gif], { type: 'image/gif' })
  }, [phases, phaseDuration, buildSVGFrame])

  // Export to GIF (download)
  const exportToGIF = useCallback(async () => {
    if (phases.length < 2 || isExporting) return
    setIsExporting(true)
    try {
      const blob = await generateGIF()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'diagram-animation.gif'
      a.click()
      URL.revokeObjectURL(url)
    } catch (error) {
      console.error('GIF export failed:', error)
      alert('GIF export failed: ' + (error?.message || error?.toString() || JSON.stringify(error)))
    } finally {
      setIsExporting(false)
    }
  }, [phases, isExporting, generateGIF])

  // Copy GIF to clipboard
  // Export to WebM with reconstructed SVG frames
  const exportToWebM = useCallback(async () => {
    if (phases.length < 2 || isExporting) return
    setIsExporting(true)
    try {
      const width = 800, height = 600, fps = 30
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')

      const stream = canvas.captureStream(fps)
      const mediaRecorder = new MediaRecorder(stream, { mimeType: 'video/webm; codecs=vp9' })
      const chunks = []

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data)
      }

      const recordingDone = new Promise((resolve) => {
        mediaRecorder.onstop = resolve
      })

      mediaRecorder.start()

      const totalDuration = phaseDuration * (phases.length - 1)
      const totalFrames = Math.ceil(totalDuration / (1000 / fps))

      for (let frameIdx = 0; frameIdx <= totalFrames; frameIdx++) {
        const progress = frameIdx / totalFrames
        const transitionProgress = progress * (phases.length - 1)
        const fromIdx = Math.min(Math.floor(transitionProgress), phases.length - 2)
        const localProgress = transitionProgress - fromIdx
        const toIdx = fromIdx + 1

        const ease = (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
        const easedProgress = ease(localProgress)

        const svgContent = buildSVGFrame(width, height, fromIdx, toIdx, easedProgress)
        await renderSVGToCanvas(svgContent, ctx, width, height)

        // Wait for frame timing
        await new Promise(r => setTimeout(r, 1000 / fps))
      }

      mediaRecorder.stop()
      await recordingDone

      const blob = new Blob(chunks, { type: 'video/webm' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'diagram-animation.webm'
      a.click()
      URL.revokeObjectURL(url)
    } catch (error) {
      console.error('WebM export failed:', error)
      alert('WebM export failed: ' + (error?.message || error?.toString() || JSON.stringify(error)))
    } finally {
      setIsExporting(false)
    }
  }, [phases, phaseDuration, isExporting, buildSVGFrame])

  // Loading state for local diagrams
  if (!isDraftLoaded && !sharedDiagramId) {
    return (
      <div className="excalidraw-page">
        <div className="excalidraw-loading">
          <Loader2 className="spinner" size={24} />
          <span>Loading editor...</span>
        </div>
      </div>
    )
  }

  // Loading/error state for shared diagrams
  if (sharedDiagramId && sharedDiagramLoading) {
    return (
      <div className="excalidraw-page">
        <div className="excalidraw-loading">
          <Loader2 className="spinner" size={24} />
          <span>Loading shared diagram...</span>
        </div>
      </div>
    )
  }

  if (sharedDiagramId && sharedDiagramError) {
    return (
      <div className="excalidraw-page">
        <div className="excalidraw-loading">
          <div className="shared-diagram-error">
            <h3>Diagram not found</h3>
            <p>This diagram may have been deleted or the link is invalid.</p>
            <button
              className="modal-btn primary"
              onClick={() => setSearchParams({})}
            >
              Go to Editor
            </button>
          </div>
        </div>
      </div>
    )
  }

  // Viewing a shared diagram
  if (sharedDiagramId && sharedDiagram) {
    return (
      <div className="excalidraw-page">
        <div className="shared-diagram-header">
          <div className="shared-diagram-info">
            <h3>{sharedDiagram.name}</h3>
            <span className="shared-diagram-meta">
              Shared by {sharedDiagram.createdBy} · {new Date(sharedDiagram.createdAt).toLocaleDateString()}
            </span>
          </div>
          <div className="shared-diagram-actions">
            <button
              className="modal-btn secondary"
              onClick={() => {
                navigator.clipboard.writeText(window.location.href)
                alert('Link copied to clipboard!')
              }}
            >
              <Copy size={14} />
              Copy Link
            </button>
            <button
              className="modal-btn primary"
              onClick={() => setSearchParams({})}
            >
              <ExternalLink size={14} />
              Open Editor
            </button>
          </div>
        </div>
        <div className="excalidraw-main">
          <Suspense fallback={
            <div className="excalidraw-loading">
              <Loader2 className="spinner" size={24} />
              <span>Loading Excalidraw...</span>
            </div>
          }>
            <Excalidraw
              initialData={{
                elements: sharedDiagram.elements,
                appState: { ...sharedDiagram.appState, viewModeEnabled: true },
                files: sharedDiagram.files,
              }}
              theme={theme}
              viewModeEnabled={true}
            />
          </Suspense>
        </div>
      </div>
    )
  }

  return (
    <div className="excalidraw-page">
      {/* Tab bar for multiple diagrams */}
      <div className="excalidraw-tab-bar">
        <DndContext sensors={tabSensors} collisionDetection={closestCenter} onDragEnd={handleTabDragEnd}>
          <SortableContext items={orderedDiagrams.map(d => d.id)} strategy={horizontalListSortingStrategy}>
            {orderedDiagrams.map((diagram) => (
              <SortableTabItem
                key={diagram.id}
                diagram={diagram}
                isActive={diagram.id === activeDiagramId}
                onSelect={switchDiagram}
                onDelete={deleteDiagram}
                onRename={renameDiagram}
                canDelete={diagramCount > 1}
              />
            ))}
          </SortableContext>
        </DndContext>
        <button
          className="excalidraw-tab-add"
          onClick={() => createDiagram()}
          title="New diagram"
        >
          <Plus size={14} />
        </button>
        <div className="excalidraw-tab-spacer" />
        <button
          className="excalidraw-toolbar-btn"
          onClick={() => setShowTextToDiagram(true)}
          title="Generate diagram from text"
        >
          <Sparkles size={14} />
          <span>Generate</span>
        </button>
        <button
          className={`excalidraw-toolbar-btn ${w2cMode === 'selecting' ? 'active' : ''} ${w2cMode === 'generating' ? 'generating' : ''}`}
          onClick={() => {
            if (w2cMode === 'idle') {
              setW2cMode('selecting')
            } else if (w2cMode === 'selecting') {
              if (w2cHasSelection) handleWireframeToCode()
            }
          }}
          disabled={w2cMode === 'generating'}
          title={w2cMode === 'selecting' ? (w2cHasSelection ? 'Convert selected elements to code' : 'Select elements on canvas first') : 'Convert wireframe to code'}
        >
          {w2cMode === 'generating' ? <Loader2 className="spinner" size={14} /> : <Code size={14} />}
          <span>{w2cMode === 'selecting' ? (w2cHasSelection ? 'Convert Selected' : 'Select elements...') : w2cMode === 'generating' ? 'Generating...' : 'Wireframe to Code'}</span>
          {w2cMode === 'selecting' && (
            <span
              className="w2c-cancel-x"
              onClick={(e) => { e.stopPropagation(); setW2cMode('idle'); setW2CError(null) }}
              title="Cancel"
            >
              <X size={12} />
            </span>
          )}
        </button>
        <button
          className="excalidraw-toolbar-btn"
          onClick={() => setShowShareDialog(true)}
          title="Share diagram"
        >
          <Share2 size={14} />
          <span>Share</span>
        </button>
      </div>

      <div className={`excalidraw-main ${sidebarOpen ? 'sidebar-open' : ''}`}>
        <Suspense fallback={
          <div className="excalidraw-loading">
            <Loader2 className="spinner" size={24} />
            <span>Loading Excalidraw...</span>
          </div>
        }>
          {activeDiagram && (
            <Excalidraw
              key={activeDiagramId}
              excalidrawAPI={(api) => setExcalidrawAPI(api)}
              initialData={{
                elements: activeDiagram.elements,
                appState: activeDiagram.appState,
                files: activeDiagram.files,
              }}
              onChange={handleExcalidrawChange}
              theme={theme}
              libraryReturnUrl={window.location.href}
              onLibraryChange={(items) => {
                // Handled by useHandleLibrary adapter, but log for debugging
                console.log(`Library updated: ${items.length} items`)
              }}
              UIOptions={{
                canvasActions: {
                  loadScene: true,
                  export: { saveFileToDisk: true },
                },
              }}
            />
          )}
        </Suspense>
      </div>

      {/* Sidebar toggle */}
      <button
        className={`animator-sidebar-toggle ${sidebarOpen ? 'open' : ''}`}
        onClick={() => setSidebarOpen(!sidebarOpen)}
        title={sidebarOpen ? 'Close animator' : 'Open animator panel'}
      >
        {sidebarOpen ? (
          <ChevronRight size={16} />
        ) : (
          <>
            <Film size={16} />
            <span className="toggle-label">Animate</span>
          </>
        )}
      </button>

      {/* Animator sidebar */}
      <div className={`excalidraw-animator-sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="animator-sidebar-content">
          <div className="animator-header">
            <h3>Animator</h3>
            <button className="add-phase-btn" onClick={addCurrentAsPhase} title="Capture current drawing as phase">
              <Plus size={14} /> Add Phase
            </button>
          </div>

          {/* Phase list */}
          <div className="animator-phases">
            {phases.length === 0 ? (
              <div className="no-phases">
                <p>No phases yet</p>
                <p className="hint">Draw something, then click "Add Phase" to capture it</p>
              </div>
            ) : (
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                <SortableContext items={phases.map(p => p.id)} strategy={verticalListSortingStrategy}>
                  {phases.map((phase, idx) => (
                    <SortablePhaseItem
                      key={phase.id}
                      phase={phase}
                      index={idx}
                      isActive={idx === currentPhaseIndex && !isPlaying}
                      onSelect={setCurrentPhaseIndex}
                      onDelete={deletePhase}
                    />
                  ))}
                </SortableContext>
              </DndContext>
            )}
          </div>

          {/* Preview */}
          {phases.length > 0 && (
            <div className="animator-preview" ref={svgContainerRef} />
          )}

          {/* Controls */}
          <div className="animator-mini-controls">
            <button onClick={() => setCurrentPhaseIndex(Math.max(0, currentPhaseIndex - 1))} disabled={isPlaying || currentPhaseIndex === 0}>
              <SkipBack size={14} />
            </button>
            <button onClick={togglePlayback} disabled={phases.length < 2} className="play-btn">
              {isPlaying ? <Pause size={16} /> : <Play size={16} />}
            </button>
            <button onClick={() => setCurrentPhaseIndex(Math.min(phases.length - 1, currentPhaseIndex + 1))} disabled={isPlaying || currentPhaseIndex >= phases.length - 1}>
              <SkipForward size={14} />
            </button>
            <div className="export-dropdown" ref={exportMenuRef}>
              <button
                onClick={() => setShowExportMenu(!showExportMenu)}
                disabled={phases.length < 2 || isExporting}
                title="Export animation"
              >
                {isExporting ? '...' : <Download size={14} />}
              </button>
              {showExportMenu && (
                <div className="export-menu">
                  <button onClick={() => { exportToHTML(); setShowExportMenu(false) }}>
                    HTML
                  </button>
                  <button onClick={() => { exportToGIF(); setShowExportMenu(false) }}>
                    GIF
                  </button>
                  <button onClick={() => { exportToWebM(); setShowExportMenu(false) }}>
                    WebM
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Text-to-Diagram Panel */}
      {showTextToDiagram && (
        <div className="text-to-diagram-panel">
          <div className="t2d-header">
            <div className="t2d-tabs">
              <button
                className={`t2d-tab ${activeT2DTab === 'text' ? 'active' : ''}`}
                onClick={() => setActiveT2DTab('text')}
              >
                Text to diagram <span className="t2d-badge">AI</span>
              </button>
              <button
                className={`t2d-tab ${activeT2DTab === 'bet' ? 'active' : ''}`}
                onClick={() => setActiveT2DTab('bet')}
              >
                From Bet <span className="t2d-badge">AI</span>
              </button>
            </div>
            <button
              className="t2d-close"
              onClick={() => {
                setShowTextToDiagram(false)
                setGeneratedMermaid('')
                setMermaidPreviewSvg(null)
                setConversationHistory([])
                setTextPrompt('')
                setPreviewElements(null)
                setPreviewFiles(null)
                setActiveT2DTab('text')
                setSelectedDomain('')
                setSelectedBet('')
              }}
            >
              <X size={18} />
            </button>
          </div>

          <div className="t2d-content">
            {/* Left: Bet selector or Mermaid code */}
            <div className="t2d-code-panel">
              {activeT2DTab === 'bet' ? (
                /* Bet selector UI */
                <div className="t2d-bet-selector">
                  <div className="form-group">
                    <label>Domain</label>
                    <select
                      value={selectedDomain}
                      onChange={(e) => {
                        setSelectedDomain(e.target.value)
                        setSelectedBet('')
                      }}
                    >
                      <option value="">Select domain...</option>
                      {domains.map(d => <option key={d} value={d}>{d}</option>)}
                    </select>
                  </div>

                  <div className="form-group">
                    <label>Bet</label>
                    <select
                      value={selectedBet}
                      onChange={(e) => setSelectedBet(e.target.value)}
                      disabled={!selectedDomain}
                    >
                      <option value="">Select bet...</option>
                      {betsForDomain.map(b => <option key={b.name} value={b.name}>{b.name}</option>)}
                    </select>
                  </div>

                  <div className="form-group">
                    <label>Include Files</label>
                    <div className="checkbox-group">
                      <label>
                        <input
                          type="checkbox"
                          checked={selectedFiles.hypothesis}
                          onChange={(e) => setSelectedFiles(prev => ({ ...prev, hypothesis: e.target.checked }))}
                        /> Hypothesis
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={selectedFiles.prd}
                          onChange={(e) => setSelectedFiles(prev => ({ ...prev, prd: e.target.checked }))}
                        /> PRD
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={selectedFiles.problem_frame}
                          onChange={(e) => setSelectedFiles(prev => ({ ...prev, problem_frame: e.target.checked }))}
                        /> Problem Frame
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={selectedFiles.evidence}
                          onChange={(e) => setSelectedFiles(prev => ({ ...prev, evidence: e.target.checked }))}
                        /> Evidence
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={selectedFiles.status}
                          onChange={(e) => setSelectedFiles(prev => ({ ...prev, status: e.target.checked }))}
                        /> Status
                      </label>
                    </div>
                  </div>

                  <div className="form-group">
                    <label>Diagram Type</label>
                    <select
                      value={diagramType}
                      onChange={(e) => setDiagramType(e.target.value)}
                    >
                      <option value="problem-solution">Problem/Solution Map</option>
                      <option value="user-flow">User Flow</option>
                      <option value="architecture">System Architecture</option>
                      <option value="stakeholder-map">Stakeholder Map</option>
                      <option value="timeline">Timeline/Phases</option>
                      <option value="decision-tree">Decision Tree</option>
                    </select>
                  </div>

                  <button
                    className="t2d-generate-bet-btn"
                    onClick={handleGenerateFromBet}
                    disabled={!selectedBet || isGenerating}
                  >
                    {isGenerating ? (
                      <>
                        <Loader2 className="spinner" size={16} />
                        Generating...
                      </>
                    ) : (
                      <>
                        <Sparkles size={16} />
                        Generate Diagram
                      </>
                    )}
                  </button>

                  {generateError && <div className="t2d-error">{generateError}</div>}

                  {generatedMermaid && (
                    <div className="t2d-mermaid-code">
                      <div className="t2d-code-header">
                        <span>Mermaid</span>
                      </div>
                      <textarea
                        className="t2d-code-editor"
                        value={generatedMermaid}
                        onChange={(e) => {
                          const newMermaid = e.target.value
                          setGeneratedMermaid(newMermaid)
                          if (mermaidDebounceRef.current) {
                            clearTimeout(mermaidDebounceRef.current)
                          }
                          mermaidDebounceRef.current = setTimeout(async () => {
                            try {
                              const { elements: skeletons, files } = await parseMermaidToExcalidraw(newMermaid, { fontSize: 16 })
                              const elements = convertToExcalidrawElements(skeletons)
                              setPreviewElements(elements)
                              setPreviewFiles(files)
                            } catch {
                              // Ignore parse errors while typing
                            }
                          }, 500)
                        }}
                        spellCheck={false}
                      />
                    </div>
                  )}
                </div>
              ) : (
                /* Text input UI */
                conversationHistory.length === 0 && !generatedMermaid ? (
                  <div className="t2d-empty-state">
                    <Sparkles size={32} />
                    <h3>Describe your diagram</h3>
                    <p>Tell me what you want to visualize and I'll generate a diagram for you.</p>
                  </div>
                ) : (
                  <>
                    <div className="t2d-conversation">
                      {conversationHistory.map((msg, idx) => (
                        <div key={idx} className={`t2d-message ${msg.role}`}>
                          {msg.role === 'user' ? (
                            <p>{msg.content}</p>
                          ) : (
                            <p>{msg.content}</p>
                          )}
                        </div>
                      ))}
                    </div>
                    {generatedMermaid && (
                      <div className="t2d-mermaid-code">
                        <div className="t2d-code-header">
                          <span>Mermaid</span>
                        </div>
                        <textarea
                          className="t2d-code-editor"
                          value={generatedMermaid}
                          onChange={(e) => {
                            const newMermaid = e.target.value
                            setGeneratedMermaid(newMermaid)
                            // Debounced re-render preview on edit
                            if (mermaidDebounceRef.current) {
                              clearTimeout(mermaidDebounceRef.current)
                            }
                            mermaidDebounceRef.current = setTimeout(async () => {
                              try {
                                const [{ parseMermaidToExcalidraw }, { convertToExcalidrawElements }] = await Promise.all([
                                  import('@excalidraw/mermaid-to-excalidraw'),
                                  import('@excalidraw/excalidraw')
                                ])
                                const { elements: skeletons, files } = await parseMermaidToExcalidraw(newMermaid, { fontSize: 16 })
                                const elements = convertToExcalidrawElements(skeletons)
                                setPreviewElements(elements)
                                setPreviewFiles(files)
                              } catch {
                                // Ignore parse errors while typing
                              }
                            }, 500)
                          }}
                          spellCheck={false}
                        />
                      </div>
                    )}
                  </>
                )
              )}
            </div>

            {/* Right: Preview */}
            <div className="t2d-preview-panel">
              {previewElements && previewElements.length > 0 ? (
                <Suspense fallback={<div className="t2d-preview-loading"><Loader2 className="spinner" size={24} /></div>}>
                  <Excalidraw
                    key={JSON.stringify(previewElements.map(e => e.id))}
                    initialData={{ elements: previewElements, files: previewFiles }}
                    viewModeEnabled={true}
                    theme={theme}
                    UIOptions={{ canvasActions: { export: false, loadScene: false } }}
                  />
                </Suspense>
              ) : (
                <div className="t2d-preview-empty">
                  <p>Preview will appear here</p>
                </div>
              )}
            </div>
          </div>

          {/* Input area - only show for text tab */}
          {activeT2DTab === 'text' && (
            <div className="t2d-input-area">
              <div className="t2d-input-container">
                <input
                  type="text"
                  className="t2d-input"
                  placeholder={generatedMermaid ? "Continue refining your diagram..." : "Describe the diagram you want to create..."}
                  value={textPrompt}
                  onChange={(e) => setTextPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && textPrompt.trim() && !isGenerating) {
                      e.preventDefault()
                      document.getElementById('t2d-generate-btn')?.click()
                    }
                  }}
                  disabled={isGenerating}
                />
                <button
                  id="t2d-generate-btn"
                  className="t2d-send-btn"
                  disabled={isGenerating || !textPrompt.trim()}
                  onClick={async () => {
                    if (!textPrompt.trim()) return
                    setIsGenerating(true)
                    setGenerateError(null)

                    // Add user message to history
                    const userMessage = { role: 'user', content: textPrompt }
                    setConversationHistory(prev => [...prev, userMessage])
                    const currentPrompt = textPrompt
                    setTextPrompt('')

                    try {
                      // Include conversation context for refinements
                      const fullPrompt = generatedMermaid
                        ? `Current Mermaid diagram:\n${generatedMermaid}\n\nUser request: ${currentPrompt}`
                        : currentPrompt

                      const response = await fetch('/api/excalidraw/text-to-diagram', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ prompt: fullPrompt }),
                      })
                      const data = await response.json()
                      if (!response.ok) throw new Error(data.error || 'Generation failed')

                      setGeneratedMermaid(data.mermaid)
                      setConversationHistory(prev => [...prev, { role: 'assistant', content: 'Generated diagram updated.' }])

<<<<<<< HEAD
                      // Parse and preview
                      const [{ parseMermaidToExcalidraw }, { convertToExcalidrawElements }] = await Promise.all([
                        import('@excalidraw/mermaid-to-excalidraw'),
                        import('@excalidraw/excalidraw')
                      ])
                      const { elements: skeletons, files } = await parseMermaidToExcalidraw(data.mermaid, { fontSize: 16 })
                      const elements = convertToExcalidrawElements(skeletons)
                      setPreviewElements(elements)
                      setPreviewFiles(files)
                    } catch (err) {
                      console.error('Text-to-diagram failed:', err)
                      setGenerateError(err.message)
                      setConversationHistory(prev => [...prev, { role: 'assistant', content: `Error: ${err.message}` }])
                    } finally {
                      setIsGenerating(false)
                    }
                  }}
                >
                  {isGenerating ? <Loader2 className="spinner" size={18} /> : <Sparkles size={18} />}
                </button>
              </div>
              {generateError && <div className="t2d-error">{generateError}</div>}
=======
                    // Parse and preview
                    const { elements: skeletons, files } = await parseMermaidToExcalidraw(data.mermaid, { fontSize: 16 })
                    const elements = convertToExcalidrawElements(skeletons)
                    setPreviewElements(elements)
                    setPreviewFiles(files)
                  } catch (err) {
                    console.error('Text-to-diagram failed:', err)
                    setGenerateError(err.message)
                    setConversationHistory(prev => [...prev, { role: 'assistant', content: `Error: ${err.message}` }])
                  } finally {
                    setIsGenerating(false)
                  }
                }}
              >
                {isGenerating ? <Loader2 className="spinner" size={18} /> : <Sparkles size={18} />}
              </button>
>>>>>>> 76635a8 (feat(okrs): add OKRs tab with key results, proxy metrics, and bet linking)
            </div>
          )}

          {/* Footer with Insert button */}
          <div className="t2d-footer">
            <button
              className="modal-btn primary"
              disabled={!previewElements || previewElements.length === 0}
              onClick={() => {
                if (excalidrawAPI && previewElements && previewElements.length > 0) {
                  const existingElements = excalidrawAPI.getSceneElements()
                  excalidrawAPI.updateScene({
                    elements: [...existingElements, ...previewElements]
                  })
                  if (previewFiles) {
                    excalidrawAPI.addFiles(Object.values(previewFiles))
                  }
                  // Close panel and reset
                  setShowTextToDiagram(false)
                  setGeneratedMermaid('')
                  setMermaidPreviewSvg(null)
                  setConversationHistory([])
                  setTextPrompt('')
                  setPreviewElements(null)
                  setPreviewFiles(null)
                  setActiveT2DTab('text')
                  setSelectedDomain('')
                  setSelectedBet('')
                }
              }}
            >
              Insert <ChevronRight size={16} />
            </button>
          </div>
        </div>
      )}

      {/* Wireframe-to-Code Results Panel */}
      {w2cMode === 'results' && generatedHTML && (
        <div className="w2c-results-panel">
          <div className="w2c-results-header">
            <div className="w2c-results-title">
              <Code size={18} />
              <span>Generated Code</span>
              <span className="t2d-badge">AI</span>
            </div>
            <button className="t2d-close" onClick={() => { setW2cMode('idle'); setGeneratedHTML(''); setW2cSketchImage(null) }}>
              <X size={18} />
            </button>
          </div>
          <div className="w2c-results-content">
            <div className="w2c-code-pane">
              <div className="w2c-code-pane-header"><span>HTML</span></div>
              <textarea className="w2c-code-editor" value={generatedHTML} readOnly spellCheck={false} />
              <div className="w2c-refine-bar">
                <input
                  type="text"
                  className="w2c-refine-input"
                  placeholder="Refine: &quot;make the sidebar darker&quot;, &quot;add a footer&quot;..."
                  value={w2cRefinePrompt}
                  onChange={(e) => setW2cRefinePrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && w2cRefinePrompt.trim() && !w2cRefining) {
                      e.preventDefault()
                      handleW2cRefine()
                    }
                  }}
                  disabled={w2cRefining}
                />
                <button
                  className="w2c-refine-btn"
                  onClick={handleW2cRefine}
                  disabled={!w2cRefinePrompt.trim() || w2cRefining}
                >
                  {w2cRefining ? <Loader2 className="spinner" size={16} /> : <Sparkles size={16} />}
                </button>
              </div>
              {w2cError && <div className="w2c-refine-error">{w2cError}</div>}
              <div className="w2c-actions">
                <button onClick={copyGeneratedCode}>{codeCopied ? <Check size={14} /> : <Copy size={14} />} {codeCopied ? 'Copied!' : 'Copy'}</button>
                <button onClick={downloadGeneratedCode}><Download size={14} /> Download</button>
                <button onClick={() => { setW2cMode('selecting'); setGeneratedHTML('') }}>Regenerate</button>
              </div>
            </div>
            <div className="w2c-preview-pane">
              {w2cSketchImage && (
                <div className="w2c-sketch-section">
                  <div className="w2c-preview-header"><span>Original Sketch</span></div>
                  <div className="w2c-sketch-image">
                    <img src={w2cSketchImage} alt="Original wireframe sketch" />
                  </div>
                </div>
              )}
              <div className="w2c-generated-section">
                <div className="w2c-preview-header"><span>Generated Preview</span></div>
                <iframe
                  className="w2c-preview-iframe"
                  srcDoc={generatedHTML}
                  sandbox="allow-scripts"
                  title="Preview"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Wireframe-to-Code Error Toast */}
      {w2cError && w2cMode === 'selecting' && (
        <div className="w2c-error-toast">
          <span>{w2cError}</span>
          <button onClick={() => setW2CError(null)} style={{ background: 'none', border: 'none', color: 'white', cursor: 'pointer', padding: '0 0 0 8px' }}>
            <X size={14} />
          </button>
        </div>
      )}

      {/* Share Dialog */}
      {showShareDialog && (
        <div className="excalidraw-modal-overlay" onClick={() => !isSharing && setShowShareDialog(false)}>
          <div className="excalidraw-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3><Share2 size={18} /> Share Diagram</h3>
              <button
                className="modal-close"
                onClick={() => {
                  setShowShareDialog(false)
                  setShareUrl(null)
                  setShareCopied(false)
                }}
                disabled={isSharing}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              {!shareUrl ? (
                <>
                  <p className="modal-description">
                    Create a shareable link to this diagram. Anyone with the link can view it.
                  </p>
                  <div className="share-diagram-info">
                    <strong>{activeDiagram?.name || 'Untitled'}</strong>
                    <span>{activeDiagram?.elements?.length || 0} elements</span>
                  </div>
                </>
              ) : (
                <>
                  <p className="modal-description">
                    Your diagram has been shared. Copy the link below:
                  </p>
                  <div className="share-url-container">
                    <input
                      type="text"
                      className="share-url-input"
                      value={shareUrl}
                      readOnly
                      onClick={(e) => e.target.select()}
                    />
                    <button
                      className="share-copy-btn"
                      onClick={() => {
                        navigator.clipboard.writeText(shareUrl)
                        setShareCopied(true)
                        setTimeout(() => setShareCopied(false), 2000)
                      }}
                    >
                      {shareCopied ? <Check size={16} /> : <Copy size={16} />}
                    </button>
                  </div>
                </>
              )}
            </div>
            <div className="modal-footer">
              {!shareUrl ? (
                <>
                  <button
                    className="modal-btn secondary"
                    onClick={() => setShowShareDialog(false)}
                    disabled={isSharing}
                  >
                    Cancel
                  </button>
                  <button
                    className="modal-btn primary"
                    onClick={async () => {
                      if (!activeDiagram) return
                      setIsSharing(true)
                      try {
                        const response = await fetch('/api/diagrams', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            name: activeDiagram.name,
                            elements: activeDiagram.elements,
                            appState: activeDiagram.appState,
                            files: activeDiagram.files,
                          }),
                        })
                        const data = await response.json()
                        if (!response.ok) throw new Error(data.error || 'Failed to share')
                        setShareUrl(`${window.location.origin}/diagrams?id=${data.id}`)
                      } catch (err) {
                        console.error('Share failed:', err)
                        alert('Failed to share diagram: ' + err.message)
                      } finally {
                        setIsSharing(false)
                      }
                    }}
                    disabled={isSharing}
                  >
                    {isSharing ? (
                      <>
                        <Loader2 className="spinner" size={14} />
                        Sharing...
                      </>
                    ) : (
                      <>
                        <Link size={14} />
                        Create Link
                      </>
                    )}
                  </button>
                </>
              ) : (
                <button
                  className="modal-btn primary"
                  onClick={() => {
                    setShowShareDialog(false)
                    setShareUrl(null)
                    setShareCopied(false)
                  }}
                >
                  Done
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default ExcalidrawPage
