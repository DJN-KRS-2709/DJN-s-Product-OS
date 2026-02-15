import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, X, Edit3, Clock, AlertTriangle, CheckCircle, XCircle, RotateCcw, ExternalLink, ChevronDown, ChevronRight, MessageSquare, FileText, Bell, Send, GitBranch } from 'lucide-react'

const TYPE_CONFIG = {
  'jira.comment':    { color: '#2684FF', icon: MessageSquare, label: 'Jira Comment' },
  'slack.send':      { color: '#4A154B', icon: Send,          label: 'Slack Message' },
  'slack.reply':     { color: '#4A154B', icon: Send,          label: 'Slack Reply' },
  'workspace.edit':  { color: '#16a34a', icon: FileText,      label: 'Update File' },
  'groove.update':   { color: '#FF6B35', icon: GitBranch,     label: 'Groove Update' },
  'notification':    { color: '#8b5cf6', icon: Bell,          label: 'Insight' },
  'jira.transition': { color: '#2684FF', icon: MessageSquare, label: 'Jira Transition' },
  'bet.kill':        { color: '#ef4444', icon: XCircle,       label: 'Kill Bet' },
}

function getTimeRemaining(expiresAt) {
  if (!expiresAt) return null
  const remaining = expiresAt - Date.now()
  if (remaining <= 0) return 'expired'
  const hours = Math.floor(remaining / (1000 * 60 * 60))
  if (hours >= 24) return `${Math.floor(hours / 24)}d`
  if (hours > 0) return `${hours}h`
  const minutes = Math.floor(remaining / (1000 * 60))
  return `${minutes}m`
}

function formatTimestamp(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  const now = new Date()
  const diffMs = now - d
  const diffMins = Math.floor(diffMs / 60000)
  if (diffMins < 1) return 'just now'
  if (diffMins < 60) return `${diffMins}m ago`
  const diffHours = Math.floor(diffMins / 60)
  if (diffHours < 24) return `${diffHours}h ago`
  return d.toLocaleDateString()
}

