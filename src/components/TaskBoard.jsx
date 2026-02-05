import { useState, useEffect, useRef, useMemo, useCallback, memo } from 'react'
import { Play, Clock, AlertOctagon, CheckCircle, Save, GripVertical, User, Filter, AlertTriangle, RefreshCw, Plus, Pencil } from 'lucide-react'
import AddTaskModal from './AddTaskModal'
import {
  DndContext,
  DragOverlay,
  closestCorners,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  useDroppable,
  useDraggable
} from '@dnd-kit/core'

// Demo tasks for onboarding tour
const DEMO_TASKS = {
  inProgress: [
    {
      id: 'demo-1',
      title: 'Cost Allocation Self-Serve UI',
      domain: 'financial-platform',
      owner: 'Jamal',
      context: 'Enable teams to manage their own cost allocations without Finance support',
      subtasks: [
        { done: true, text: 'Design approval flow wireframes' },
        { done: true, text: 'Build allocation preview component' },
        { done: false, text: 'Implement validation rules' }
      ]
    }
  ],
  upNext: [
    {
      id: 'demo-2',
      title: 'Reconciliation Dashboard MVP',
      domain: 'financial-platform',
      owner: 'Jamal',
      context: 'Real-time visibility into reconciliation status across entities',
      subtasks: [
        { done: false, text: 'Define key metrics' },
        { done: false, text: 'BigQuery data model' }
      ]
    },
    {
      id: 'demo-3',
      title: 'Revenue Attribution Model',
      domain: 'monetization',
      owner: 'Sarah',
      context: 'Attribute revenue to product features for investment decisions',
      subtasks: []
    }
  ],
  blocked: [
    {
      id: 'demo-4',
      title: 'Netsuite API Integration',
      domain: 'financial-platform',
      owner: 'Jamal',
      context: 'Waiting on Finance to provision sandbox environment',
      subtasks: []
    }
  ],
  done: [
    {
      id: 'demo-5',
      title: 'Booking Automation POC',
      domain: 'financial-platform',
      owner: 'Jamal',
      context: 'Validated automated booking flow with Accounting team',
      outcome: 'Reduced manual booking time by 60%',
      subtasks: [
        { done: true, text: 'Build prototype' },
        { done: true, text: 'User testing with Finance' },
        { done: true, text: 'Document learnings' }
      ]
    }
  ],
  parkingLot: []
}

function TaskCard({ task, isDragging, onClick }) {
  return (
    <div
      className={`task-card ${isDragging ? 'dragging' : ''}`}
      onClick={onClick}
    >
      <div className="task-card-header-row">
        <GripVertical size={14} className="drag-handle" />
        <div className="task-card-title">{task.title}</div>
      </div>
      {task.owner && (
        <div className="task-card-owner">
          <User size={12} />
          {task.owner}
        </div>
      )}
      {task.domain && <div className="task-card-domain">{task.domain}</div>}
      {task.context && <div className="task-card-context">{task.context}</div>}
      {task.outcome && <div className="task-card-context">{task.outcome}</div>}
      {task.subtasks.length > 0 && (
        <div className="task-card-subtasks">
          <span className="done">{task.subtasks.filter(s => s.done).length}</span>
          /{task.subtasks.length} subtasks
        </div>
      )}
    </div>
  )
}

