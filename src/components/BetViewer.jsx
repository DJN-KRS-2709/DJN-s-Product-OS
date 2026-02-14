import { useState, useEffect } from 'react'
import { useParams } from 'react-router-dom'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { FileText, Edit3, Save, X, Lightbulb, Target, FileCheck, FlaskConical, BookOpen, History, BarChart3 } from 'lucide-react'
import matter from 'gray-matter'

// Auto-link Jira tickets (FTI-123, etc.)
const linkifyJiraTickets = (text) => {
  if (typeof text !== 'string') return text
  const jiraPattern = /\b([A-Z]+-\d+)\b/g
  const parts = []
  let lastIndex = 0
  let match

  while ((match = jiraPattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index))
    }
    parts.push(
      <a
        key={match.index}
        href={`https://spotify.atlassian.net/browse/${match[1]}`}
        target="_blank"
        rel="noopener noreferrer"
        className="jira-ticket-link"
      >
        {match[1]}
      </a>
    )
    lastIndex = match.index + match[0].length
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex))
  }

  return parts.length > 0 ? parts : text
}

// Custom markdown components to auto-link Jira tickets
const markdownComponents = {
  p: ({ children }) => <p>{processChildren(children)}</p>,
  li: ({ children }) => <li>{processChildren(children)}</li>,
  td: ({ children }) => <td>{processChildren(children)}</td>,
  strong: ({ children }) => <strong>{processChildren(children)}</strong>,
}

function processChildren(children) {
  return Array.isArray(children)
    ? children.map((child, i) => (typeof child === 'string' ? <span key={i}>{linkifyJiraTickets(child)}</span> : child))
    : typeof children === 'string' ? linkifyJiraTickets(children) : children
}

const BET_FILES = [
  { key: 'hypothesis', label: 'Hypothesis', icon: Lightbulb },
  { key: 'problem_frame', label: 'Problem Frame', icon: Target },
  { key: 'prd', label: 'PRD', icon: FileCheck },
  { key: 'evidence', label: 'Evidence', icon: FlaskConical },
  { key: 'status', label: 'Status', icon: BookOpen },
  { key: 'decision_log', label: 'Decision Log', icon: History },
  { key: 'success_metrics', label: 'Success Metrics', icon: BarChart3 }
]

