import { useState, useEffect } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Edit3, Save, X, FileText, FileCode } from 'lucide-react'
import NotebookViewer from './NotebookViewer'

function DocumentViewer({ basePath, refreshKey }) {
  const { file } = useParams()
  const [searchParams] = useSearchParams()
  const pathFromQuery = searchParams.get('path')

  const [content, setContent] = useState('')
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState(false)
  const [editContent, setEditContent] = useState('')
  const [saving, setSaving] = useState(false)
  const [filePath, setFilePath] = useState('')

  useEffect(() => {
    const path = pathFromQuery || (basePath && file ? `${basePath}/${file}.md` : null)
    if (path) {
      setFilePath(path)
      fetchDocument(path)
    }
  }, [file, basePath, pathFromQuery])

  useEffect(() => {
    if (!editing && refreshKey > 0 && filePath) {
      fetchDocument(filePath)
    }
  }, [refreshKey])

  const fetchDocument = async (path) => {
    setLoading(true)
    try {
      const res = await fetch(`/api/file?path=${encodeURIComponent(path)}`)
      const data = await res.json()
      setContent(data.content)
    } catch (error) {
      console.error('Failed to fetch document:', error)
      setContent('# Error\n\nFailed to load document.')
    } finally {
      setLoading(false)
    }
  }

  const handleEdit = () => {
    setEditContent(content)
    setEditing(true)
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      await fetch('/api/file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: filePath, content: editContent })
      })
      setContent(editContent)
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

  const fileName = filePath.split('/').pop()?.replace('.md', '').replace('.ipynb', '') || 'Document'
  const isNotebook = filePath.endsWith('.ipynb')

  if (loading) {
    return (
      <>
        <header className="content-header">
          <h2>Loading...</h2>
        </header>
        <div className="content-body">
          <div className="empty-state">
            <p>Loading document...</p>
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
            {isNotebook ? <FileCode size={16} /> : <FileText size={16} />}
            <span>{filePath}</span>
          </div>
          <h2 style={{ marginTop: 4 }}>{fileName.replace(/_/g, ' ')}</h2>
        </div>
        {!isNotebook && (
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
        )}
      </header>
      <div className="content-body" style={{ padding: isNotebook ? 24 : 0 }}>
        {isNotebook ? (
          <NotebookViewer notebookPath={filePath} />
        ) : editing ? (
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
            <div className="markdown-content">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {content}
              </ReactMarkdown>
            </div>
          </div>
        )}
      </div>
    </>
  )
}

export default DocumentViewer
