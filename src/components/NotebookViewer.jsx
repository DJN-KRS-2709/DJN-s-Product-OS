import { useState, useEffect } from 'react'
import { FileCode, AlertCircle, Loader2, ChevronRight, ChevronDown } from 'lucide-react'
import ReactMarkdown from 'react-markdown'

function NotebookViewer({ notebookPath }) {
  const [notebook, setNotebook] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [collapsedCells, setCollapsedCells] = useState({})

  useEffect(() => {
    if (notebookPath) {
      fetchNotebook()
    }
  }, [notebookPath])

  const fetchNotebook = async () => {
    try {
      setLoading(true)
      setError(null)
      const response = await fetch(`/api/file?path=${encodeURIComponent(notebookPath)}`)
      if (!response.ok) {
        throw new Error(`Failed to fetch notebook: ${response.status}`)
      }
      const data = await response.json()
      if (!data.content) {
        throw new Error('No content in response')
      }
      const parsed = JSON.parse(data.content)
      if (!parsed.cells) {
        throw new Error('Invalid notebook format: no cells found')
      }
      setNotebook(parsed)
    } catch (e) {
      console.error('Notebook fetch error:', e)
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  const toggleCell = (index) => {
    setCollapsedCells(prev => ({
      ...prev,
      [index]: !prev[index]
    }))
  }

  const getCellSource = (cell) => {
    if (!cell.source) return ''
    return Array.isArray(cell.source) ? cell.source.join('') : cell.source
  }

  if (loading) {
    return (
      <div className="notebook-viewer">
        <div className="notebook-loading">
          <Loader2 className="spinner" size={24} />
          Loading notebook...
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="notebook-viewer">
        <div className="notebook-error">
          <AlertCircle size={20} />
          <span>{error}</span>
        </div>
      </div>
    )
  }

  if (!notebook || !notebook.cells) {
    return (
      <div className="notebook-viewer">
        <div className="notebook-empty">
          <FileCode size={48} />
          <p>No notebook data available</p>
        </div>
      </div>
    )
  }

  return (
    <div className="notebook-viewer">
      <div className="notebook-header">
        <FileCode size={20} />
        <h2>{notebookPath.split('/').pop()}</h2>
        <span className="notebook-cell-count">{notebook.cells.length} cells</span>
      </div>

      <div className="notebook-cells">
        {notebook.cells.map((cell, index) => (
          <div key={index} className={`notebook-cell ${cell.cell_type}`}>
            <div className="cell-header" onClick={() => toggleCell(index)}>
              {collapsedCells[index] ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
              <span className="cell-type-badge">{cell.cell_type}</span>
              <span className="cell-index">[{index + 1}]</span>
            </div>

            {!collapsedCells[index] && (
              <>
                <div className="cell-source">
                  {cell.cell_type === 'markdown' ? (
                    <div className="markdown-content">
                      <ReactMarkdown>{getCellSource(cell)}</ReactMarkdown>
                    </div>
                  ) : (
                    <pre><code>{getCellSource(cell)}</code></pre>
                  )}
                </div>

                {cell.outputs && cell.outputs.length > 0 && (
                  <div className="cell-outputs">
                    {cell.outputs.map((output, outIdx) => (
                      <CellOutput key={outIdx} output={output} />
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

function CellOutput({ output }) {
  if (output.output_type === 'stream') {
    const text = Array.isArray(output.text) ? output.text.join('') : output.text
    return <pre className="output-stream">{text}</pre>
  }

  if (output.output_type === 'execute_result' && output.data) {
    return (
      <div className="output-result">
        {output.data['text/html'] && (
          <div
            className="output-html"
            dangerouslySetInnerHTML={{
              __html: Array.isArray(output.data['text/html'])
                ? output.data['text/html'].join('')
                : output.data['text/html']
            }}
          />
        )}
        {!output.data['text/html'] && output.data['text/plain'] && (
          <pre className="output-text">
            {Array.isArray(output.data['text/plain'])
              ? output.data['text/plain'].join('')
              : output.data['text/plain']}
          </pre>
        )}
      </div>
    )
  }

  if (output.output_type === 'display_data' && output.data) {
    return (
      <div className="output-display">
        {output.data['image/png'] && (
          <img
            src={`data:image/png;base64,${output.data['image/png']}`}
            alt="Output"
            className="output-image"
          />
        )}
        {output.data['text/html'] && (
          <div
            className="output-html"
            dangerouslySetInnerHTML={{
              __html: Array.isArray(output.data['text/html'])
                ? output.data['text/html'].join('')
                : output.data['text/html']
            }}
          />
        )}
      </div>
    )
  }

  if (output.output_type === 'error') {
    const traceback = Array.isArray(output.traceback)
      ? output.traceback.join('\n')
      : `${output.ename}: ${output.evalue}`
    return <pre className="output-error">{traceback}</pre>
  }

  return null
}

export default NotebookViewer