function BetViewer({ refreshKey }) {
  const { domain, bet } = useParams()
  const [files, setFiles] = useState({})
  const [activeFile, setActiveFile] = useState('status')
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState(false)
  const [editContent, setEditContent] = useState('')
  const [saving, setSaving] = useState(false)
  const [goals, setGoals] = useState([])
  const [currentGoalId, setCurrentGoalId] = useState(null)
  const [resolvedBet, setResolvedBet] = useState(bet)

  const basePath = `/domains/${domain}/${resolvedBet}`

  useEffect(() => {
    resolveBetAndFetch()
    fetchGoals()
  }, [domain, bet])

  // Try the URL bet name first, then fall back to spaces-for-hyphens
  const resolveBetAndFetch = async () => {
    setLoading(true)
    const loadedFiles = await tryFetchBetFiles(bet)
    if (Object.keys(loadedFiles).length > 0) {
      setResolvedBet(bet)
      setFiles(loadedFiles)
      setLoading(false)
      return
    }
    // Try replacing hyphens with spaces (URL-friendly → filesystem)
    const altBet = bet.replace(/-/g, ' ')
    if (altBet !== bet) {
      const altFiles = await tryFetchBetFiles(altBet)
      if (Object.keys(altFiles).length > 0) {
        setResolvedBet(altBet)
        setFiles(altFiles)
        setLoading(false)
        return
      }
    }
    setResolvedBet(bet)
    setFiles(loadedFiles)
    setLoading(false)
  }

  const fetchGoals = async () => {
    try {
      const res = await fetch(`/api/domains/${domain}/goals`)
      const data = await res.json()
      setGoals(data.goals || [])
    } catch (error) {
      console.error('Failed to fetch goals:', error)
      setGoals([])
    }
  }

  useEffect(() => {
    if (!editing && refreshKey > 0) {
      resolveBetAndFetch()
    }
  }, [refreshKey])

  const tryFetchBetFiles = async (betName) => {
    const tryPath = `/domains/${domain}/${betName}`
    const loadedFiles = {}

    for (const file of BET_FILES) {
      try {
        const res = await fetch(`/api/file?path=${encodeURIComponent(`${tryPath}/${file.key}.md`)}`)
        if (res.ok) {
          const data = await res.json()
          loadedFiles[file.key] = data.content

          // Parse goal from status.md frontmatter
          if (file.key === 'status' && data.content) {
            try {
              const parsed = matter(data.content)
              if (parsed.data.goal) {
                setCurrentGoalId(parsed.data.goal)
              }
            } catch (e) {
              // Ignore parsing errors
            }
          }
        }
      } catch (error) {
        console.error(`Failed to fetch ${file.key}:`, error)
      }
    }

    return loadedFiles
  }

  const fetchBetFiles = async () => {
    setLoading(true)
    const loadedFiles = await tryFetchBetFiles(resolvedBet)
    setFiles(loadedFiles)
    setLoading(false)
  }

  const handleEdit = () => {
    setEditContent(files[activeFile] || '')
    setEditing(true)
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      await fetch('/api/file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: `${basePath}/${activeFile}.md`,
          content: editContent
        })
      })
      setFiles(prev => ({ ...prev, [activeFile]: editContent }))
      setEditing(false)
    } catch (error) {
      console.error('Failed to save:', error)
    } finally {
      setSaving(false)
    }
  }

  const handleCancel = () => {
    setEditing(false)
    setEditContent('')
  }

  const handleGoalChange = async (newGoalId) => {
    try {
      // Parse current status.md
      const statusContent = files.status || ''
      const parsed = matter(statusContent)

      // Update goal in frontmatter
      if (newGoalId) {
        parsed.data.goal = newGoalId
      } else {
        delete parsed.data.goal
      }

      // Rebuild the file
      const newContent = matter.stringify(parsed.content, parsed.data)

      // Save to server
      await fetch('/api/file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: `${basePath}/status.md`,
          content: newContent
        })
      })

      setCurrentGoalId(newGoalId)
      setFiles(prev => ({ ...prev, status: newContent }))
    } catch (error) {
      console.error('Failed to update goal:', error)
    }
  }

  const currentFileConfig = BET_FILES.find(f => f.key === activeFile)
  const CurrentIcon = currentFileConfig?.icon || FileText

  if (loading) {
    return (
      <>
        <header className="content-header">
          <h2>Loading...</h2>
        </header>
        <div className="content-body">
          <div className="empty-state">
            <p>Loading bet...</p>
          </div>
        </div>
      </>
    )
  }

  return (
    <>
      <header className="content-header">
        <div>
          <div className="breadcrumb">
            <span>{domain}</span>
            <span>/</span>
            <span>active_bets</span>
            <span>/</span>
            <Lightbulb size={14} />
            <span style={{ color: 'var(--text-primary)' }}>{bet}</span>
          </div>
          {goals.length > 0 && (
            <div className="bet-goal-selector">
              <Target size={14} />
              <select
                value={currentGoalId || ''}
                onChange={(e) => handleGoalChange(e.target.value || null)}
                className="goal-select"
              >
                <option value="">No goal linked</option>
                {goals.filter(g => g.status === 'active').map(goal => (
                  <option key={goal.id} value={goal.id}>{goal.title}</option>
                ))}
              </select>
            </div>
          )}
        </div>
        <div className="toolbar-actions">
          {editing ? (
            <>
              <button className="btn" onClick={handleCancel}>
                <X size={14} />
                Cancel
              </button>
              <button className="btn primary" onClick={handleSave} disabled={saving}>
                <Save size={14} />
                {saving ? 'Saving...' : 'Save'}
              </button>
            </>
          ) : (
            <button className="btn" onClick={handleEdit}>
              <Edit3 size={14} />
              Edit
            </button>
          )}
        </div>
      </header>
      <div className="content-body" style={{ padding: 0 }}>
        <div className="document-viewer">
          <div className="document-sidebar">
            <div className="document-sidebar-header">
              Bet Documents
            </div>
            <div className="document-list">
              {BET_FILES.map(file => {
                const Icon = file.icon
                const hasContent = files[file.key]
                return (
                  <div
                    key={file.key}
                    className={`document-list-item ${activeFile === file.key ? 'active' : ''}`}
                    onClick={() => {
                      if (editing) return
                      setActiveFile(file.key)
                    }}
                    style={{ opacity: hasContent ? 1 : 0.5 }}
                  >
                    <Icon size={16} />
                    {file.label}
                  </div>
                )
              })}
            </div>
          </div>
          <div className="document-content">
            <div className="document-toolbar">
              <div className="document-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <CurrentIcon size={18} />
                {currentFileConfig?.label}
              </div>
            </div>
            {editing ? (
              <div className="editor-container">
                <textarea
                  className="editor-textarea"
                  value={editContent}
                  onChange={(e) => setEditContent(e.target.value)}
                  spellCheck={false}
                />
              </div>
            ) : (
              <div className="document-body">
                {files[activeFile] ? (
                  <div className="markdown-content">
                    <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
                      {files[activeFile]}
                    </ReactMarkdown>
                  </div>
                ) : (
                  <div className="empty-state">
                    <CurrentIcon />
                    <h3>No {currentFileConfig?.label}</h3>
                    <p>This document hasn't been created yet</p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  )
}

export default BetViewer
