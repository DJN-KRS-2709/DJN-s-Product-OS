import { useState, useEffect } from 'react'
import { Target, Lightbulb, Edit3, Plus, ChevronRight, BarChart3, X } from 'lucide-react'
import GoalsEditor from './GoalsEditor'
import matter from 'gray-matter'

function GoalsPage({ structure, onNavigate, refreshKey }) {
  const [domainGoals, setDomainGoals] = useState({})
  const [bets, setBets] = useState([])
  const [products, setProducts] = useState([])
  const [loading, setLoading] = useState(true)
  const [editingDomain, setEditingDomain] = useState(null)
  const [linkingGoal, setLinkingGoal] = useState(null) // { domain, goalId, type: 'bets' | 'metrics' }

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

  const getUnlinkedBets = (domain) => {
    return bets.filter(bet => bet.domain === domain && !bet.goalId)
  }

  const linkBetToGoal = async (bet, goalId) => {
    try {
      // Fetch current status.md
      const statusPath = `/domains/${bet.domain}/01_active_bets/${bet.name}/status.md`
      const res = await fetch(`/api/file?path=${encodeURIComponent(statusPath)}`)
      let content = ''
      if (res.ok) {
        const data = await res.json()
        content = data.content || ''
      }

      // Parse and update frontmatter
      const parsed = matter(content)
      parsed.data.goal = goalId

      // Save updated file
      const newContent = matter.stringify(parsed.content, parsed.data)
      await fetch('/api/file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: statusPath, content: newContent })
      })

      // Refresh bets
      fetchBets()
      setLinkingGoal(null)
    } catch (error) {
      console.error('Failed to link bet:', error)
    }
  }

  const unlinkBet = async (bet) => {
    try {
      const statusPath = `/domains/${bet.domain}/01_active_bets/${bet.name}/status.md`
      const res = await fetch(`/api/file?path=${encodeURIComponent(statusPath)}`)
      let content = ''
      if (res.ok) {
        const data = await res.json()
        content = data.content || ''
      }

      const parsed = matter(content)
      delete parsed.data.goal

      const newContent = matter.stringify(parsed.content, parsed.data)
      await fetch('/api/file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: statusPath, content: newContent })
      })

      fetchBets()
    } catch (error) {
      console.error('Failed to unlink bet:', error)
    }
  }

  const getUnlinkedProducts = () => {
    return products.filter(p => !p.goalId && !p.isBuiltIn)
  }

  const linkProductToGoal = async (product, goalId, goalDomain) => {
    try {
      // Update products data
      const updatedProducts = products.map(p =>
        p.id === product.id ? { ...p, goalId, goalDomain } : p
      )

      await fetch('/api/metrics/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          products: updatedProducts,
          activeProductId: product.id
        })
      })

      setProducts(updatedProducts)
      setLinkingGoal(null)
    } catch (error) {
      console.error('Failed to link product:', error)
    }
  }

  const unlinkProduct = async (product) => {
    try {
      const updatedProducts = products.map(p =>
        p.id === product.id ? { ...p, goalId: null, goalDomain: null } : p
      )

      await fetch('/api/metrics/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          products: updatedProducts,
          activeProductId: product.id
        })
      })

      setProducts(updatedProducts)
    } catch (error) {
      console.error('Failed to unlink product:', error)
    }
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
                      const unlinkedBets = getUnlinkedBets(domain.name)
                      const unlinkedProducts = getUnlinkedProducts()
                      const isLinkingBets = linkingGoal?.domain === domain.name && linkingGoal?.goalId === goal.id && linkingGoal?.type === 'bets'
                      const isLinkingMetrics = linkingGoal?.domain === domain.name && linkingGoal?.goalId === goal.id && linkingGoal?.type === 'metrics'

                      return (
                        <div key={goal.id} className="goal-card">
                          <div className="goal-card-header">
                            <Target size={16} />
                            <span className="goal-card-title">{goal.title}</span>
                            <button
                              className={`goal-card-count clickable ${linkedBets.length === 0 ? 'no-bets' : ''} ${isLinkingBets ? 'active' : ''}`}
                              onClick={() => setLinkingGoal(isLinkingBets ? null : { domain: domain.name, goalId: goal.id, type: 'bets' })}
                              title={unlinkedBets.length > 0 ? 'Click to link bets' : 'No unlinked bets'}
                            >
                              <Lightbulb size={12} />
                              {linkedBets.length}
                            </button>
                            <button
                              className={`goal-card-count clickable metrics ${linkedProducts.length === 0 ? 'no-bets' : ''} ${isLinkingMetrics ? 'active' : ''}`}
                              onClick={() => setLinkingGoal(isLinkingMetrics ? null : { domain: domain.name, goalId: goal.id, type: 'metrics' })}
                              title={unlinkedProducts.length > 0 ? 'Click to link metrics' : 'No unlinked metrics'}
                            >
                              <BarChart3 size={12} />
                              {linkedProducts.length}
                            </button>
                          </div>

                          {isLinkingBets && unlinkedBets.length > 0 && (
                            <div className="goal-link-dropdown">
                              <div className="goal-link-header">
                                <span>Link a bet to this goal</span>
                                <button className="btn-icon-sm" onClick={() => setLinkingGoal(null)}>
                                  <X size={14} />
                                </button>
                              </div>
                              <div className="goal-link-list">
                                {unlinkedBets.map(bet => (
                                  <div
                                    key={bet.path}
                                    className="goal-link-item"
                                    onClick={() => linkBetToGoal(bet, goal.id)}
                                  >
                                    <Lightbulb size={12} />
                                    {bet.name}
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {isLinkingBets && unlinkedBets.length === 0 && (
                            <div className="goal-link-dropdown">
                              <div className="goal-link-empty">All bets in this domain are already linked</div>
                            </div>
                          )}

                          {isLinkingMetrics && unlinkedProducts.length > 0 && (
                            <div className="goal-link-dropdown">
                              <div className="goal-link-header">
                                <span>Link a metric product to this goal</span>
                                <button className="btn-icon-sm" onClick={() => setLinkingGoal(null)}>
                                  <X size={14} />
                                </button>
                              </div>
                              <div className="goal-link-list">
                                {unlinkedProducts.map(product => (
                                  <div
                                    key={product.id}
                                    className="goal-link-item"
                                    onClick={() => linkProductToGoal(product, goal.id, domain.name)}
                                  >
                                    <BarChart3 size={12} />
                                    {product.name}
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {isLinkingMetrics && unlinkedProducts.length === 0 && (
                            <div className="goal-link-dropdown">
                              <div className="goal-link-empty">All metric products are already linked</div>
                            </div>
                          )}

                          {(linkedBets.length > 0 || linkedProducts.length > 0) && (
                            <div className="goal-card-bets">
                              {linkedBets.map(bet => (
                                <div
                                  key={bet.path}
                                  className="goal-bet-link"
                                >
                                  <span onClick={() => onNavigate(`/domain/${bet.domain}/bet/${bet.name}`)}>
                                    <Lightbulb size={12} />
                                    {bet.name}
                                  </span>
                                  <button
                                    className="goal-unlink-btn"
                                    onClick={(e) => { e.stopPropagation(); unlinkBet(bet) }}
                                    title="Unlink"
                                  >
                                    <X size={10} />
                                  </button>
                                </div>
                              ))}
                              {linkedProducts.map(product => (
                                <div
                                  key={product.id}
                                  className="goal-bet-link goal-metric-link"
                                >
                                  <span onClick={() => onNavigate('/metrics')}>
                                    <BarChart3 size={12} />
                                    {product.name}
                                  </span>
                                  <button
                                    className="goal-unlink-btn"
                                    onClick={(e) => { e.stopPropagation(); unlinkProduct(product) }}
                                    title="Unlink"
                                  >
                                    <X size={10} />
                                  </button>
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
