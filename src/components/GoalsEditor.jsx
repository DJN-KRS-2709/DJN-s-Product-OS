import { useState } from 'react'
import { X, Plus, Trash2, GripVertical } from 'lucide-react'

function GoalsEditor({ goals, onSave, onClose }) {
  const [editedGoals, setEditedGoals] = useState(
    goals.length > 0 ? [...goals] : []
  )
  const [saving, setSaving] = useState(false)

  const generateId = () => {
    const existingIds = editedGoals.map(g => g.id)
    let num = 1
    while (existingIds.includes(`g${num}`)) {
      num++
    }
    return `g${num}`
  }

  const addGoal = () => {
    setEditedGoals([
      ...editedGoals,
      { id: generateId(), title: '', status: 'active' }
    ])
  }

  const updateGoal = (index, field, value) => {
    const updated = [...editedGoals]
    updated[index] = { ...updated[index], [field]: value }
    setEditedGoals(updated)
  }

  const removeGoal = (index) => {
    setEditedGoals(editedGoals.filter((_, i) => i !== index))
  }

  const handleSave = async () => {
    // Filter out empty goals
    const validGoals = editedGoals.filter(g => g.title.trim())
    setSaving(true)
    await onSave(validGoals)
    setSaving(false)
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal goals-editor" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Edit Domain Goals</h3>
          <button className="btn-icon" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {editedGoals.length === 0 ? (
            <div className="goals-empty">
              <p>No goals defined yet. Add your first goal to get started.</p>
            </div>
          ) : (
            <div className="goals-list">
              {editedGoals.map((goal, index) => (
                <div key={goal.id} className="goal-row">
                  <div className="goal-drag-handle">
                    <GripVertical size={16} />
                  </div>
                  <input
                    type="text"
                    className="goal-title-input"
                    placeholder="Goal title..."
                    value={goal.title}
                    onChange={e => updateGoal(index, 'title', e.target.value)}
                    autoFocus={!goal.title}
                  />
                  <select
                    className="goal-status-select"
                    value={goal.status}
                    onChange={e => updateGoal(index, 'status', e.target.value)}
                  >
                    <option value="active">Active</option>
                    <option value="achieved">Achieved</option>
                    <option value="paused">Paused</option>
                  </select>
                  <button
                    className="btn-icon danger"
                    onClick={() => removeGoal(index)}
                    title="Remove goal"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <button className="btn add-goal-btn" onClick={addGoal}>
            <Plus size={16} />
            Add Goal
          </button>
        </div>

        <div className="modal-footer">
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={handleSave} disabled={saving}>
            {saving ? 'Saving...' : 'Save Goals'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default GoalsEditor
