import { useState, useEffect } from 'react'

function ExcalidrawPage() {
  const [theme, setTheme] = useState(() => {
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
  })

  // Watch for theme changes
  useEffect(() => {
    const observer = new MutationObserver(() => {
      setTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light')
    })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => observer.disconnect()
  }, [])

  // Build the Excalidraw URL with theme
  const excalidrawUrl = `https://excalidraw.com${theme === 'dark' ? '#theme=dark' : ''}`

  return (
    <div className="excalidraw-page">
      <iframe
        src={excalidrawUrl}
        title="Excalidraw"
        style={{
          width: '100%',
          height: '100%',
          border: 'none'
        }}
        allow="clipboard-read; clipboard-write"
      />
    </div>
  )
}

export default ExcalidrawPage
