import { useState } from 'react'
import { User } from 'lucide-react'

function UserPrompt({ onSubmit }) {
  const [username, setUsername] = useState('')
  const [error, setError] = useState('')

  const handleSubmit = (e) => {
    e.preventDefault()
    const trimmed = username.trim().toLowerCase()

    if (!trimmed) {
      setError('Username is required')
      return
    }

    if (!/^[a-z0-9_-]+$/.test(trimmed)) {
      setError('Username can only contain letters, numbers, underscores, and hyphens')
      return
    }

    if (trimmed.length < 2 || trimmed.length > 32) {
      setError('Username must be 2-32 characters')
      return
    }

    onSubmit(trimmed)
  }

  return (
    <div className="user-prompt-overlay">
      <div className="user-prompt-modal">
        <div className="user-prompt-icon">
          <User size={32} />
        </div>
        <h2>Welcome to Product OS</h2>
        <p>Enter your username to get started. This identifies your bets, tasks, and calendar.</p>

        <form onSubmit={handleSubmit}>
          <input
            type="text"
            value={username}
            onChange={(e) => {
              setUsername(e.target.value)
              setError('')
            }}
            placeholder="e.g., jamals"
            className="user-prompt-input"
            autoFocus
          />
          {error && <div className="user-prompt-error">{error}</div>}
          <button type="submit" className="btn primary user-prompt-btn">
            Continue
          </button>
        </form>
      </div>
    </div>
  )
}

export default UserPrompt
