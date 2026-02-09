import { useState, useEffect, useCallback } from 'react'

const DISMISSED_VERSION_KEY = 'pm-os-dismissed-update-version'
const CHECK_INTERVAL_MS = 60 * 60 * 1000 // 1 hour

function UpdateBanner() {
  const [updateInfo, setUpdateInfo] = useState(null)
  const [dismissed, setDismissed] = useState(false)

  const checkForUpdates = useCallback(async () => {
    try {
      const res = await fetch('/api/version-check')
      const data = await res.json()

      if (data.updateAvailable && data.latestVersion) {
        // Check if user already dismissed this version
        const dismissedVersion = localStorage.getItem(DISMISSED_VERSION_KEY)
        if (dismissedVersion === data.latestVersion) {
          return
        }
        setUpdateInfo(data)
      } else {
        // Clear update info if no update available (version may have been installed)
        setUpdateInfo(null)
      }
    } catch (error) {
      console.error('Failed to check for updates:', error)
    }
  }, [])

  useEffect(() => {
    // Check on mount
    checkForUpdates()

    // Check every hour
    const interval = setInterval(checkForUpdates, CHECK_INTERVAL_MS)

    return () => clearInterval(interval)
  }, [checkForUpdates])

  const handleDismiss = () => {
    if (updateInfo?.latestVersion) {
      localStorage.setItem(DISMISSED_VERSION_KEY, updateInfo.latestVersion)
    }
    setDismissed(true)
  }

  const handleDownload = () => {
    if (updateInfo?.downloadUrl) {
      window.open(updateInfo.downloadUrl, '_blank')
    }
  }

  if (!updateInfo || dismissed) {
    return null
  }

  return (
    <div className="update-banner">
      <div className="update-banner-content">
        <span className="update-banner-icon">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10"/>
            <line x1="12" y1="16" x2="12" y2="12"/>
            <line x1="12" y1="8" x2="12.01" y2="8"/>
          </svg>
        </span>
        <span className="update-banner-text">
          <strong>Update available:</strong> PM OS v{updateInfo.latestVersion}
          {updateInfo.releaseNotes && <span className="update-banner-notes"> — {updateInfo.releaseNotes}</span>}
        </span>
      </div>
      <div className="update-banner-actions">
        <a className="update-banner-link" href="https://snow.spotify.net/s/pm-os" target="_blank" rel="noopener noreferrer">
          Release notes
        </a>
        {updateInfo.downloadUrl && (
          <button className="update-banner-download" onClick={handleDownload}>
            Download
          </button>
        )}
        <button className="update-banner-dismiss" onClick={handleDismiss}>
          Dismiss
        </button>
      </div>
    </div>
  )
}

export default UpdateBanner