export default function ActionCard({ action, onApprove, onDismiss }) {
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const [editedText, setEditedText] = useState('')
  const [expanding, setExpanding] = useState(false)
  const [loading, setLoading] = useState(false)

  const config = TYPE_CONFIG[action.type] || TYPE_CONFIG['notification']
  const Icon = config.icon
  const timeRemaining = getTimeRemaining(action.expiresAt)
  const isPending = action.status === 'pending'
  const isTerminal = ['executed', 'failed', 'dismissed', 'expired'].includes(action.status)

  const payloadText = action.payload?.updateText || action.payload?.text || action.payload?.content || ''

  const handleEdit = () => {
    setEditedText(payloadText)
    setEditing(true)
  }

  const handleApprove = async () => {
    setLoading(true)
    try {
      if (editing && editedText !== payloadText) {
        // Determine which payload key was edited
        const editedPayload = { ...action.payload }
        if (action.payload?.updateText !== undefined) editedPayload.updateText = editedText
        else if (action.payload?.text !== undefined) editedPayload.text = editedText
        else if (action.payload?.content !== undefined) editedPayload.content = editedText
        await onApprove(action.id, editedPayload)
      } else {
        await onApprove(action.id)
      }
      setEditing(false)
    } finally {
      setLoading(false)
    }
  }

  const handleDismiss = async () => {
    setLoading(true)
    try {
      await onDismiss(action.id)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className={`action-card action-card--${action.status}`}>
      <div className="action-card-type-bar" style={{ backgroundColor: config.color }} />

      <div className="action-card-content">
        {/* Header */}
        <div className="action-card-header">
          <div className="action-card-type">
            <Icon size={14} />
            <span>{config.label}</span>
          </div>
          <div className="action-card-meta">
            {isPending && timeRemaining && (
              <span className="action-card-expiry" title={`Expires at ${new Date(action.expiresAt).toLocaleString()}`}>
                <Clock size={12} />
                {timeRemaining}
              </span>
            )}
            {action.status === 'executed' && (
              <span className="action-status-badge action-status-badge--executed">
                <CheckCircle size={12} />
                Executed {formatTimestamp(action.executedAt)}
              </span>
            )}
            {action.status === 'failed' && (
              <span className="action-status-badge action-status-badge--failed">
                <XCircle size={12} />
                Failed
              </span>
            )}
            {action.status === 'dismissed' && (
              <span className="action-status-badge action-status-badge--dismissed">
                Dismissed
              </span>
            )}
            {action.status === 'expired' && (
              <span className="action-status-badge action-status-badge--expired">
                <Clock size={12} />
                Expired
              </span>
            )}
          </div>
        </div>

        {/* Title */}
        <h3 className={`action-card-title ${isTerminal && action.status !== 'executed' ? 'action-card-title--muted' : ''}`}>
          {action.title}
        </h3>

        {/* Source */}
        {action.source && (
          <div className="action-card-source">
            Triggered by: {action.source.replace('trigger:', '')}
          </div>
        )}

        {/* Payload preview */}
        {payloadText && (
          <div className="action-payload-section">
            <div
              className="action-payload-toggle"
              onClick={() => setExpanding(!expanding)}
            >
              {expanding ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              <span>Proposed content</span>
            </div>
            {expanding && !editing && (
              <div className="action-payload-preview">
                <pre>{payloadText}</pre>
              </div>
            )}
            {editing && (
              <div className="action-edit-mode">
                <textarea
                  value={editedText}
                  onChange={e => setEditedText(e.target.value)}
                  rows={Math.min(payloadText.split('\n').length + 2, 15)}
                />
              </div>
            )}
          </div>
        )}

        {/* Context / Why */}
        {action.context?.reason && (
          <div className="action-context">
            <span className="action-context-label">Why:</span> {action.context.reason}
          </div>
        )}

        {/* View link */}
        {action.context?.viewUrl && (
          <button
            className="action-view-link"
            onClick={() => navigate(action.context.viewUrl)}
          >
            <ExternalLink size={12} />
            View details
          </button>
        )}

        {/* Warnings */}
        {action.context?.warnings?.length > 0 && (
          <div className="action-warnings">
            {action.context.warnings.map((w, i) => (
              <div key={i} className="action-warning">
                <AlertTriangle size={13} />
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}

        {/* Execution result link */}
        {action.status === 'executed' && action.executionResult?.link && (
          <a
            href={action.executionResult.link}
            target="_blank"
            rel="noopener noreferrer"
            className="action-result-link"
          >
            <ExternalLink size={12} />
            {action.executionResult.result || 'View result'}
          </a>
        )}

        {/* Failed error */}
        {action.status === 'failed' && action.executionResult?.error && (
          <div className="action-error">
            {action.executionResult.error}
          </div>
        )}

        {/* Actions */}
        {isPending && (
          <div className="action-card-actions">
            <button
              className="action-approve-btn"
              onClick={handleApprove}
              disabled={loading}
            >
              <Check size={14} />
              {editing ? 'Save & Approve' : 'Approve'}
            </button>
            {payloadText && !editing && (
              <button
                className="action-edit-btn"
                onClick={handleEdit}
                disabled={loading}
              >
                <Edit3 size={14} />
                Edit
              </button>
            )}
            {editing && (
              <button
                className="action-edit-btn"
                onClick={() => setEditing(false)}
              >
                Cancel
              </button>
            )}
            <button
              className="action-dismiss-btn"
              onClick={handleDismiss}
              disabled={loading}
            >
              <X size={14} />
              Dismiss
            </button>
          </div>
        )}

        {/* Retry for failed */}
        {action.status === 'failed' && (
          <div className="action-card-actions">
            <button
              className="action-approve-btn"
              onClick={() => onApprove(action.id)}
              disabled={loading}
            >
              <RotateCcw size={14} />
              Retry
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