function DraggableTask({ task, id, onTaskClick }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id,
    data: { task }
  })
  const hasDraggedRef = useRef(false)

  const style = transform ? {
    transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`,
    opacity: isDragging ? 0.5 : 1
  } : undefined

  // Track if we're actually dragging vs just clicking
  useEffect(() => {
    if (isDragging) {
      hasDraggedRef.current = true
    }
  }, [isDragging])

  const handleClick = (e) => {
    // Only trigger click if we didn't just drag
    if (!hasDraggedRef.current) {
      onTaskClick?.(task)
    }
    hasDraggedRef.current = false
  }

  return (
    <div ref={setNodeRef} style={style} {...listeners} {...attributes}>
      <TaskCard task={task} onClick={handleClick} />
    </div>
  )
}

function DroppableColumn({ id, title, icon: Icon, color, tasks, children, emptyMessage }) {
  const { isOver, setNodeRef } = useDroppable({ id })

  return (
    <div
      ref={setNodeRef}
      className={`task-column ${isOver ? 'drag-over' : ''}`}
    >
      <div className="task-column-header">
        <h4>
          <Icon size={16} style={{ color }} />
          {title}
        </h4>
        <span className="task-count">{tasks.length}</span>
      </div>
      <div className="task-column-body">
        {children}
        {tasks.length === 0 && (
          <div className="task-column-empty">
            {emptyMessage || 'Drop tasks here'}
          </div>
        )}
      </div>
    </div>
  )
}

function TaskBoard({ refreshKey, currentUser, demoMode }) {
  const [content, setContent] = useState('')
  const [tasks, setTasks] = useState({ inProgress: [], upNext: [], blocked: [], done: [], parkingLot: [] })
  const [editing, setEditing] = useState(false)
  const [editContent, setEditContent] = useState('')
  const [saving, setSaving] = useState(false)
  const [activeTask, setActiveTask] = useState(null)
  const [showAllTasks, setShowAllTasks] = useState(() => {
    try {
      return localStorage.getItem('pm-os-filter-tasks') === 'true'
    } catch {
      return false // default: show my tasks
    }
  })
  const [error, setError] = useState(null)
  const [showAddModal, setShowAddModal] = useState(false)

  // Memoize filtered tasks to avoid recalculation on every render
  const filteredTasks = useMemo(() => {
    const filterTasks = (taskList) => {
      if (showAllTasks || !currentUser) return taskList
      const userLower = currentUser.toLowerCase()
      return taskList.filter(task => {
        if (!task.owner) return false // hide unowned in "my items"
        const ownerLower = task.owner.toLowerCase()
        return ownerLower.includes(userLower) || userLower.includes(ownerLower)
      })
    }

    return {
      inProgress: filterTasks(tasks.inProgress),
      upNext: filterTasks(tasks.upNext),
      blocked: filterTasks(tasks.blocked),
      done: filterTasks(tasks.done),
      parkingLot: filterTasks(tasks.parkingLot)
    }
  }, [tasks, showAllTasks, currentUser])

  const handleTaskClick = useCallback((task) => {
    // Build a prompt for Claude based on the task
    const subtasksText = task.subtasks.length > 0
      ? `\nSubtasks:\n${task.subtasks.map(s => `- [${s.done ? 'x' : ' '}] ${s.text}`).join('\n')}`
      : ''

    const prompt = `Help me work on this task:

**${task.title}**
${task.domain ? `Domain: ${task.domain}` : ''}
${task.context ? `Context: ${task.context}` : ''}${subtasksText}

What should I focus on first?`

    // Dispatch custom event to open Claude with this prompt
    window.dispatchEvent(new CustomEvent('open-claude-task', {
      detail: { task, prompt }
    }))
  }, [])

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 8 }
    }),
    useSensor(KeyboardSensor)
  )

  useEffect(() => {
    fetchTasks()
  }, [demoMode])

  useEffect(() => {
    if (!editing && refreshKey > 0) {
      fetchTasks()
    }
  }, [refreshKey])

  const fetchTasks = async () => {
    // Use demo data during onboarding tour
    if (demoMode) {
      setTasks(DEMO_TASKS)
      return
    }

    setError(null)
    try {
      const res = await fetch('/api/tasks')
      if (!res.ok) throw new Error('Failed to load tasks')
      const data = await res.json()
      setContent(data.content)
      parseTasks(data.content)
    } catch (err) {
      console.error('Failed to fetch tasks:', err)
      setError('Failed to load tasks. Please check your connection and try again.')
    }
  }

  const parseTasks = (markdown) => {
    const sections = {
      inProgress: [],
      upNext: [],
      blocked: [],
      done: [],
      parkingLot: []
    }

    let taskId = 0
    const extractTasks = (sectionContent) => {
      const taskMatches = sectionContent.matchAll(/### (.+?)\n([\s\S]*?)(?=\n### |\n---|\n## |$)/g)
      const tasks = []

      for (const match of taskMatches) {
        const title = match[1]
        const body = match[2]

        const domainMatch = body.match(/\*\*Domain:\*\*\s*(.+)/i)
        const ownerMatch = body.match(/\*\*Owner:\*\*\s*(.+)/i)
        const contextMatch = body.match(/\*\*Context:\*\*\s*(.+)/i)
        const completedMatch = body.match(/\*\*Completed:\*\*\s*(.+)/i)
        const outcomeMatch = body.match(/\*\*Outcome:\*\*\s*(.+)/i)
        const locationMatch = body.match(/\*\*Location:\*\*\s*(.+)/i)

        const subtaskMatches = body.matchAll(/- \[([ x])\] (.+)/g)
        const subtasks = []
        for (const st of subtaskMatches) {
          subtasks.push({ done: st[1] === 'x', text: st[2] })
        }

        tasks.push({
          id: `task-${taskId++}`,
          title,
          domain: domainMatch?.[1] || '',
          owner: ownerMatch?.[1] || '',
          context: contextMatch?.[1] || '',
          completed: completedMatch?.[1] || '',
          outcome: outcomeMatch?.[1] || '',
          location: locationMatch?.[1] || '',
          subtasks,
          rawBody: body
        })
      }

      return tasks
    }

    const inProgressMatch = markdown.match(/## In Progress\n([\s\S]*?)(?=\n---)/)?.[1] || ''
    const upNextMatch = markdown.match(/## Up Next\n([\s\S]*?)(?=\n---)/)?.[1] || ''
    const blockedMatch = markdown.match(/## Blocked\n([\s\S]*?)(?=\n---)/)?.[1] || ''
    const doneMatch = markdown.match(/## Done \(Recent\)\n([\s\S]*?)(?=\n---)/)?.[1] || ''
    const parkingMatch = markdown.match(/## Parking Lot\n([\s\S]*?)(?=\n---)/)?.[1] || ''

    sections.inProgress = extractTasks(inProgressMatch)
    sections.upNext = extractTasks(upNextMatch)
    sections.blocked = extractTasks(blockedMatch)
    sections.done = extractTasks(doneMatch)
    sections.parkingLot = extractTasks(parkingMatch)

    setTasks(sections)
  }

  const generateMarkdown = (tasksState) => {
    const renderTask = (task) => {
      let md = `### ${task.title}\n`
      if (task.domain) md += `- **Domain:** ${task.domain}\n`
      if (task.owner) md += `- **Owner:** ${task.owner}\n`
      if (task.context) md += `- **Context:** ${task.context}\n`
      if (task.completed) md += `- **Completed:** ${task.completed}\n`
      if (task.outcome) md += `- **Outcome:** ${task.outcome}\n`
      if (task.location) md += `- **Location:** ${task.location}\n`
      if (task.subtasks.length > 0) {
        md += `- **Tasks:**\n`
        task.subtasks.forEach(st => {
          md += `  - [${st.done ? 'x' : ' '}] ${st.text}\n`
        })
      }
      return md
    }

    const renderSection = (title, tasks, emptyText) => {
      let section = `## ${title}\n\n`
      if (tasks.length === 0) {
        section += `${emptyText}\n`
      } else {
        tasks.forEach(task => {
          section += renderTask(task) + '\n'
        })
      }
      return section
    }

    // Get current date
    const today = new Date().toISOString().split('T')[0]

    let md = `# Task Board\n\n**Last updated:** ${today}\n\n---\n\n`
    md += renderSection('In Progress', tasksState.inProgress, '*None currently*')
    md += '---\n\n'
    md += renderSection('Up Next', tasksState.upNext, '*None currently*')
    md += '---\n\n'
    md += renderSection('Blocked', tasksState.blocked, '*None currently*')
    md += '---\n\n'
    md += renderSection('Done (Recent)', tasksState.done, '*None recently*')
    md += '---\n\n'
    md += renderSection('Parking Lot', tasksState.parkingLot, '*Ideas or tasks to consider later — not committed*')
    md += `---

## How to Use This Board

**States:**
- **In Progress:** Actively working on (limit to 1-2 items)
- **Up Next:** Committed, ready to start when current work completes
- **Blocked:** Waiting on something external
- **Done:** Completed (keep recent for context, archive old)
- **Parking Lot:** Interesting but not committed

**Task format:**
\`\`\`markdown
### [Task Name]
- **Domain:** [which domain this relates to]
- **Owner:** [who's responsible]
- **Context:** [why this matters]
- **Tasks:**
  - [ ] Subtask 1
  - [ ] Subtask 2
\`\`\`

**Workflow:**
1. Pull from "Up Next" into "In Progress" when capacity allows
2. Move to "Done" when complete
3. Add new work to "Up Next" or "Parking Lot" depending on commitment level
`

    return md
  }

  const handleDragStart = (event) => {
    const { active } = event
    setActiveTask(active.data.current?.task)
  }

  const handleDragEnd = async (event) => {
    const { active, over } = event
    setActiveTask(null)

    if (!over) return

    const taskId = active.id
    const targetColumn = over.id

    // Find which column the task came from
    let sourceColumn = null
    let taskIndex = -1
    let task = null

    for (const [colKey, colTasks] of Object.entries(tasks)) {
      const idx = colTasks.findIndex(t => t.id === taskId)
      if (idx !== -1) {
        sourceColumn = colKey
        taskIndex = idx
        task = colTasks[idx]
        break
      }
    }

    if (!sourceColumn || sourceColumn === targetColumn) return

    // Move task to new column
    const newTasks = { ...tasks }
    newTasks[sourceColumn] = [...newTasks[sourceColumn]]
    newTasks[sourceColumn].splice(taskIndex, 1)
    newTasks[targetColumn] = [...newTasks[targetColumn], task]

    setTasks(newTasks)

    // Save to file
    const newContent = generateMarkdown(newTasks)
    setContent(newContent)

    try {
      await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: newContent })
      })
    } catch (error) {
      console.error('Failed to save:', error)
      // Revert on error
      setTasks(tasks)
    }
  }

  const handleEdit = () => {
    setEditContent(content)
    setEditing(true)
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: editContent })
      })
      setContent(editContent)
      parseTasks(editContent)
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

  const handleAddTask = async (newTask, targetColumn) => {
    const taskWithId = {
      ...newTask,
      id: `task-${Date.now()}`,
      subtasks: []
    }
    const newTasks = { ...tasks }
    newTasks[targetColumn] = [...newTasks[targetColumn], taskWithId]
    setTasks(newTasks)

    const newContent = generateMarkdown(newTasks)
    setContent(newContent)

    try {
      await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: newContent })
      })
    } catch (error) {
      console.error('Failed to save new task:', error)
    }

    setShowAddModal(false)
  }

  const columns = [
    { key: 'upNext', title: 'Up Next', icon: Clock, color: 'var(--accent-yellow)' },
    { key: 'inProgress', title: 'In Progress', icon: Play, color: 'var(--accent-blue)' },
    { key: 'blocked', title: 'Blocked', icon: AlertOctagon, color: 'var(--accent-red)' },
    { key: 'done', title: 'Done', icon: CheckCircle, color: 'var(--accent-green)' }
  ]

  if (error) {
    return (
      <>
        <header className="content-header">
          <h2>Task Board</h2>
        </header>
        <div className="content-body">
          <div className="error-state">
            <AlertTriangle size={32} />
            <h3>Unable to load tasks</h3>
            <p>{error}</p>
            <button className="btn primary" onClick={fetchTasks}>
              <RefreshCw size={14} />
              Try Again
            </button>
          </div>
        </div>
      </>
    )
  }

  if (editing) {
    return (
      <>
        <header className="content-header">
          <h2>Edit Tasks</h2>
          <div className="toolbar-actions">
            <button className="btn" onClick={handleCancel}>Cancel</button>
            <button className="btn primary" onClick={handleSave} disabled={saving}>
              <Save size={14} />
              {saving ? 'Saving...' : 'Save'}
            </button>
          </div>
        </header>
        <div className="content-body" style={{ padding: 0 }}>
          <div className="editor-container">
            <textarea
              className="editor-textarea"
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
              spellCheck={false}
            />
          </div>
        </div>
      </>
    )
  }

  return (
    <>
      <header className="content-header">
        <h2>Task Board</h2>
        <div className="toolbar-actions">
          <div className="btn-group">
            <button
              className={`btn ${!showAllTasks ? 'active' : ''}`}
              onClick={() => {
                const newValue = !showAllTasks
                setShowAllTasks(newValue)
                try { localStorage.setItem('pm-os-filter-tasks', newValue ? 'true' : 'false') } catch {}
              }}
              title={showAllTasks ? 'Show my tasks only' : 'Show all tasks'}
            >
              <Filter size={14} />
              {showAllTasks ? 'All Tasks' : 'My Tasks'}
            </button>
            <button className="btn" onClick={handleEdit} title="Edit raw markdown">
              <Pencil size={14} />
              Edit
            </button>
          </div>
          <button className="btn primary" onClick={() => setShowAddModal(true)}>
            <Plus size={14} />
            Add Task
          </button>
        </div>
      </header>
      <div className="content-body">
        <DndContext
          sensors={sensors}
          collisionDetection={closestCorners}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
        >
          <div className="task-board" data-tour="task-board">
            {columns.map(col => (
              <DroppableColumn
                key={col.key}
                id={col.key}
                title={col.title}
                icon={col.icon}
                color={col.color}
                tasks={filteredTasks[col.key]}
                emptyMessage={!showAllTasks && currentUser ? 'No tasks assigned to you' : 'Drop tasks here'}
              >
                {filteredTasks[col.key].map((task, idx) => (
                  <div key={task.id} data-tour={col.key === 'inProgress' && idx === 0 ? 'task-first' : undefined}>
                    <DraggableTask id={task.id} task={task} onTaskClick={handleTaskClick} />
                  </div>
                ))}
              </DroppableColumn>
            ))}
          </div>
          <DragOverlay>
            {activeTask ? <TaskCard task={activeTask} isDragging /> : null}
          </DragOverlay>
        </DndContext>
      </div>
      {showAddModal && (
        <AddTaskModal
          currentUser={currentUser}
          onSave={handleAddTask}
          onClose={() => setShowAddModal(false)}
        />
      )}
    </>
  )
}

export default TaskBoard
