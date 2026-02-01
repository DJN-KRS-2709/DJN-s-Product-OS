import { useState, useEffect } from 'react'
import { Target, Edit3, ChevronRight, Lightbulb } from 'lucide-react'
import GoalsEditor from './GoalsEditor'

function DomainHeader({ domain, onNavigate }) {
  const [goals, setGoals] = useState([])
  const [bets, setBets] = useState([])
  const [showEditor, setShowEditor] = useState(false)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetchGoals()
    fetchBets()
  }, [domain])

  const fetchGoals = async () => {
    try {
      const res = await fetch(`/api/domains/${domain}/goals`)
      const data = await res.json()
      setGoals(data.goals || [])
    } catch (error) {
      console.error('Failed to fetch goals:', error)
      setGoals([])
    } finally {
      setLoading(false)
    }
  }

  const fetchBets = async () => {
    try {
      const res = await fetch('/api/bets')
      const data = await res.json()
      // Filter to only bets from this domain
      setBets(data.filter(bet => bet.domain === domain))
    } catch (error) {
      console.error('Failed to fetch bets:', error)
    }
  }

  const handleSaveGoals = async (updatedGoals) => {
    try {
      await fetch(`/api/domains/${domain}/goals`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goals: updatedGoals, content: '' })
      })
      setGoals(updatedGoals)
      setShowEditor(false)
    } catch (error) {
      console.error('Failed to save goals:', error)
    }
  }

  // Count bets per goal
  const getBetCount = (goalId) => {
    return bets.filter(bet => bet.goalId === goalId).length
  }

  const activeGoals = goals.filter(g => g.status === 'active')

  if (loading) {
    return null
  }

  return (
    <>
      <div className="domain-header">
        <div className="domain-header-content">
          <div className="domain-header-title">
            <Target size={18} />
            <span>Domain Goals</span>
            <button
              className="btn-icon"
              onClick={() => setShowEditor(true)}
              title="Edit goals"
            >
              <Edit3 size={14} />
            </button>
          </div>

          {activeGoals.length === 0 ? (
            <div className="domain-goals-empty">
              <span>No goals defined</span>
              <button className="btn-link" onClick={() => setShowEditor(true)}>
                Add goals
              </button>
            </div>
          ) : (
            <div className="domain-goals-list">
              {activeGoals.map(goal => {
                const betCount = getBetCount(goal.id)
                return (
                  <div key={goal.id} className="domain-goal-item">
                    <div className="domain-goal-title">{goal.title}</div>
                    <div className={`domain-goal-bets ${betCount === 0 ? 'no-bets' : ''}`}>
                      <Lightbulb size={12} />
                      {betCount} {betCount === 1 ? 'bet' : 'bets'}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {showEditor && (
        <GoalsEditor
          goals={goals}
          onSave={handleSaveGoals}
          onClose={() => setShowEditor(false)}
        />
      )}
    </>
  )
}

export default DomainHeader
