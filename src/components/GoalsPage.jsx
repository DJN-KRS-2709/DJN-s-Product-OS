import { useState, useEffect } from 'react'
import { Target, Lightbulb, Edit3, Plus, ChevronRight, BarChart3 } from 'lucide-react'
import GoalsEditor from './GoalsEditor'

function GoalsPage({ structure, onNavigate, refreshKey }) {
  const [domainGoals, setDomainGoals] = useState({})
  const [bets, setBets] = useState([])
  const [products, setProducts] = useState([])
  const [loading, setLoading] = useState(true)
  const [editingDomain, setEditingDomain] = useState(null)

  useEffect(() => {
    fetchAllGoals()
    fetchBets()
    fetchProducts()
  }, [structure, refreshKey])

  const fetchAllGoals = async () => {
    setLoading(true)
    const goals = {}

    for (const domain of structure.domains) {
      try {
        const res = await fetch(`/api/domains/${domain.name}/goals`)
        const data = await res.json()
        goals[domain.name] = data.goals || []
      } catch (error) {
        console.error(`Failed to fetch goals for ${domain.name}:`, error)
        goals[domain.name] = []
      }
    }

    setDomainGoals(goals)
    setLoading(false)
  }

  const fetchBets = async () => {
    try {
      const res = await fetch('/api/bets')
      const data = await res.json()
      setBets(data)
    } catch (error) {
      console.error('Failed to fetch bets:', error)
    }
  }

  const fetchProducts = async () => {
    try {
      const res = await fetch('/api/metrics/products')
      const data = await res.json()
      setProducts(data.products || [])
    } catch (error) {
      console.error('Failed to fetch products:', error)
    }
  }

  const handleSaveGoals = async (domain, updatedGoals) => {
    try {
      await fetch(`/api/domains/${domain}/goals`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goals: updatedGoals, content: '' })
      })
      setDomainGoals(prev => ({ ...prev, [domain]: updatedGoals }))
      setEditingDomain(null)
    } catch (error) {
      console.error('Failed to save goals:', error)
    }
  }

  const getBetCount = (domain, goalId) => {
    return bets.filter(bet => bet.domain === domain && bet.goalId === goalId).length
  }

  const getBetsForGoal = (domain, goalId) => {
    return bets.filter(bet => bet.domain === domain && bet.goalId === goalId)
  }

  const getProductsForGoal = (goalId) => {
    return products.filter(p => p.goalId === goalId && !p.isBuiltIn)
  }

  const totalGoals = Object.values(domainGoals).reduce((sum, goals) => sum + goals.filter(g => g.status === 'active').length, 0)

  if (loading) {
    return (
      <>
        <header className="content-header">
          <h2>Goals</h2>
        </header>
        <div className="content-body">
          <div className="empty-state">
            <p>Loading goals...</p>
          </div>
        </div>
      </>
    )
  }

  return (
    <>
      <header className="content-header">
        <h2>Goals</h2>
      </header>
      <div className="content-body">
        <div className="goals-page">
          {/* Summary */}
          <div className="goals-page-summary">
            <div className="goals-stat">
              <div className="goals-stat-value">{totalGoals}</div>
              <div className="goals-stat-label">Active Goals</div>
            </div>
            <div className="goals-stat">
              <div className="goals-stat-value">{structure.domains.length}</div>
              <div className="goals-stat-label">Domains</div>
            </div>
            <div className="goals-stat">
              <div className="goals-stat-value">{bets.filter(b => b.goalId).length}</div>
              <div className="goals-stat-label">Linked Bets</div>
            </div>
            <div className="goals-stat">
              <div className="goals-stat-value">{products.filter(p => p.goalId && !p.isBuiltIn).length}</div>
              <div className="goals-stat-label">Linked Metrics</div>
            </div>
          </div>

          {/* Domain Goals */}
          {structure.domains.map(domain => {
            const goals = domainGoals[domain.name] || []
            const activeGoals = goals.filter(g => g.status === 'active')

            return (
              <div key={domain.name} className="goals-domain-card">
                <div className="goals-domain-header">
                  <div
                    className="goals-domain-title"
                    onClick={() => onNavigate(`/domain/${domain.name}`)}
                  >
                    {domain.name}
                    <ChevronRight size={16} />
                  </div>
                  <button
                    className="btn-icon"
                    onClick={() => setEditingDomain(domain.name)}
                    title="Edit goals"
                  >
                    {goals.length === 0 ? <Plus size={16} /> : <Edit3 size={14} />}
                  </button>
                </div>

                {activeGoals.length === 0 ? (
                  <div className="goals-domain-empty">
                    No goals defined
                    <button
                      className="btn-link"
                      onClick={() => setEditingDomain(domain.name)}
                    >
                      Add goals
                    </button>
                  </div>
                ) : (
                  <div className="goals-domain-goals">
                    {activeGoals.map(goal => {
                      const linkedBets = getBetsForGoal(domain.name, goal.id)
                      const linkedProducts = getProductsForGoal(goal.id)
                      return (
                        <div key={goal.id} className="goal-card">
                          <div className="goal-card-header">
                            <Target size={16} />
                            <span className="goal-card-title">{goal.title}</span>
                            <span className={`goal-card-count ${linkedBets.length === 0 ? 'no-bets' : ''}`}>
                              <Lightbulb size={12} />
                              {linkedBets.length}
                            </span>
                            <span className={`goal-card-count metrics ${linkedProducts.length === 0 ? 'no-bets' : ''}`}>
                              <BarChart3 size={12} />
                              {linkedProducts.length}
                            </span>
                          </div>
                          {(linkedBets.length > 0 || linkedProducts.length > 0) && (
                            <div className="goal-card-bets">
                              {linkedBets.map(bet => (
                                <div
                                  key={bet.path}
                                  className="goal-bet-link"
                                  onClick={() => onNavigate(`/domain/${bet.domain}/bet/${bet.name}`)}
                                >
                                  <Lightbulb size={12} />
                                  {bet.name}
                                </div>
                              ))}
                              {linkedProducts.map(product => (
                                <div
                                  key={product.id}
                                  className="goal-bet-link goal-metric-link"
                                  onClick={() => onNavigate('/metrics')}
                                >
                                  <BarChart3 size={12} />
                                  {product.name}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {editingDomain && (
        <GoalsEditor
          goals={domainGoals[editingDomain] || []}
          onSave={(goals) => handleSaveGoals(editingDomain, goals)}
          onClose={() => setEditingDomain(null)}
        />
      )}
    </>
  )
}

export default GoalsPage
