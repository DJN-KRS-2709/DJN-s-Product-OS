import { useState, useEffect, useRef } from 'react'

const POLL_INTERVAL = 2000 // 2 seconds

function GoogleSignIn({ onSuccess, onFallback }) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const pollRef = useRef(null)

  // Check for SSO error/success in URL params on mount
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const ssoError = params.get('sso_error')
    const ssoSuccess = params.get('sso_success')

    if (ssoError) {
      setError(`Sign-in failed: ${ssoError}`)
      // Clean up URL
      window.history.replaceState({}, '', window.location.pathname)
    }

    if (ssoSuccess) {
      // Session cookie was set by the callback, check status
      window.history.replaceState({}, '', window.location.pathname)
      checkSession()
    }

    return () => {
      if (pollRef.current) clearInterval(pollRef.current)
    }
  }, [])

  const checkSession = async () => {
    try {
      const res = await fetch('/api/auth/sso/status', { credentials: 'include' })
      const data = await res.json()
      if (data.authenticated && data.user) {
        onSuccess(data.user)
      }
    } catch (e) {
      console.error('Session check failed:', e)
    }
  }

  const handleSignIn = async () => {
    setLoading(true)
    setError(null)

    try {
      const isElectron = !!window.electronAPI?.isElectron
      const url = `/api/auth/sso/google${isElectron ? '?electron=true' : ''}`
      const res = await fetch(url)
      const data = await res.json()

      if (!res.ok) {
        throw new Error(data.error || 'Failed to start sign-in')
      }

      if (isElectron) {
        // Electron: open in external browser and poll
        if (window.electronAPI?.openExternal) {
          window.electronAPI.openExternal(data.url)
        } else {
          window.open(data.url, '_blank')
        }

        // Start polling for completion
        pollRef.current = setInterval(async () => {
          try {
            const pollRes = await fetch(`/api/auth/sso/poll/${data.nonce}`)
            const pollData = await pollRes.json()

            if (pollData.authenticated) {
              clearInterval(pollRef.current)
              pollRef.current = null
              setLoading(false)

              // Store session ID for Electron (no cookies)
              if (pollData.sessionId) {
                localStorage.setItem('pm_os_session_id', pollData.sessionId)
              }

              onSuccess(pollData.user)
            }
          } catch {
            // Continue polling
          }
        }, POLL_INTERVAL)

        // Stop polling after 5 minutes
        setTimeout(() => {
          if (pollRef.current) {
            clearInterval(pollRef.current)
            pollRef.current = null
            setLoading(false)
            setError('Sign-in timed out. Please try again.')
          }
        }, 5 * 60 * 1000)
      } else {
        // Web: redirect to Google OAuth
        window.location.href = data.url
      }
    } catch (e) {
      setLoading(false)
      setError(e.message)
    }
  }

  return (
    <div className="user-prompt-overlay">
      <div className="user-prompt-modal">
        <div className="user-prompt-icon google-icon">
          <svg width="24" height="24" viewBox="0 0 24 24">
            <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4"/>
            <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
            <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
            <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
          </svg>
        </div>
        <h2>Welcome to Product OS</h2>
        <p>Sign in with your Google account to get started.</p>

        {error && <div className="user-prompt-error">{error}</div>}

        <button
          onClick={handleSignIn}
          disabled={loading}
          className="google-signin-btn"
        >
          {loading ? (
            <span className="google-signin-loading">
              <span className="spinner" />
              Waiting for sign-in...
            </span>
          ) : (
            <>
              <svg width="18" height="18" viewBox="0 0 24 24" style={{ marginRight: 8 }}>
                <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4"/>
                <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
                <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
              </svg>
              Sign in with Google
            </>
          )}
        </button>

        {onFallback && (
          <button
            onClick={onFallback}
            className="google-signin-fallback"
            disabled={loading}
          >
            Use username instead
          </button>
        )}
      </div>
    </div>
  )
}

export default GoogleSignIn
