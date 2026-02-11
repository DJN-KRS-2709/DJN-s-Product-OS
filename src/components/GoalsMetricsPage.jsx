import { useState, useEffect, useRef } from 'react'
import { Target, Lightbulb, Edit3, Plus, ChevronRight, BarChart3, X, AlertTriangle, RefreshCw, Search, Download, Image, Star, Loader2, Play, Table, TrendingUp, TrendingDown, AlertCircle, ChevronDown, ChevronUp } from 'lucide-react'
import { BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts'
import GoalsEditor from './GoalsEditor'
import MetricMiniCard from './MetricMiniCard'

// Demo goals for onboarding tour
const DEMO_GOALS = {
  'financial-platform': [
    {
      id: 'goal-1',
      title: 'Reduce Finance Support Load',
      description: 'Decrease manual finance requests by 50% through self-serve tooling',
      status: 'active',
      linkedBets: ['self-serve-cost-allocation', 'auto-reconciliation']
    },
    {
      id: 'goal-2',
      title: 'Improve Data Accuracy',
      description: 'Reduce reconciliation discrepancies to < 0.1%',
      status: 'active',
      linkedBets: ['auto-reconciliation']
    }
  ],
  'monetization': [
    {
      id: 'goal-3',
      title: 'Revenue Visibility',
      description: 'Surface revenue metrics in real-time at point of decision',
      status: 'active',
      linkedBets: ['realtime-revenue']
    }
  ]
}

const DEMO_BETS = [
  { name: 'Self-Serve Cost Allocation', domain: 'financial-platform', goalId: 'goal-1', path: 'domains/financial-platform/01_active_bets/self-serve-cost-allocation' },
  { name: 'Automated Reconciliation', domain: 'financial-platform', goalId: 'goal-1', path: 'domains/financial-platform/01_active_bets/auto-reconciliation' },
  { name: 'Real-Time Revenue Dashboard', domain: 'monetization', goalId: 'goal-3', path: 'domains/monetization/01_active_bets/realtime-revenue' }
]

function GoalsMetricsPage({ structure, onNavigate, refreshKey, demoMode }) {
  // Goals state
  const [domainGoals, setDomainGoals] = useState({})
  const [bets, setBets] = useState([])
  const [products, setProducts] = useState([])

  // Metrics state
  const [catalog, setCatalog] = useState(null)
  const [previews, setPreviews] = useState({})
  const [favorites, setFavorites] = useState(() => {
    try { return JSON.parse(localStorage.getItem('pm-os-favorite-metrics') || '[]') } catch { return [] }
  })
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false)
  const [metricsSearchQuery, setMetricsSearchQuery] = useState('')
  const [goalFilter, setGoalFilter] = useState('all')

  // UI state
  const [loading, setLoading] = useState(true)
  const [editingDomain, setEditingDomain] = useState(null)
  const [linkingGoal, setLinkingGoal] = useState(null)
  const [error, setError] = useState(null)
  const [viewMode, setViewMode] = useState(() => {
    const params = new URLSearchParams(window.location.search)
    return params.get('view') || 'goals'
  })
  const [expandedMetricCard, setExpandedMetricCard] = useState(null)

  // Update URL when view mode changes
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    params.set('view', viewMode)
    window.history.replaceState({}, '', `?${params.toString()}`)
  }, [viewMode])

  // Fetch all data
  useEffect(() => {
    fetchAllGoals()
    fetchBets()
    fetchProducts()
  }, [structure, refreshKey])

  // Fetch catalog when switching to metrics or combined view
  useEffect(() => {
    if ((viewMode === 'metrics' || viewMode === 'combined') && !catalog) {
      loadCatalog()
    }
  }, [viewMode, catalog])

  const fetchAllGoals = async () => {
    setLoading(true)
    setError(null)

    if (demoMode) {
      setDomainGoals(DEMO_GOALS)
      setLoading(false)
      return
    }

    try {
      const goals = {}
      for (const domain of structure.domains) {
        try {
          const res = await fetch(`/api/domains/${domain.name}/goals`)
          if (!res.ok) throw new Error(`Failed to load goals for ${domain.name}`)
          const data = await res.json()
          goals[domain.name] = data.goals || []
        } catch (err) {
          console.error(`Failed to fetch goals for ${domain.name}:`, err)
          goals[domain.name] = []
        }
      }
      setDomainGoals(goals)
    } catch (err) {
      console.error('Failed to fetch goals:', err)
      setError('Failed to load goals. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const fetchBets = async () => {
    if (demoMode) {
      setBets(DEMO_BETS)
      return
    }
    try {
      const res = await fetch('/api/bets')
      if (!res.ok) throw new Error('Failed to load bets')
      const data = await res.json()
      setBets(data)
    } catch (err) {
      console.error('Failed to fetch bets:', err)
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

  const loadCatalog = async () => {
    setError(null)
    try {
      const response = await fetch('/api/metrics/dbt/catalog')
      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.error || 'Failed to load metrics')
      }
      setCatalog(data)
      loadPreviews(data.metrics || [])
    } catch (e) {
      console.error('Failed to load catalog:', e)
      setError(e.message)
    }
  }

  const loadPreviews = async (metrics) => {
    const newPreviews = {}
    for (const metric of metrics) {
      try {
        const response = await fetch('/api/metrics/dbt/execute', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            metricName: metric.name,
            dimensions: [],
            timeGrain: 'month',
            dateRange: 'last_12_months',
            filters: []
          })
        })

        if (response.ok) {
          const data = await response.json()
          newPreviews[metric.name] = data
          setPreviews(prev => ({ ...prev, [metric.name]: data }))
        }
      } catch (e) {
        // Silently fail for previews
      }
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

  const getBetsForGoal = (domain, goalId) => {
    return bets.filter(bet => bet.domain === domain && bet.goalId === goalId)
  }

  const getProductsForGoal = (domain, goalId) => {
    return products.filter(p => p.goalId === goalId && p.goalDomain === domain && !p.isBuiltIn)
  }

  const getUnlinkedBets = (domain) => {
    return bets.filter(bet => bet.domain === domain && !bet.goalId)
  }

  const getUnlinkedProducts = () => {
    return products.filter(p => !p.goalId && !p.isBuiltIn)
  }

  const linkBetToGoal = async (bet, goalId) => {
    try {
      await fetch('/api/bets/goal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain: bet.domain, bet: bet.name, goalId })
      })
      fetchBets()
      setLinkingGoal(null)
    } catch (error) {
      console.error('Failed to link bet:', error)
    }
  }

  const unlinkBet = async (bet) => {
    try {
      await fetch('/api/bets/goal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain: bet.domain, bet: bet.name, goalId: null })
      })
      fetchBets()
    } catch (error) {
      console.error('Failed to unlink bet:', error)
    }
  }

  const linkProductToGoal = async (product, goalId, goalDomain) => {
    try {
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

  const toggleFavorite = (metricName) => {
    setFavorites(prev => {
      const next = prev.includes(metricName)
        ? prev.filter(n => n !== metricName)
        : [...prev, metricName]
      try { localStorage.setItem('pm-os-favorite-metrics', JSON.stringify(next)) } catch {}
      return next
    })
  }

  const totalGoals = Object.values(domainGoals).reduce((sum, goals) => sum + goals.filter(g => g.status === 'active').length, 0)

  if (loading) {
    return (
      <>
        <header className="content-header">
          <h2>Goals & Metrics</h2>
        </header>
        <div className="content-body">
          <div className="empty-state">
            <p>Loading...</p>
          </div>
        </div>
      </>
    )
  }

  if (error && viewMode !== 'goals') {
    return (
      <>
        <header className="content-header">
          <h2>Goals & Metrics</h2>
          <div className="goals-metrics-tabs">
            <button
              className={`goals-metrics-tab ${viewMode === 'goals' ? 'active' : ''}`}
              onClick={() => setViewMode('goals')}
            >
              Goals
            </button>
            <button
              className={`goals-metrics-tab ${viewMode === 'metrics' ? 'active' : ''}`}
              onClick={() => setViewMode('metrics')}
            >
              All Metrics
            </button>
            <button
              className={`goals-metrics-tab ${viewMode === 'combined' ? 'active' : ''}`}
              onClick={() => setViewMode('combined')}
            >
              Combined
            </button>
          </div>
        </header>
        <div className="content-body">
          <div className="error-state">
            <AlertCircle size={32} />
            <h3>Unable to load metrics</h3>
            <p>{error}</p>
            <button className="btn primary" onClick={() => { loadCatalog() }}>
              <RefreshCw size={14} />
              Try Again
            </button>
          </div>
        </div>
      </>
    )
  }

  return (
    <>
      <header className="content-header">
        <h2>Goals & Metrics</h2>
        <div className="goals-metrics-tabs">
          <button
            className={`goals-metrics-tab ${viewMode === 'goals' ? 'active' : ''}`}
            onClick={() => setViewMode('goals')}
          >
            Goals
          </button>
          <button
            className={`goals-metrics-tab ${viewMode === 'metrics' ? 'active' : ''}`}
            onClick={() => setViewMode('metrics')}
          >
            All Metrics
          </button>
          <button
            className={`goals-metrics-tab ${viewMode === 'combined' ? 'active' : ''}`}
            onClick={() => setViewMode('combined')}
          >
            Combined
          </button>
        </div>
      </header>
      <div className="content-body">
        {viewMode === 'goals' && (
          <GoalsView
            structure={structure}
            domainGoals={domainGoals}
            bets={bets}
            products={products}
            previews={previews}
            linkingGoal={linkingGoal}
            setLinkingGoal={setLinkingGoal}
            onNavigate={onNavigate}
            editingDomain={editingDomain}
            setEditingDomain={setEditingDomain}
            handleSaveGoals={handleSaveGoals}
            getBetsForGoal={getBetsForGoal}
            getProductsForGoal={getProductsForGoal}
            getUnlinkedBets={getUnlinkedBets}
            getUnlinkedProducts={getUnlinkedProducts}
            linkBetToGoal={linkBetToGoal}
            unlinkBet={unlinkBet}
            linkProductToGoal={linkProductToGoal}
            unlinkProduct={unlinkProduct}
            totalGoals={totalGoals}
          />
        )}
        {viewMode === 'metrics' && catalog && (
          <MetricsView
            catalog={catalog}
            previews={previews}
            favorites={favorites}
            showFavoritesOnly={showFavoritesOnly}
            setShowFavoritesOnly={setShowFavoritesOnly}
            metricsSearchQuery={metricsSearchQuery}
            setMetricsSearchQuery={setMetricsSearchQuery}
            toggleFavorite={toggleFavorite}
            loadCatalog={loadCatalog}
            products={products}
            goalFilter={goalFilter}
            setGoalFilter={setGoalFilter}
            domainGoals={domainGoals}
            expandedMetricCard={expandedMetricCard}
            setExpandedMetricCard={setExpandedMetricCard}
          />
        )}
        {viewMode === 'combined' && catalog && (
          <CombinedView
            structure={structure}
            domainGoals={domainGoals}
            bets={bets}
            products={products}
            previews={previews}
            catalog={catalog}
            favorites={favorites}
            toggleFavorite={toggleFavorite}
            linkingGoal={linkingGoal}
            setLinkingGoal={setLinkingGoal}
            onNavigate={onNavigate}
            editingDomain={editingDomain}
            setEditingDomain={setEditingDomain}
            handleSaveGoals={handleSaveGoals}
            getBetsForGoal={getBetsForGoal}
            getProductsForGoal={getProductsForGoal}
            getUnlinkedBets={getUnlinkedBets}
            getUnlinkedProducts={getUnlinkedProducts}
            linkBetToGoal={linkBetToGoal}
            unlinkBet={unlinkBet}
            linkProductToGoal={linkProductToGoal}
            unlinkProduct={unlinkProduct}
            expandedMetricCard={expandedMetricCard}
            setExpandedMetricCard={setExpandedMetricCard}
          />
        )}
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

// ===== Goals View =====
function GoalsView(props) {
  const {
    structure,
    domainGoals,
    bets,
    products,
    previews,
    linkingGoal,
    setLinkingGoal,
    onNavigate,
    editingDomain,
    setEditingDomain,
    handleSaveGoals,
    getBetsForGoal,
    getProductsForGoal,
    getUnlinkedBets,
    getUnlinkedProducts,
    linkBetToGoal,
    unlinkBet,
    linkProductToGoal,
    unlinkProduct,
    totalGoals
  } = props

  return (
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
                  const linkedProducts = getProductsForGoal(domain.name, goal.id)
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
                                onClick={(e) => {
                                  e.stopPropagation()
                                  linkBetToGoal(bet, goal.id)
                                }}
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
                                onClick={(e) => {
                                  e.stopPropagation()
                                  linkProductToGoal(product, goal.id, domain.name)
                                }}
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
                              <span>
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
  )
}

// ===== Metrics View =====
function MetricsView(props) {
  const {
    catalog,
    previews,
    favorites,
    showFavoritesOnly,
    setShowFavoritesOnly,
    metricsSearchQuery,
    setMetricsSearchQuery,
    toggleFavorite,
    loadCatalog,
    products,
    goalFilter,
    setGoalFilter,
    domainGoals,
    expandedMetricCard,
    setExpandedMetricCard
  } = props

  const allMetrics = catalog?.metrics || []

  // Get all goals for filter dropdown
  const allGoals = []
  Object.entries(domainGoals).forEach(([domain, goals]) => {
    goals.forEach(goal => {
      allGoals.push({ ...goal, domain })
    })
  })

  const filteredMetrics = allMetrics
    .filter(m => {
      if (showFavoritesOnly && !favorites.includes(m.name)) return false
      if (metricsSearchQuery) {
        const query = metricsSearchQuery.toLowerCase()
        if (!(m.name.toLowerCase().includes(query) ||
              (m.label && m.label.toLowerCase().includes(query)) ||
              (m.description && m.description.toLowerCase().includes(query)))) {
          return false
        }
      }
      if (goalFilter !== 'all') {
        const linkedProduct = products.find(p => p.id === m.name && p.goalId)
        if (!linkedProduct || linkedProduct.goalId !== goalFilter) return false
      }
      return true
    })
    .sort((a, b) => {
      const aFav = favorites.includes(a.name) ? 0 : 1
      const bFav = favorites.includes(b.name) ? 0 : 1
      return aFav - bFav
    })

  return (
    <div className="metrics-page">
      <div className="metrics-header">
        <div className="metrics-title">
          <BarChart3 size={24} />
          <h1>All Metrics</h1>
        </div>
        <p className="metrics-subtitle">
          {allMetrics.length} metrics from{' '}
          <a
            href="https://ghe.spotify.net/pm-os/metrics"
            target="_blank"
            rel="noopener noreferrer"
            className="metrics-link"
          >
            dbt semantic layer
          </a>
        </p>
        <div className="metrics-toolbar">
          <div className="metrics-search">
            <Search size={16} />
            <input
              type="text"
              placeholder="Search metrics..."
              value={metricsSearchQuery}
              onChange={e => setMetricsSearchQuery(e.target.value)}
            />
          </div>
          {allGoals.length > 0 && (
            <select
              className="metrics-filter-select"
              value={goalFilter}
              onChange={e => setGoalFilter(e.target.value)}
            >
              <option value="all">All goals</option>
              {allGoals.map(goal => (
                <option key={goal.id} value={goal.id}>
                  {goal.title}
                </option>
              ))}
            </select>
          )}
          <button
            className={`metrics-favorite-filter${showFavoritesOnly ? ' active' : ''}`}
            onClick={() => setShowFavoritesOnly(!showFavoritesOnly)}
          >
            <Star size={16} />
            Favorites{favorites.length > 0 ? ` (${favorites.length})` : ''}
          </button>
          <button className="metrics-refresh" onClick={loadCatalog}>
            <RefreshCw size={16} />
            Refresh
          </button>
        </div>
      </div>

      <div className="metrics-grid">
        {filteredMetrics.map(metric => (
          <MetricCard
            key={metric.name}
            metric={metric}
            preview={previews[metric.name]}
            isFavorite={favorites.includes(metric.name)}
            onToggleFavorite={toggleFavorite}
            isExpanded={expandedMetricCard === metric.name}
            onToggleExpand={(expanded) => setExpandedMetricCard(expanded ? metric.name : null)}
          />
        ))}
        {filteredMetrics.length === 0 && (
          <div className="metrics-empty">
            {metricsSearchQuery ? `No metrics match "${metricsSearchQuery}"` : 'No metrics found'}
          </div>
        )}
      </div>
    </div>
  )
}

// ===== Combined View =====
function CombinedView(props) {
  return (
    <div className="combined-view">
      <GoalsView {...props} />
      <div className="combined-view-divider" />
      <MetricsView {...props} />
    </div>
  )
}

// ===== MetricCard Component (extracted from MetricsPage) =====
function MetricCard({ metric, preview, isFavorite, onToggleFavorite, isExpanded, onToggleExpand }) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [results, setResults] = useState(null)
  const [viewMode, setViewMode] = useState('line')
  const chartRef = useRef(null)

  const [selectedDimension, setSelectedDimension] = useState('')
  const [timeGrain, setTimeGrain] = useState('month')
  const [dateRange, setDateRange] = useState('last_12_months')

  const categoricalDimensions = metric.dimensions?.filter(d => d.type === 'categorical') || []
  const isDerived = metric.type === 'derived'
  const trend = calculateTrend(preview, metric.name)

  const runQuery = async () => {
    setLoading(true)
    setError(null)

    try {
      const response = await fetch('/api/metrics/dbt/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          metricName: metric.name,
          dimensions: selectedDimension ? [selectedDimension] : [],
          timeGrain,
          dateRange,
          filters: []
        })
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || 'Query failed')
      }

      setResults(data)
      onToggleExpand(true)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  const exportCSV = () => {
    if (!results || !results.rows?.length) return

    const headers = results.columns.join(',')
    const rows = results.rows.map(row =>
      results.columns.map(col => {
        const val = row[col]
        if (val && typeof val === 'object' && val.value) return val.value
        if (typeof val === 'string' && val.includes(',')) return `"${val}"`
        return val ?? ''
      }).join(',')
    )

    const csv = [headers, ...rows].join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${metric.name}_${dateRange}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const exportPNG = async () => {
    if (!chartRef.current) return

    try {
      const html2canvas = (await import('html2canvas')).default
      const canvas = await html2canvas(chartRef.current, {
        backgroundColor: '#1a1a1a',
        scale: 2
      })

      const url = canvas.toDataURL('image/png')
      const a = document.createElement('a')
      a.href = url
      a.download = `${metric.name}_${dateRange}.png`
      a.click()
    } catch (e) {
      console.error('Failed to export PNG:', e)
    }
  }

  const normalizeChartData = (rows) => {
    return rows.slice(0, 100).map(row => {
      const normalized = { ...row }
      if (normalized.period && typeof normalized.period === 'object' && normalized.period.value) {
        normalized.period = normalized.period.value
      }
      return normalized
    })
  }

  const CHART_COLORS = [
    '#1db954', '#e74c3c', '#3498db', '#f39c12', '#9b59b6',
    '#1abc9c', '#e91e63', '#00bcd4', '#ff5722', '#607d8b'
  ]

  const getUniqueGroups = (rows, dimensionCol) => {
    const groups = new Set()
    rows.forEach(row => {
      let val = row[dimensionCol]
      if (val && typeof val === 'object' && val.value) val = val.value
      if (val !== null && val !== undefined) groups.add(String(val))
    })
    return Array.from(groups).sort()
  }

  const pivotDataForChart = (rows, periodCol, metricCol, dimensionCol) => {
    const pivoted = {}
    rows.forEach(row => {
      let period = row[periodCol]
      if (period && typeof period === 'object' && period.value) period = period.value

      let group = row[dimensionCol]
      if (group && typeof group === 'object' && group.value) group = group.value
      group = String(group ?? 'Unknown')

      const value = row[metricCol]

      if (!pivoted[period]) {
        pivoted[period] = { [periodCol]: period }
      }
      pivoted[period][group] = typeof value === 'number' ? value : (parseFloat(value) || 0)
    })
    return Object.values(pivoted).sort((a, b) => String(a[periodCol]).localeCompare(String(b[periodCol])))
  }

  const pivotDataForTable = (rows, periodCol, metricCol, dimensionCol) => {
    const groups = getUniqueGroups(rows, dimensionCol)
    const pivotedData = pivotDataForChart(rows, periodCol, metricCol, dimensionCol)
    return { groups, pivotedData }
  }

  const renderChart = () => {
    if (!results || !results.rows?.length) return null

    const metricCol = metric.name
    const periodCol = 'period'
    const hasGrouping = !!selectedDimension

    if (hasGrouping) {
      const normalizedRows = normalizeChartData(results.rows)
      const groups = getUniqueGroups(normalizedRows, selectedDimension)
      const chartData = pivotDataForChart(normalizedRows, periodCol, metricCol, selectedDimension)

      if (viewMode === 'bar') {
        return (
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#333" />
              <XAxis
                dataKey={periodCol}
                tick={{ fill: '#999', fontSize: 11 }}
                tickFormatter={formatPeriod}
              />
              <YAxis tick={{ fill: '#999', fontSize: 11 }} />
              <Tooltip
                contentStyle={{ background: '#1a1a1a', border: '1px solid #333' }}
                labelFormatter={formatPeriod}
              />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {groups.map((group, i) => (
                <Bar
                  key={group}
                  dataKey={group}
                  stackId="stack"
                  fill={CHART_COLORS[i % CHART_COLORS.length]}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        )
      }

      return (
        <ResponsiveContainer width="100%" height={300}>
          <LineChart data={chartData}>
            <CartesianGrid strokeDasharray="3 3" stroke="#333" />
            <XAxis
              dataKey={periodCol}
              tick={{ fill: '#999', fontSize: 11 }}
              tickFormatter={formatPeriod}
            />
            <YAxis tick={{ fill: '#999', fontSize: 11 }} />
            <Tooltip
              contentStyle={{ background: '#1a1a1a', border: '1px solid #333' }}
              labelFormatter={formatPeriod}
            />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            {groups.map((group, i) => (
              <Line
                key={group}
                type="monotone"
                dataKey={group}
                stroke={CHART_COLORS[i % CHART_COLORS.length]}
                strokeWidth={2}
                dot={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      )
    }

    const chartData = normalizeChartData(results.rows)

    if (viewMode === 'bar') {
      return (
        <ResponsiveContainer width="100%" height={250}>
          <BarChart data={chartData}>
            <CartesianGrid strokeDasharray="3 3" stroke="#333" />
            <XAxis
              dataKey={periodCol}
              tick={{ fill: '#999', fontSize: 11 }}
              tickFormatter={formatPeriod}
            />
            <YAxis tick={{ fill: '#999', fontSize: 11 }} />
            <Tooltip
              contentStyle={{ background: '#1a1a1a', border: '1px solid #333' }}
              labelFormatter={formatPeriod}
            />
            <Bar dataKey={metricCol} fill="#1db954" />
          </BarChart>
        </ResponsiveContainer>
      )
    }

    return (
      <ResponsiveContainer width="100%" height={250}>
        <LineChart data={chartData}>
          <CartesianGrid strokeDasharray="3 3" stroke="#333" />
          <XAxis
            dataKey={periodCol}
            tick={{ fill: '#999', fontSize: 11 }}
            tickFormatter={formatPeriod}
          />
          <YAxis tick={{ fill: '#999', fontSize: 11 }} />
          <Tooltip
            contentStyle={{ background: '#1a1a1a', border: '1px solid #333' }}
            labelFormatter={formatPeriod}
          />
          <Line
            type="monotone"
            dataKey={metricCol}
            stroke="#1db954"
            strokeWidth={2}
            dot={false}
          />
        </LineChart>
      </ResponsiveContainer>
    )
  }

  const renderTable = () => {
    if (!results || !results.rows?.length) return null

    const metricCol = metric.name
    const periodCol = 'period'
    const hasGrouping = !!selectedDimension

    if (hasGrouping) {
      const normalizedRows = normalizeChartData(results.rows)
      const { groups, pivotedData } = pivotDataForTable(normalizedRows, periodCol, metricCol, selectedDimension)

      return (
        <div className="results-table-container">
          <table className="results-table pivot-table">
            <thead>
              <tr>
                <th>{periodCol}</th>
                {groups.map(group => (
                  <th key={group} className="pivot-header">{group}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pivotedData.slice(0, 50).map((row, i) => (
                <tr key={i}>
                  <td className="pivot-row-header">{formatPeriod(row[periodCol])}</td>
                  {groups.map(group => (
                    <td key={group} className="pivot-value">
                      {row[group] !== undefined ? formatValue(row[group]) : '-'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    }

    return (
      <div className="results-table-container">
        <table className="results-table">
          <thead>
            <tr>
              {results.columns.map(col => (
                <th key={col}>{col}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {results.rows.slice(0, 50).map((row, i) => (
              <tr key={i}>
                {results.columns.map(col => (
                  <td key={col}>{formatValue(row[col])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }

  const renderSparkline = () => {
    if (!preview || !preview.rows?.length) return null

    const data = normalizeChartData(preview.rows)
    const metricCol = metric.name

    return (
      <div className="metric-sparkline">
        <ResponsiveContainer width={80} height={32}>
          <LineChart data={data}>
            <Line
              type="monotone"
              dataKey={metricCol}
              stroke="#1db954"
              strokeWidth={1.5}
              dot={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    )
  }

  return (
    <div className={`metric-card ${isExpanded ? 'expanded' : ''} ${isDerived ? 'derived' : ''}`}>
      <div className="metric-card-header" onClick={() => onToggleExpand(!isExpanded)}>
        <button
          className={`metric-favorite-btn${isFavorite ? ' active' : ''}`}
          onClick={(e) => { e.stopPropagation(); onToggleFavorite(metric.name) }}
          title={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
        >
          <Star size={16} fill={isFavorite ? 'currentColor' : 'none'} />
        </button>
        <div className="metric-card-icon">
          <Target size={18} />
        </div>
        <div className="metric-card-info">
          <div className="metric-card-title-row">
            <h3>{metric.label || metric.name}</h3>
            {isDerived && <span className="metric-badge derived">Derived</span>}
            {trend && (
              <span className={`metric-trend ${trend.direction}`}>
                {trend.direction === 'up' ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
                {trend.percent}%
              </span>
            )}
          </div>
          <p>{metric.description}</p>
          {isDerived && metric.type_params?.expr && (
            <p className="metric-formula">
              <code>{metric.type_params.expr}</code>
            </p>
          )}
        </div>
        {renderSparkline()}
        <button className="metric-card-toggle">
          {isExpanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </button>
      </div>

      {isExpanded && (
        <div className="metric-card-body">
          <div className="metric-config">
            {categoricalDimensions.length > 0 && (
              <div className="config-field">
                <label>Group by</label>
                <select
                  value={selectedDimension}
                  onChange={e => setSelectedDimension(e.target.value)}
                >
                  <option value="">No grouping</option>
                  {categoricalDimensions.map(dim => (
                    <option key={dim.name} value={dim.name}>{dim.name}</option>
                  ))}
                </select>
              </div>
            )}
            <div className="config-field">
              <label>Time grain</label>
              <select value={timeGrain} onChange={e => setTimeGrain(e.target.value)}>
                <option value="day">Day</option>
                <option value="week">Week</option>
                <option value="month">Month</option>
                <option value="quarter">Quarter</option>
              </select>
            </div>
            <div className="config-field">
              <label>Date range</label>
              <select value={dateRange} onChange={e => setDateRange(e.target.value)}>
                <option value="last_30_days">Last 30 days</option>
                <option value="last_90_days">Last 90 days</option>
                <option value="last_12_months">Last 12 months</option>
                <option value="last_24_months">Last 24 months</option>
                <option value="all_time">All time</option>
              </select>
            </div>
            <button
              className="btn-run"
              onClick={runQuery}
              disabled={loading}
            >
              {loading ? <Loader2 size={14} className="spin" /> : <Play size={14} />}
              {loading ? 'Running...' : 'Run'}
            </button>
          </div>

          {error && (
            <div className="metric-error">
              <AlertCircle size={14} />
              {error}
            </div>
          )}

          {results && (
            <div className="metric-results">
              <div className="results-header">
                <span className="results-count">{results.totalRows} rows</span>
                <div className="results-actions">
                  <div className="view-toggle">
                    <button
                      className={viewMode === 'line' ? 'active' : ''}
                      onClick={() => setViewMode('line')}
                      title="Line Chart"
                    >
                      <TrendingUp size={14} />
                    </button>
                    <button
                      className={viewMode === 'bar' ? 'active' : ''}
                      onClick={() => setViewMode('bar')}
                      title="Bar Chart"
                    >
                      <BarChart3 size={14} />
                    </button>
                    <button
                      className={viewMode === 'table' ? 'active' : ''}
                      onClick={() => setViewMode('table')}
                      title="Table"
                    >
                      <Table size={14} />
                    </button>
                  </div>
                  <div className="export-buttons">
                    <button onClick={exportCSV} title="Export CSV">
                      <Download size={14} />
                      CSV
                    </button>
                    {viewMode !== 'table' && (
                      <button onClick={exportPNG} title="Export PNG">
                        <Image size={14} />
                        PNG
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <div className="results-chart" ref={chartRef}>
                {viewMode === 'table' ? renderTable() : renderChart()}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function calculateTrend(preview, metricName) {
  if (!preview || !preview.rows || preview.rows.length < 2) return null

  const rows = preview.rows
  const latest = rows[rows.length - 1]?.[metricName]
  const previous = rows[rows.length - 2]?.[metricName]

  if (typeof latest !== 'number' || typeof previous !== 'number' || previous === 0) {
    return null
  }

  const change = ((latest - previous) / previous) * 100
  return {
    direction: change >= 0 ? 'up' : 'down',
    percent: Math.abs(change).toFixed(1)
  }
}

function formatPeriod(value) {
  if (!value) return ''
  if (typeof value === 'object' && value.value) {
    return value.value.substring(0, 10)
  }
  return String(value).substring(0, 10)
}

function formatValue(value) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'object' && value.value) {
    return value.value
  }
  if (typeof value === 'number') {
    return value.toLocaleString()
  }
  return String(value)
}

export default GoalsMetricsPage
