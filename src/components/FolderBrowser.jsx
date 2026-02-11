import { useState, useEffect } from 'react'
import { useParams, useNavigate, useLocation } from 'react-router-dom'
import { Folder, FileText, FileCode, ChevronRight } from 'lucide-react'
import DomainHeader from './DomainHeader'

function FolderBrowser({ refreshKey }) {
  const { domain } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const [contents, setContents] = useState([])
  const [loading, setLoading] = useState(true)

  // Get the full path after /domain/:domain/
  const pathParts = location.pathname.split('/').filter(Boolean)
  const subPath = pathParts.slice(2).join('/')
  const fullPath = `/domains/${domain}${subPath ? '/' + subPath : ''}`

  useEffect(() => {
    fetchContents()
  }, [fullPath])

  useEffect(() => {
    if (refreshKey > 0) {
      fetchContents()
    }
  }, [refreshKey])

  const fetchContents = async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/folder?path=${encodeURIComponent(fullPath)}`)
      const data = await res.json()
      // Handle error responses (404, etc.) - data might be { error: '...' } instead of an array
      if (!Array.isArray(data)) {
        console.error('Failed to fetch folder:', data?.error || 'Unknown error')
        setContents([])
      } else {
        setContents(data)
      }
    } catch (error) {
      console.error('Failed to fetch folder:', error)
      setContents([])
    } finally {
      setLoading(false)
    }
  }

  const handleClick = (item) => {
    if (item.isDirectory) {
      navigate(`/domain/${domain}/${item.path.replace(`/domains/${domain}/`, '')}`)
    } else {
      navigate(`/document?path=${encodeURIComponent(item.path)}`)
    }
  }

  const breadcrumbs = ['domains', domain, ...subPath.split('/').filter(Boolean)]
  const isAtDomainRoot = !subPath

  return (
    <>
      <header className="content-header">
        <div>
          <div className="breadcrumb">
            {breadcrumbs.map((part, i) => (
              <span key={i}>
                {i > 0 && <ChevronRight size={14} style={{ margin: '0 4px' }} />}
                <span style={{ color: i === breadcrumbs.length - 1 ? 'var(--text-primary)' : undefined }}>
                  {part.replace(/^\d+_/, '')}
                </span>
              </span>
            ))}
          </div>
        </div>
      </header>
      <div className="content-body">
        {isAtDomainRoot && (
          <DomainHeader domain={domain} onNavigate={navigate} />
        )}
        {loading ? (
          <div className="empty-state">
            <p>Loading...</p>
          </div>
        ) : contents.length === 0 ? (
          <div className="empty-state">
            <Folder />
            <h3>Empty folder</h3>
            <p>No files or folders here</p>
          </div>
        ) : (
          <div className="folder-grid">
            {contents
              .sort((a, b) => {
                // Directories first, then alphabetically
                if (a.isDirectory && !b.isDirectory) return -1
                if (!a.isDirectory && b.isDirectory) return 1
                return a.name.localeCompare(b.name)
              })
              .map(item => {
                const isNotebook = item.name.endsWith('.ipynb')
                const icon = item.isDirectory ? <Folder /> : isNotebook ? <FileCode /> : <FileText />
                const displayName = item.name
                  .replace(/^\d+_/, '')
                  .replace('.md', '')
                  .replace('.ipynb', '')
                return (
                  <div
                    key={item.path}
                    className={`folder-item ${item.isDirectory ? '' : 'file'} ${isNotebook ? 'notebook' : ''}`}
                    onClick={() => handleClick(item)}
                  >
                    {icon}
                    <span className="folder-item-name">{displayName}</span>
                  </div>
                )
              })}
          </div>
        )}
      </div>
    </>
  )
}

export default FolderBrowser
