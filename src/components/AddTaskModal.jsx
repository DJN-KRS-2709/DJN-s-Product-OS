import { useState } from 'react'
import { X } from 'lucide-react'

function AddTaskModal({ onSave, onClose, currentUser }) {
  const [title, setTitle] = useState('')
  const [domain, setDomain] = useState('')
  const [owner, setOwner] = useState(currentUser || '')
  const [context, setContext] = useState('')
  const [targetColumn, setTargetColumn] = useState('upNext')
  const [saving, setSaving] = useState(false)

  const handleSave = async () => {
    if (!title.trim()) return

    setSaving(true)
    await onSave({
      title: title.trim(),
      domain: domain.trim(),
      owner: owner.trim(),
      context: context.trim()
    }, targetColumn)
    setSaving(false)
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && e.metaKey) {
      handleSave()
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal add-task-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Add Task</h3>
          <button className="btn-icon" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div className="add-task-form" onKeyDown={handleKeyDown}>
            <div className="form-group">
              <label htmlFor="task-title">Title *</label>
              <input
                id="task-title"
                type="text"
                placeholder="What needs to be done?"
                value={title}
                onChange={e => setTitle(e.target.value)}
                autoFocus
              />
            </div>

            <div className="form-group">
              <label htmlFor="task-column">Add to Column</label>
              <select
                id="task-column"
                value={targetColumn}
                onChange={e => setTargetColumn(e.target.value)}
              >
                <option value="upNext">Up Next</option>
                <option value="inProgress">In Progress</option>
                <option value="blocked">Blocked</option>
                <option value="parkingLot">Parking Lot</option>
              </select>
            </div>

            <div className="form-group">
              <label htmlFor="task-owner">Owner</label>
              <input
                id="task-owner"
                type="text"
                placeholder="Who's responsible?"
                value={owner}
                onChange={e => setOwner(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label htmlFor="task-domain">Domain</label>
              <input
                id="task-domain"
                type="text"
                placeholder="Which domain this relates to"
                value={domain}
                onChange={e => setDomain(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label htmlFor="task-context">Context</label>
              <textarea
                id="task-context"
                placeholder="Why this matters..."
                value={context}
                onChange={e => setContext(e.target.value)}
              />
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn primary"
            onClick={handleSave}
            disabled={saving || !title.trim()}
          >
            {saving ? 'Adding...' : 'Add Task'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default AddTaskModal
