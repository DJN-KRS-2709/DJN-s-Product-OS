import { useState, useEffect, useCallback, useRef } from 'react'
import { BarChart3, RefreshCw, AlertCircle, Loader2, CheckCircle, XCircle, Clock, Filter, FileCode, Plus, Trash2, Package, X, Database, Settings, Play, Table, TrendingUp, Pencil, Check, Target, AlertTriangle } from 'lucide-react'
import { BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts'
import NotebookViewer from './NotebookViewer'
import PythonEditor, { validatePythonCode, normalizeIndentation } from './PythonEditor'

// Built-in Netsuite Gateway product
const NETSUITE_PRODUCT = {
  id: 'netsuite-gateway',
  name: 'Netsuite Gateway',
  description: 'Export metrics from Netsuite Gateway API',
  isBuiltIn: true,
  sources: [
    {
      id: 'exports',
      name: 'Exports',
      type: 'grpc',
      config: {
        endpoint: '/api/metrics/netsuite-exports'
      }
    }
  ],
  createdAt: '2024-01-01T00:00:00.000Z'
}

function generateId() {
  return Math.random().toString(36).substring(2, 15)
}

// Ensure built-in product is present in data
function ensureBuiltInProduct(data) {
  const products = data?.products || []
  const hasBuiltIn = products.some(p => p.id === NETSUITE_PRODUCT.id)
  if (!hasBuiltIn) {
    return {
      ...data,
      products: [NETSUITE_PRODUCT, ...products],
      activeProductId: data?.activeProductId || NETSUITE_PRODUCT.id
    }
  }
  return data
}

function MetricsPage() {
  const [productsData, setProductsData] = useState({ products: [NETSUITE_PRODUCT], activeProductId: NETSUITE_PRODUCT.id })
  const [loading, setLoading] = useState(true)
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [deleteConfirm, setDeleteConfirm] = useState(null)
  const [allGoals, setAllGoals] = useState([]) // All goals across domains

  // Load products and goals on mount
  useEffect(() => {
    const loadData = async () => {
      try {
        // Load products
        const prodResponse = await fetch('/api/metrics/products')
        if (prodResponse.ok) {
          const data = await prodResponse.json()
          setProductsData(ensureBuiltInProduct(data))
        }

        // Load structure to get all goals
        const structResponse = await fetch('/api/structure')
        if (structResponse.ok) {
          const structure = await structResponse.json()
          const goals = []
          for (const domain of structure.domains || []) {
            for (const goal of domain.goals || []) {
              goals.push({ ...goal, domain: domain.name })
            }
          }
          setAllGoals(goals)
        }
      } catch (e) {
        console.error('Failed to load data:', e)
      } finally {
        setLoading(false)
      }
    }
    loadData()
  }, [])

  // Save products to server
  const saveProducts = useCallback(async (data) => {
    try {
      await fetch('/api/metrics/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      })
    } catch (e) {
      console.error('Failed to save products:', e)
    }
  }, [])

  const products = productsData.products
  const activeProduct = products.find(p => p.id === productsData.activeProductId) || products[0]

  const setActiveProduct = (productId) => {
    const newData = { ...productsData, activeProductId: productId }
    setProductsData(newData)
    saveProducts(newData)
  }

  const addProduct = (product) => {
    const newProduct = {
      ...product,
      id: generateId(),
      sources: [],
      createdAt: new Date().toISOString()
    }
    const newData = {
      products: [...productsData.products, newProduct],
      activeProductId: newProduct.id
    }
    setProductsData(newData)
    saveProducts(newData)
    setShowCreateModal(false)
  }

  const deleteProduct = (productId) => {
    const newProducts = productsData.products.filter(p => p.id !== productId)
    const newActiveId = productsData.activeProductId === productId
      ? newProducts[0]?.id
      : productsData.activeProductId
    const newData = { products: newProducts, activeProductId: newActiveId }
    setProductsData(newData)
    saveProducts(newData)
    setDeleteConfirm(null)
  }

  const addSource = (productId, source) => {
    const newSource = {
      ...source,
      id: generateId(),
      createdAt: new Date().toISOString()
    }
    const newProducts = productsData.products.map(p =>
      p.id === productId
        ? { ...p, sources: [...(p.sources || []), newSource] }
        : p
    )
    const newData = { ...productsData, products: newProducts }
    setProductsData(newData)
    saveProducts(newData)
  }

  const updateSource = (productId, sourceId, updates) => {
    const newProducts = productsData.products.map(p =>
      p.id === productId
        ? {
            ...p,
            sources: p.sources.map(s =>
              s.id === sourceId ? { ...s, ...updates } : s
            )
          }
        : p
    )
    const newData = { ...productsData, products: newProducts }
    setProductsData(newData)
    saveProducts(newData)
  }

  const deleteSource = (productId, sourceId) => {
    const newProducts = productsData.products.map(p =>
      p.id === productId
        ? { ...p, sources: p.sources.filter(s => s.id !== sourceId) }
        : p
    )
    const newData = { ...productsData, products: newProducts }
    setProductsData(newData)
    saveProducts(newData)
  }

  const updateProduct = (productId, updates) => {
    const newProducts = productsData.products.map(p =>
      p.id === productId ? { ...p, ...updates } : p
    )
    const newData = { ...productsData, products: newProducts }
    setProductsData(newData)
    saveProducts(newData)
  }

  if (loading) {
    return (
      <div className="metrics-page-container">
        <div className="metrics-loading">
          <Loader2 className="spinner" size={24} />
          Loading products...
        </div>
      </div>
    )
  }

  return (
    <div className="metrics-page-container">
      <ProductSidebar
        products={products}
        activeProductId={activeProduct?.id}
        onSelectProduct={setActiveProduct}
        onCreateProduct={() => setShowCreateModal(true)}
        onDeleteProduct={(id) => setDeleteConfirm(id)}
      />
      <div className="metrics-main">
        {activeProduct?.id === 'netsuite-gateway' ? (
          <NetsuiteGatewayDashboard />
        ) : (
          <ProductDashboard
            product={activeProduct}
            onAddSource={(source) => addSource(activeProduct.id, source)}
            onUpdateSource={(sourceId, updates) => updateSource(activeProduct.id, sourceId, updates)}
            onDeleteSource={(sourceId) => deleteSource(activeProduct.id, sourceId)}
            onUpdateProduct={(updates) => updateProduct(activeProduct.id, updates)}
            goals={allGoals}
          />
        )}
      </div>
      {showCreateModal && (
        <CreateProductModal
          onClose={() => setShowCreateModal(false)}
          onCreate={addProduct}
          goals={allGoals}
        />
      )}
      {deleteConfirm && (
        <DeleteConfirmModal
          product={products.find(p => p.id === deleteConfirm)}
          onClose={() => setDeleteConfirm(null)}
          onConfirm={() => deleteProduct(deleteConfirm)}
        />
      )}
    </div>
  )
}

function ProductSidebar({ products, activeProductId, onSelectProduct, onCreateProduct, onDeleteProduct }) {
  return (
    <div className="metrics-sidebar">
      <div className="metrics-sidebar-header">
        <h2>Products</h2>
        <button className="metrics-sidebar-add" onClick={onCreateProduct} title="Add Product">
          <Plus size={18} />
        </button>
      </div>
      <ul className="metrics-product-list">
        {products.map(product => (
          <li
            key={product.id}
            className={`metrics-product-item ${product.id === activeProductId ? 'active' : ''}`}
            onClick={() => onSelectProduct(product.id)}
          >
            <Package size={16} />
            <span className="metrics-product-name">{product.name}</span>
            {!product.isBuiltIn && (
              <button
                className="metrics-product-delete"
                onClick={(e) => {
                  e.stopPropagation()
                  onDeleteProduct(product.id)
                }}
                title="Delete Product"
              >
                <Trash2 size={14} />
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

function CreateProductModal({ onClose, onCreate, goals = [] }) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [goalId, setGoalId] = useState('')

  const handleSubmit = (e) => {
    e.preventDefault()
    if (name.trim()) {
      const product = { name: name.trim(), description: description.trim() }
      if (goalId && goalId.includes(':')) {
        const [domain, id] = goalId.split(':')
        product.goalId = id
        product.goalDomain = domain
      }
      onCreate(product)
    }
  }

  const activeGoals = goals.filter(g => g.status === 'active')

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Create Product</h2>
          <button className="modal-close" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-field">
              <label htmlFor="product-name">Name</label>
              <input
                id="product-name"
                type="text"
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="e.g., Payments API"
                autoFocus
              />
            </div>
            <div className="form-field">
              <label htmlFor="product-description">Description</label>
              <textarea
                id="product-description"
                value={description}
                onChange={e => setDescription(e.target.value)}
                placeholder="What metrics will this product track?"
                rows={3}
              />
            </div>
            {activeGoals.length > 0 && (
              <div className="form-field">
                <label htmlFor="product-goal">Link to Goal</label>
                <select
                  id="product-goal"
                  value={goalId}
                  onChange={e => setGoalId(e.target.value)}
                >
                  <option value="">No goal linked</option>
                  {activeGoals.map(goal => (
                    <option key={`${goal.domain}:${goal.id}`} value={`${goal.domain}:${goal.id}`}>
                      {goal.domain}: {goal.title}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
          <div className="modal-footer">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={!name.trim()}>
              Create Product
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function DeleteConfirmModal({ product, onClose, onConfirm }) {
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content modal-small" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Delete Product</h2>
          <button className="modal-close" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        <div className="modal-body">
          <p>Are you sure you want to delete <strong>{product?.name}</strong>?</p>
          <p className="text-muted">This action cannot be undone.</p>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn-danger" onClick={onConfirm}>
            Delete
          </button>
        </div>
      </div>
    </div>
  )
}

function ProductDashboard({ product, onAddSource, onUpdateSource, onDeleteSource, onUpdateProduct, goals = [] }) {
  const [showAddSource, setShowAddSource] = useState(false)
  const [editingSource, setEditingSource] = useState(null)
  const [deleteConfirm, setDeleteConfirm] = useState(null)
  const [editingDescription, setEditingDescription] = useState(false)
  const [descriptionValue, setDescriptionValue] = useState(product?.description || '')

  const activeGoals = goals.filter(g => g.status === 'active')
  const linkedGoal = goals.find(g => g.id === product?.goalId)

  const sources = product?.sources || []

  const handleSaveSource = (source) => {
    if (editingSource) {
      onUpdateSource(editingSource.id, source)
      setEditingSource(null)
    } else {
      onAddSource(source)
      setShowAddSource(false)
    }
  }

  const handleSaveDescription = () => {
    onUpdateProduct({ description: descriptionValue })
    setEditingDescription(false)
  }

  const handleCancelDescription = () => {
    setDescriptionValue(product?.description || '')
    setEditingDescription(false)
  }

  return (
    <div className="metrics-page">
      <div className="metrics-header">
        <div className="metrics-title">
          <BarChart3 size={24} />
          <h1>{product?.name || 'Product'}</h1>
        </div>
        {editingDescription ? (
          <div className="description-edit">
            <textarea
              className="description-input"
              value={descriptionValue}
              onChange={(e) => setDescriptionValue(e.target.value)}
              placeholder="Add a description for this product..."
              rows={2}
              autoFocus
            />
            <div className="description-actions">
              <button className="btn-icon" onClick={handleSaveDescription} title="Save">
                <Check size={16} />
              </button>
              <button className="btn-icon" onClick={handleCancelDescription} title="Cancel">
                <X size={16} />
              </button>
            </div>
          </div>
        ) : (
          <p className="metrics-subtitle editable" onClick={() => setEditingDescription(true)}>
            {product?.description || 'Click to add description'}
            <Pencil size={14} className="edit-icon" />
          </p>
        )}
        {activeGoals.length > 0 && (
          <div className="product-goal-selector">
            <Target size={14} />
            <select
              value={product?.goalDomain && product?.goalId ? `${product.goalDomain}:${product.goalId}` : ''}
              onChange={(e) => {
                const value = e.target.value
                if (value && value.includes(':')) {
                  const [domain, id] = value.split(':')
                  onUpdateProduct({
                    goalId: id,
                    goalDomain: domain
                  })
                } else {
                  onUpdateProduct({
                    goalId: null,
                    goalDomain: null
                  })
                }
              }}
            >
              <option value="">No goal linked</option>
              {activeGoals.map(goal => (
                <option key={`${goal.domain}:${goal.id}`} value={`${goal.domain}:${goal.id}`}>
                  {goal.domain}: {goal.title}
                </option>
              ))}
            </select>
          </div>
        )}
        <button
          className="metrics-refresh"
          onClick={() => setShowAddSource(true)}
        >
          <Plus size={16} />
          Add Data Source
        </button>
      </div>

      {sources.length === 0 ? (
        <div className="metrics-empty-state">
          <Database size={48} className="metrics-empty-icon" />
          <h2>No data sources configured</h2>
          <p>Add data sources to start viewing metrics for this product.</p>
          <button className="btn-primary" onClick={() => setShowAddSource(true)}>
            <Plus size={16} />
            Add Data Source
          </button>
        </div>
      ) : (
        <div className="metrics-sources">
          <h2>Data Sources ({sources.length})</h2>
          <div className="source-grid">
            {sources.map(source => (
              <SourceCard
                key={source.id}
                source={source}
                onEdit={() => setEditingSource(source)}
                onDelete={() => setDeleteConfirm(source.id)}
                onUpdateHeight={(height, width) => onUpdateSource(source.id, { config: { ...source.config, cardHeight: height, cardWidth: width } })}
              />
            ))}
          </div>
        </div>
      )}

      {(showAddSource || editingSource) && (
        <SourceConfigModal
          source={editingSource}
          onClose={() => {
            setShowAddSource(false)
            setEditingSource(null)
          }}
          onSave={handleSaveSource}
        />
      )}

      {deleteConfirm && (
        <DeleteConfirmModal
          product={{ name: sources.find(s => s.id === deleteConfirm)?.name || 'this source' }}
          onClose={() => setDeleteConfirm(null)}
          onConfirm={() => {
            onDeleteSource(deleteConfirm)
            setDeleteConfirm(null)
          }}
        />
      )}
    </div>
  )
}

const PYTHON_TEMPLATE = `import pandas as pd
import requests
import subprocess
import json

# Example: Fetch Netsuite Gateway exports count
SERVICE_ACCOUNT = 'test-netsuite-gateway@netsuite-gateway-prod.iam.gserviceaccount.com'
AUDIENCE = 'http://netsuite-gateway-core'

# Get identity token
token = subprocess.run(
    ['gcloud', 'auth', 'print-identity-token',
     f'--impersonate-service-account={SERVICE_ACCOUNT}',
     f'--audiences={AUDIENCE}'],
    capture_output=True, text=True
).stdout.strip()

# Discover endpoint
discovery = subprocess.run(
    ['dig', '+short', 'SRV', '_grpc._tcp.netsuite-gateway-core.spotify.net'],
    capture_output=True, text=True
).stdout.strip()
parts = discovery.split()
endpoint = f"{parts[3].rstrip('.')}:{parts[2]}" if len(parts) >= 4 else 'netsuite-gateway-core.spotify.net:443'

# Fetch first page of exports
cmd = f'grpcurl -H "authorization: Bearer {token}" -d \\'{"page_size": 100}\\' {endpoint} spotify.netsuite.gateway.v1.NetsuiteGateway/ListExports'
result = subprocess.run(cmd, shell=True, capture_output=True, text=True)
data = json.loads(result.stdout)

# Convert to DataFrame
df = pd.DataFrame(data.get('exports', []))

# Assign result to df variable (required)`

const SOURCE_TYPES = [
  { id: 'lightdash', name: 'Lightdash', icon: BarChart3, description: 'Embed a Lightdash dashboard or chart' },
  { id: 'bigquery', name: 'BigQuery', icon: Database, description: 'Query data from Google BigQuery' },
  { id: 'python', name: 'Python', icon: FileCode, description: 'Run Python code that returns a DataFrame' }
]

const CHART_COLORS = ['#1db954', '#1ed760', '#169c46', '#0d5c2e', '#b3b3b3', '#535353']

function SourceCard({ source, onEdit, onDelete, onUpdateHeight }) {
  const typeInfo = SOURCE_TYPES.find(t => t.id === source.type) || SOURCE_TYPES[0]
  const Icon = typeInfo.icon
  const isLightdash = source.type === 'lightdash'
  const isBigQuery = source.type === 'bigquery'
  const isPython = source.type === 'python'

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [results, setResults] = useState(null)
  const [cachedAt, setCachedAt] = useState(null)
  const [viewMode, setViewMode] = useState('table') // 'table' | 'bar' | 'line' | 'pie'
  const [xColumn, setXColumn] = useState(null)
  const [yColumn, setYColumn] = useState(null)
  const [isResizing, setIsResizing] = useState(false)
  const [cardHeight, setCardHeight] = useState(source.config?.cardHeight || null)
  const [cardWidth, setCardWidth] = useState(source.config?.cardWidth || null)
  const cardRef = useRef(null)

  // Load cached results on mount
  useEffect(() => {
    const loadCache = async () => {
      try {
        const response = await fetch(`/api/metrics/cache/${source.id}`)
        const cached = await response.json()
        if (cached && cached.rows) {
          setResults(cached)
          setCachedAt(cached.cachedAt)
          // Auto-select columns for chart
          if (cached.columns && cached.columns.length >= 2) {
            const stringCol = cached.columns.find(c => cached.columnTypes?.[c] === 'string' || cached.columnTypes?.[c] === 'date')
            const numberCol = cached.columns.find(c => cached.columnTypes?.[c] === 'number')
            setXColumn(stringCol || cached.columns[0])
            setYColumn(numberCol || cached.columns[1])
          }
        }
      } catch (e) {
        // No cache, that's fine
      }
    }
    if (source.id && (isBigQuery || isPython)) {
      loadCache()
    }
  }, [source.id, isBigQuery, isPython])

  // Save results to cache
  const saveToCache = useCallback(async (data) => {
    try {
      const response = await fetch(`/api/metrics/cache/${source.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      })
      const result = await response.json()
      if (result.cachedAt) {
        setCachedAt(result.cachedAt)
      }
    } catch (e) {
      console.error('Failed to cache results:', e)
    }
  }, [source.id])

  // Handle vertical resize
  const handleResizeStart = useCallback((e, direction = 'vertical') => {
    e.preventDefault()
    setIsResizing(true)
    const startX = e.clientX
    const startY = e.clientY
    const startWidth = cardRef.current?.offsetWidth || 400
    const startHeight = cardRef.current?.offsetHeight || 300

    const handleMouseMove = (e) => {
      if (direction === 'vertical' || direction === 'both') {
        const newHeight = Math.max(200, startHeight + (e.clientY - startY))
        setCardHeight(newHeight)
      }
      if (direction === 'horizontal' || direction === 'both') {
        const newWidth = Math.max(300, startWidth + (e.clientX - startX))
        setCardWidth(newWidth)
      }
    }

    const handleMouseUp = () => {
      setIsResizing(false)
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
      // Save the new dimensions
      if (onUpdateHeight && cardRef.current) {
        onUpdateHeight(cardRef.current.offsetHeight, cardRef.current.offsetWidth)
      }
    }

    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)
  }, [onUpdateHeight])

  // Convert Lightdash URL to embed URL if needed
  const getEmbedUrl = (url) => {
    if (!url) return null
    if (url.includes('/embed/')) return url
    return url.replace('/dashboards/', '/embed/dashboards/')
      .replace('/saved/', '/embed/saved/')
  }

  const runQuery = async () => {
    if (!source.config?.query) return

    setLoading(true)
    setError(null)

    try {
      const response = await fetch('/api/metrics/bigquery', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: source.config.query,
          project: source.config.project
        })
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || 'Query failed')
      }

      setResults(data)
      saveToCache(data)

      // Auto-select columns for chart
      if (data.columns.length >= 2) {
        const stringCol = data.columns.find(c => data.columnTypes[c] === 'string' || data.columnTypes[c] === 'date')
        const numberCol = data.columns.find(c => data.columnTypes[c] === 'number')
        setXColumn(stringCol || data.columns[0])
        setYColumn(numberCol || data.columns[1])
      }
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  const runPython = async () => {
    if (!source.config?.code) return

    setLoading(true)
    setError(null)

    try {
      const response = await fetch('/api/metrics/python', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: source.config.code
        })
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || 'Python execution failed')
      }

      setResults(data)
      saveToCache(data)

      // Auto-select columns for chart
      if (data.columns && data.columns.length >= 2) {
        const stringCol = data.columns.find(c => data.columnTypes?.[c] === 'string' || data.columnTypes?.[c] === 'date')
        const numberCol = data.columns.find(c => data.columnTypes?.[c] === 'number')
        setXColumn(stringCol || data.columns[0])
        setYColumn(numberCol || data.columns[1])
      }
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  const renderChart = () => {
    if (!results || !xColumn || !yColumn) return null

    const chartData = results.rows.slice(0, 50) // Limit chart data

    if (viewMode === 'bar') {
      return (
        <ResponsiveContainer width="100%" height={300}>
          <BarChart data={chartData}>
            <CartesianGrid strokeDasharray="3 3" stroke="#333" />
            <XAxis dataKey={xColumn} tick={{ fill: '#999', fontSize: 11 }} />
            <YAxis tick={{ fill: '#999', fontSize: 11 }} />
            <Tooltip contentStyle={{ background: '#1a1a1a', border: '1px solid #333' }} />
            <Bar dataKey={yColumn} fill="#1db954" />
          </BarChart>
        </ResponsiveContainer>
      )
    }

    if (viewMode === 'line') {
      return (
        <ResponsiveContainer width="100%" height={300}>
          <LineChart data={chartData}>
            <CartesianGrid strokeDasharray="3 3" stroke="#333" />
            <XAxis dataKey={xColumn} tick={{ fill: '#999', fontSize: 11 }} />
            <YAxis tick={{ fill: '#999', fontSize: 11 }} />
            <Tooltip contentStyle={{ background: '#1a1a1a', border: '1px solid #333' }} />
            <Line type="monotone" dataKey={yColumn} stroke="#1db954" strokeWidth={2} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      )
    }

    if (viewMode === 'pie') {
      return (
        <ResponsiveContainer width="100%" height={300}>
          <PieChart>
            <Pie
              data={chartData}
              dataKey={yColumn}
              nameKey={xColumn}
              cx="50%"
              cy="50%"
              outerRadius={100}
              label={({ name, percent }) => `${name} (${(percent * 100).toFixed(0)}%)`}
              labelLine={false}
            >
              {chartData.map((_, index) => (
                <Cell key={`cell-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />
              ))}
            </Pie>
            <Tooltip contentStyle={{ background: '#1a1a1a', border: '1px solid #333' }} />
          </PieChart>
        </ResponsiveContainer>
      )
    }

    // Table view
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
            {results.rows.slice(0, 100).map((row, i) => (
              <tr key={i}>
                {results.columns.map(col => (
                  <td key={col}>{String(row[col] ?? '')}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {results.rows.length > 100 && (
          <div className="results-truncated">Showing 100 of {results.totalRows} rows</div>
        )}
      </div>
    )
  }

  const cardStyle = {}
  if (cardHeight) cardStyle.height = cardHeight
  if (cardWidth) cardStyle.width = cardWidth

  return (
    <div
      ref={cardRef}
      className={`source-card ${isLightdash || (isBigQuery && results) || (isPython && results) ? 'source-card-embed' : ''} ${isResizing ? 'resizing' : ''}`}
      style={Object.keys(cardStyle).length > 0 ? cardStyle : undefined}
    >
      <div className="source-card-header">
        <div className="source-card-icon">
          <Icon size={20} />
        </div>
        <div className="source-card-info">
          <h3>{source.name}</h3>
          <span className="source-type-badge">{typeInfo.name}</span>
        </div>
        <div className="source-card-actions">
          <button onClick={onEdit} title="Edit">
            <Settings size={16} />
          </button>
          <button onClick={onDelete} title="Delete" className="danger">
            <Trash2 size={16} />
          </button>
        </div>
      </div>

      {isLightdash && source.config?.url ? (
        <div className="source-embed-container">
          <iframe
            src={getEmbedUrl(source.config.url)}
            width="100%"
            height={source.config.height || 400}
            frameBorder="0"
            allowFullScreen
          />
          <div className="embed-fallback">
            <p>Dashboard not loading? <a href={source.config.url} target="_blank" rel="noopener noreferrer">Open in Lightdash</a></p>
          </div>
        </div>
      ) : (isBigQuery || isPython) ? (
        <>
          {!results && (
            <div className="source-card-config">
              {isBigQuery && (
                <div className="config-row">
                  <span className="config-label">Project:</span>
                  <span className="config-value">{source.config?.project || 'Default'}</span>
                </div>
              )}
              {isBigQuery && source.config?.query && (
                <div className="config-row">
                  <code className="config-query">{source.config.query.substring(0, 100)}{source.config.query.length > 100 ? '...' : ''}</code>
                </div>
              )}
              {isPython && source.config?.code && (
                <div className="config-row">
                  <code className="config-query">{source.config.code.split('\n').filter(l => !l.startsWith('#') && l.trim()).slice(0, 3).join('\n')}</code>
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="source-error">
              <AlertCircle size={16} />
              {error}
            </div>
          )}

          {results && results.rows && (
            <div className="source-results">
              <div className="results-toolbar">
                <div className="results-info">
                  {results.totalRows} rows{results.truncated ? ' (truncated)' : ''}
                  {cachedAt && (
                    <span className="cached-time" title={`Cached at ${new Date(cachedAt).toLocaleString()}`}>
                      · {formatRelativeTime(cachedAt)}
                    </span>
                  )}
                </div>
                <div className="view-toggle">
                  <button className={viewMode === 'table' ? 'active' : ''} onClick={() => setViewMode('table')} title="Table">
                    <Table size={16} />
                  </button>
                  <button className={viewMode === 'bar' ? 'active' : ''} onClick={() => setViewMode('bar')} title="Bar Chart">
                    <BarChart3 size={16} />
                  </button>
                  <button className={viewMode === 'line' ? 'active' : ''} onClick={() => setViewMode('line')} title="Line Chart">
                    <TrendingUp size={16} />
                  </button>
                </div>
                {viewMode !== 'table' && results.columns && results.columns.length >= 2 && (
                  <div className="column-selectors">
                    <select value={xColumn || ''} onChange={e => setXColumn(e.target.value)}>
                      {results.columns.map(col => (
                        <option key={col} value={col}>{col}</option>
                      ))}
                    </select>
                    <span>vs</span>
                    <select value={yColumn || ''} onChange={e => setYColumn(e.target.value)}>
                      {results.columns.map(col => (
                        <option key={col} value={col}>{col}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
              <div className="results-content">
                {renderChart()}
              </div>
            </div>
          )}

          {results && !results.rows && (
            <div className="source-card-config">
              <div className="config-row">
                <pre className="config-query" style={{ whiteSpace: 'pre-wrap' }}>{JSON.stringify(results.data || results.value, null, 2)}</pre>
              </div>
            </div>
          )}

          <div className="source-card-footer">
            <button
              className="btn-primary btn-small"
              onClick={isBigQuery ? runQuery : runPython}
              disabled={loading || (isBigQuery && !source.config?.query) || (isPython && !source.config?.code)}
            >
              {loading ? <Loader2 size={14} className="spin" /> : <Play size={14} />}
              {loading ? 'Running...' : results ? 'Refresh' : 'Run'}
            </button>
          </div>
        </>
      ) : (
        <div className="source-card-config">
          <p className="text-muted">Unknown source type</p>
        </div>
      )}
      <div
        className="resize-handle resize-handle-bottom"
        onMouseDown={(e) => handleResizeStart(e, 'vertical')}
        title="Drag to resize height"
      />
      <div
        className="resize-handle resize-handle-right"
        onMouseDown={(e) => handleResizeStart(e, 'horizontal')}
        title="Drag to resize width"
      />
      <div
        className="resize-handle resize-handle-corner"
        onMouseDown={(e) => handleResizeStart(e, 'both')}
        title="Drag to resize"
      />
    </div>
  )
}

function PythonValidation({ code }) {
  const errors = validatePythonCode(code || '')

  if (errors.length === 0) return null

  return (
    <div className="python-validation">
      {errors.map((error, i) => (
        <div key={i} className={`validation-message ${error.severity || 'error'}`}>
          {error.severity === 'warning' ? (
            <AlertTriangle size={14} />
          ) : (
            <AlertCircle size={14} />
          )}
          <span>
            {error.line > 0 && <strong>Line {error.line}: </strong>}
            {error.message}
          </span>
        </div>
      ))}
    </div>
  )
}

function SourceConfigModal({ source, onClose, onSave }) {
  const [name, setName] = useState(source?.name || '')
  const [type, setType] = useState(source?.type || 'lightdash')
  const [config, setConfig] = useState(source?.config || {})

  const handleSubmit = (e) => {
    e.preventDefault()
    if (name.trim()) {
      // Normalize Python code indentation before saving
      const finalConfig = type === 'python' && config.code
        ? { ...config, code: normalizeIndentation(config.code) }
        : config
      onSave({ name: name.trim(), type, config: finalConfig })
    }
  }

  const updateConfig = (key, value) => {
    setConfig(prev => ({ ...prev, [key]: value }))
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content modal-large" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h2>{source ? 'Edit Data Source' : 'Add Data Source'}</h2>
          <button className="modal-close" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-field">
              <label htmlFor="source-name">Name <span className="required">*</span></label>
              <input
                id="source-name"
                type="text"
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="e.g., Daily Revenue Query"
                autoFocus
                required
              />
            </div>

            <div className="form-field">
              <label>Source Type</label>
              <div className="source-type-selector">
                {SOURCE_TYPES.map(t => (
                  <button
                    key={t.id}
                    type="button"
                    className={`source-type-option ${type === t.id ? 'selected' : ''}`}
                    onClick={() => {
                      setType(t.id)
                      setConfig({})
                    }}
                  >
                    <t.icon size={20} />
                    <div className="source-type-text">
                      <span className="source-type-name">{t.name}</span>
                      <span className="source-type-desc">{t.description}</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {type === 'lightdash' && (
              <>
                <div className="form-field">
                  <label htmlFor="ld-url">Dashboard or Chart URL</label>
                  <input
                    id="ld-url"
                    type="text"
                    value={config.url || ''}
                    onChange={e => updateConfig('url', e.target.value)}
                    placeholder="https://app.lightdash.cloud/projects/.../dashboards/..."
                  />
                  <p className="form-help">
                    Paste the URL of a Lightdash dashboard or saved chart. For private dashboards, use the embed URL from Lightdash settings.
                  </p>
                </div>
                <div className="form-field">
                  <label htmlFor="ld-height">Height (px)</label>
                  <input
                    id="ld-height"
                    type="number"
                    value={config.height || 400}
                    onChange={e => updateConfig('height', parseInt(e.target.value) || 400)}
                    placeholder="400"
                  />
                </div>
              </>
            )}

            {type === 'bigquery' && (
              <>
                <div className="form-field">
                  <label htmlFor="bq-project">Project</label>
                  <input
                    id="bq-project"
                    type="text"
                    value={config.project || ''}
                    onChange={e => updateConfig('project', e.target.value)}
                    placeholder="fine-pm-em-staff"
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="bq-query">SQL Query</label>
                  <textarea
                    id="bq-query"
                    value={config.query || ''}
                    onChange={e => updateConfig('query', e.target.value)}
                    placeholder="SELECT * FROM `project.dataset.table` LIMIT 100"
                    rows={6}
                    className="code-textarea"
                  />
                </div>
              </>
            )}

            {type === 'python' && (
              <>
                <div className="form-field">
                  <label htmlFor="python-code">Python Code</label>
                  <PythonEditor
                    value={config.code || PYTHON_TEMPLATE}
                    onChange={(code) => updateConfig('code', code)}
                    height={300}
                  />
                  <PythonValidation code={config.code || PYTHON_TEMPLATE} />
                  <p className="form-help">
                    Write Python code that assigns a pandas DataFrame to <code>df</code>. You have access to <code>requests</code>, <code>subprocess</code>, <code>pandas</code>, and <code>json</code>.
                  </p>
                </div>
              </>
            )}
          </div>
          <div className="modal-footer">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={!name.trim()}>
              {source ? 'Save Changes' : 'Add Source'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function NetsuiteGatewayDashboard() {
  const [exports, setExports] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [refreshing, setRefreshing] = useState(false)
  const [filter, setFilter] = useState({ environment: 'all', type: 'all', status: 'all' })
  const [view, setView] = useState('summary')

  useEffect(() => {
    fetchExports()
  }, [])

  const fetchExports = async () => {
    try {
      setRefreshing(true)
      const response = await fetch('/api/metrics/netsuite-exports')
      if (!response.ok) throw new Error('Failed to fetch exports')
      const data = await response.json()
      setExports(data.exports || [])
      setError(null)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }

  // Compute statistics
  const stats = computeStats(exports)
  const byMonth = computeByMonth(exports)
  const byIntegration = computeByIntegration(exports)
  const filteredExports = filterExports(exports, filter)

  if (loading) {
    return (
      <div className="metrics-page">
        <div className="metrics-loading">
          <Loader2 className="spinner" size={24} />
          Fetching Netsuite Gateway exports...
        </div>
      </div>
    )
  }

  return (
    <div className="metrics-page">
      <div className="metrics-header">
        <div className="metrics-title">
          <BarChart3 size={24} />
          <h1>Netsuite Gateway Metrics</h1>
        </div>
        <p className="metrics-subtitle">
          Export activity from Netsuite Gateway API
        </p>
        <button
          className={`metrics-refresh ${refreshing ? 'refreshing' : ''}`}
          onClick={fetchExports}
          disabled={refreshing}
        >
          <RefreshCw size={16} className={refreshing ? 'spin' : ''} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="metrics-error">
          <AlertCircle size={20} />
          {error}
        </div>
      )}

      {/* Summary Cards */}
      <div className="metrics-cards">
        <div className="metrics-card">
          <div className="metrics-card-value">{stats.total.toLocaleString()}</div>
          <div className="metrics-card-label">Total Exports</div>
        </div>
        <div className="metrics-card success">
          <div className="metrics-card-value">{stats.successRate}%</div>
          <div className="metrics-card-label">Success Rate</div>
        </div>
        <div className="metrics-card">
          <div className="metrics-card-value">{stats.last30Days.toLocaleString()}</div>
          <div className="metrics-card-label">Last 30 Days</div>
        </div>
        <div className="metrics-card">
          <div className="metrics-card-value">{stats.integrations}</div>
          <div className="metrics-card-label">Integrations</div>
        </div>
      </div>

      {/* View Toggle */}
      <div className="metrics-view-toggle">
        <button
          className={view === 'summary' ? 'active' : ''}
          onClick={() => setView('summary')}
        >
          Summary
        </button>
        <button
          className={view === 'table' ? 'active' : ''}
          onClick={() => setView('table')}
        >
          Details
        </button>
        <button
          className={view === 'notebook' ? 'active' : ''}
          onClick={() => setView('notebook')}
        >
          <FileCode size={14} style={{ marginRight: 4 }} />
          Notebook
        </button>
      </div>

      {view === 'notebook' ? (
        <NotebookViewer notebookPath="/domains/booking/08_metrics_and_data/notebooks/netsuite_gateway_exports.ipynb" />
      ) : view === 'summary' ? (
        <>
          {/* Exports by Month */}
          <div className="metrics-section">
            <h2>Exports by Month (Last 12 Months)</h2>
            <div className="metrics-chart">
              {byMonth.slice(-12).map(({ month, count, maxCount }) => (
                <div key={month} className="metrics-bar-container">
                  <div className="metrics-bar-label">{month}</div>
                  <div className="metrics-bar-wrapper">
                    <div
                      className="metrics-bar"
                      style={{ width: `${(count / maxCount) * 100}%` }}
                    />
                    <span className="metrics-bar-value">{count}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* By Integration */}
          <div className="metrics-section">
            <h2>By Integration (Last 30 Days)</h2>
            <table className="metrics-table">
              <thead>
                <tr>
                  <th>Integration</th>
                  <th>Exports</th>
                  <th>Success</th>
                  <th>Failed</th>
                  <th>Last Export</th>
                </tr>
              </thead>
              <tbody>
                {byIntegration.map(row => (
                  <tr key={row.integration}>
                    <td className="integration-name">{row.integration}</td>
                    <td>{row.count}</td>
                    <td className="success">{row.success}</td>
                    <td className="error">{row.failed}</td>
                    <td className="date">{row.lastExport}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <>
          {/* Filters */}
          <div className="metrics-filters">
            <Filter size={16} />
            <select
              value={filter.environment}
              onChange={e => setFilter(f => ({ ...f, environment: e.target.value }))}
            >
              <option value="all">All Environments</option>
              <option value="PRODUCTION">Production</option>
              <option value="SANDBOX_2">Sandbox 2 (UAT)</option>
              <option value="SANDBOX_4">Sandbox 4 (Dev)</option>
            </select>
            <select
              value={filter.type}
              onChange={e => setFilter(f => ({ ...f, type: e.target.value }))}
            >
              <option value="all">All Types</option>
              <option value="JOURNAL_ENTRIES">Journal Entries</option>
              <option value="INVOICE">Invoices</option>
              <option value="CUSTOMER_PAYMENTS">Customer Payments</option>
              <option value="DEPOSIT">Deposits</option>
              <option value="CREDIT_MEMO">Credit Memos</option>
              <option value="PURCHASE_ORDER">Purchase Orders</option>
            </select>
            <select
              value={filter.status}
              onChange={e => setFilter(f => ({ ...f, status: e.target.value }))}
            >
              <option value="all">All Statuses</option>
              <option value="SUCCESS">Success</option>
              <option value="PARTIAL_SUCCESS">Partial Success</option>
              <option value="FAILURE">Failure</option>
            </select>
          </div>

          {/* Export Table */}
          <div className="metrics-section">
            <h2>Recent Exports ({filteredExports.length})</h2>
            <table className="metrics-table exports-table">
              <thead>
                <tr>
                  <th>Created</th>
                  <th>Integration</th>
                  <th>Type</th>
                  <th>Environment</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredExports.slice(0, 100).map(exp => (
                  <tr key={exp.export_id}>
                    <td className="date">{formatDate(exp.created_at)}</td>
                    <td className="integration-name">{extractIntegration(exp.created_by)}</td>
                    <td>{cleanType(exp.export_type)}</td>
                    <td>{cleanEnv(exp.target_environment)}</td>
                    <td>
                      <StatusBadge status={exp.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filteredExports.length > 100 && (
              <div className="metrics-table-footer">
                Showing 100 of {filteredExports.length} exports
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}

function StatusBadge({ status }) {
  const clean = status?.replace('EXPORT_STATUS_', '') || 'UNKNOWN'
  const icon = clean === 'SUCCESS' ? <CheckCircle size={14} /> :
               clean === 'FAILURE' ? <XCircle size={14} /> :
               <Clock size={14} />
  return (
    <span className={`status-badge ${clean.toLowerCase()}`}>
      {icon}
      {clean.replace('_', ' ')}
    </span>
  )
}

function computeStats(exports) {
  if (!exports.length) return { total: 0, successRate: 0, last30Days: 0, integrations: 0 }

  const thirtyDaysAgo = new Date()
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30)
  const cutoff = thirtyDaysAgo.toISOString()

  const recent = exports.filter(e => e.created_at > cutoff)
  const success = exports.filter(e => e.status === 'EXPORT_STATUS_SUCCESS').length
  const integrations = new Set(exports.map(e => extractIntegration(e.created_by))).size

  return {
    total: exports.length,
    successRate: Math.round((success / exports.length) * 100),
    last30Days: recent.length,
    integrations
  }
}

function computeByMonth(exports) {
  const counts = {}
  exports.forEach(e => {
    const month = e.created_at?.substring(0, 7)
    if (month) counts[month] = (counts[month] || 0) + 1
  })

  const sorted = Object.entries(counts)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, count]) => ({ month, count }))

  const maxCount = Math.max(...sorted.map(s => s.count), 1)
  return sorted.map(s => ({ ...s, maxCount }))
}

function computeByIntegration(exports) {
  const thirtyDaysAgo = new Date()
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30)
  const cutoff = thirtyDaysAgo.toISOString()

  const recent = exports.filter(e => e.created_at > cutoff)
  const byInt = {}

  recent.forEach(e => {
    const int = extractIntegration(e.created_by)
    if (!byInt[int]) byInt[int] = { count: 0, success: 0, failed: 0, lastExport: '' }
    byInt[int].count++
    if (e.status === 'EXPORT_STATUS_SUCCESS') byInt[int].success++
    if (e.status === 'EXPORT_STATUS_FAILURE') byInt[int].failed++
    if (e.created_at > byInt[int].lastExport) byInt[int].lastExport = e.created_at
  })

  return Object.entries(byInt)
    .map(([integration, data]) => ({
      integration,
      ...data,
      lastExport: data.lastExport.substring(0, 10)
    }))
    .sort((a, b) => b.count - a.count)
}

function filterExports(exports, filter) {
  return exports.filter(e => {
    if (filter.environment !== 'all' && !e.target_environment?.includes(filter.environment)) return false
    if (filter.type !== 'all' && !e.export_type?.includes(filter.type)) return false
    if (filter.status !== 'all' && !e.status?.includes(filter.status)) return false
    return true
  })
}

function extractIntegration(createdBy) {
  if (!createdBy) return 'unknown'
  return createdBy.split('@')[0]
}

function cleanType(type) {
  return type?.replace('EXPORT_TYPE_', '').replace(/_/g, ' ') || ''
}

function cleanEnv(env) {
  return env?.replace('NETSUITE_ENVIRONMENT_', '') || ''
}

function formatDate(dateStr) {
  if (!dateStr) return ''
  return dateStr.substring(0, 16).replace('T', ' ')
}

function formatRelativeTime(dateStr) {
  if (!dateStr) return ''
  const date = new Date(dateStr)
  const now = new Date()
  const diffMs = now - date
  const diffMins = Math.floor(diffMs / 60000)
  const diffHours = Math.floor(diffMs / 3600000)
  const diffDays = Math.floor(diffMs / 86400000)

  if (diffMins < 1) return 'just now'
  if (diffMins < 60) return `${diffMins}m ago`
  if (diffHours < 24) return `${diffHours}h ago`
  if (diffDays < 7) return `${diffDays}d ago`
  return date.toLocaleDateString()
}

// Styles for the new multi-product layout
const styles = `
.metrics-page-container {
  display: flex;
  height: 100%;
  overflow: hidden;
}

.metrics-sidebar {
  width: 240px;
  min-width: 240px;
  background: var(--bg-secondary);
  border-right: 1px solid var(--border-color);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.metrics-sidebar-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px;
  border-bottom: 1px solid var(--border-color);
}

.metrics-sidebar-header h2 {
  font-size: 14px;
  font-weight: 600;
  margin: 0;
  color: var(--text-primary);
}

.metrics-sidebar-add {
  background: none;
  border: none;
  color: var(--text-secondary);
  cursor: pointer;
  padding: 4px;
  border-radius: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.metrics-sidebar-add:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.metrics-product-list {
  list-style: none;
  margin: 0;
  padding: 8px;
  overflow-y: auto;
  flex: 1;
}

.metrics-product-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 6px;
  cursor: pointer;
  color: var(--text-secondary);
  transition: background 0.15s, color 0.15s;
}

.metrics-product-item:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.metrics-product-item.active {
  background: var(--accent-bg);
  color: var(--accent-color);
}

.metrics-product-name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
}

.metrics-product-delete {
  opacity: 0;
  background: none;
  border: none;
  color: var(--text-tertiary);
  cursor: pointer;
  padding: 4px;
  border-radius: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.metrics-product-item:hover .metrics-product-delete {
  opacity: 1;
}

.metrics-product-delete:hover {
  background: var(--danger-bg);
  color: var(--danger-color);
}

.metrics-main {
  flex: 1;
  overflow: auto;
}

.metrics-empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 64px 32px;
  text-align: center;
  color: var(--text-secondary);
}

.metrics-empty-icon {
  color: var(--text-tertiary);
  margin-bottom: 16px;
}

.metrics-empty-state h2 {
  font-size: 18px;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0 0 8px 0;
}

.metrics-empty-state p {
  margin: 0 0 8px 0;
}

.text-muted {
  color: var(--text-tertiary);
  font-size: 13px;
}

/* Modal styles */
.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}

.modal-content {
  background: var(--bg-primary);
  border-radius: 12px;
  width: 100%;
  max-width: 480px;
  box-shadow: 0 20px 40px rgba(0, 0, 0, 0.3);
}

.modal-content.modal-small {
  max-width: 400px;
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  border-bottom: 1px solid var(--border-color);
}

.modal-header h2 {
  font-size: 16px;
  font-weight: 600;
  margin: 0;
}

.modal-close {
  background: none;
  border: none;
  color: var(--text-secondary);
  cursor: pointer;
  padding: 4px;
  border-radius: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.modal-close:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.modal-body {
  padding: 20px;
}

.modal-body p {
  margin: 0 0 8px 0;
}

.modal-footer {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  padding: 16px 20px;
  border-top: 1px solid var(--border-color);
}

.form-field {
  margin-bottom: 16px;
}

.form-field:last-child {
  margin-bottom: 0;
}

.form-field label {
  display: block;
  font-size: 13px;
  font-weight: 500;
  color: var(--text-secondary);
  margin-bottom: 6px;
}

.form-field input,
.form-field textarea {
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--border-color);
  border-radius: 6px;
  background: var(--bg-secondary);
  color: var(--text-primary);
  font-size: 14px;
  font-family: inherit;
}

.form-field input:focus,
.form-field textarea:focus {
  outline: none;
  border-color: var(--accent-color);
}

.form-field textarea {
  resize: vertical;
  min-height: 80px;
}

.btn-primary,
.btn-secondary,
.btn-danger {
  padding: 10px 16px;
  border-radius: 6px;
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  border: none;
  transition: background 0.15s;
}

.btn-primary {
  background: var(--accent-color);
  color: white;
}

.btn-primary:hover:not(:disabled) {
  background: var(--accent-hover);
}

.btn-primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.btn-secondary {
  background: var(--bg-secondary);
  color: var(--text-primary);
  border: 1px solid var(--border-color);
}

.btn-secondary:hover {
  background: var(--bg-hover);
}

.btn-danger {
  background: var(--danger-color);
  color: white;
}

.btn-danger:hover {
  background: var(--danger-hover);
}

/* Source configuration styles */
.metrics-sources {
  padding: 24px;
  overflow-x: auto;
}

.metrics-sources h2 {
  font-size: 16px;
  font-weight: 600;
  margin: 0 0 16px 0;
  color: var(--text-primary);
}

.source-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  align-items: flex-start;
}

.source-card:not([style*="width"]) {
  width: 100%;
  max-width: 400px;
  flex-shrink: 0;
}

@media (max-width: 768px) {
  .source-card {
    width: 100% !important;
    max-width: none !important;
  }
}

.source-card {
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
  border-radius: 8px;
  padding: 16px;
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 200px;
  overflow: hidden;
}

.source-card.resizing {
  user-select: none;
}

.resize-handle {
  position: absolute;
  background: transparent;
  transition: background 0.15s;
  z-index: 10;
}

.resize-handle-bottom {
  bottom: 0;
  left: 0;
  right: 12px;
  height: 8px;
  cursor: ns-resize;
}

.resize-handle-right {
  top: 0;
  right: 0;
  bottom: 12px;
  width: 8px;
  cursor: ew-resize;
}

.resize-handle-corner {
  bottom: 0;
  right: 0;
  width: 12px;
  height: 12px;
  cursor: nwse-resize;
}

.resize-handle:hover,
.source-card.resizing .resize-handle {
  background: var(--accent-color);
  opacity: 0.3;
}

.resize-handle-bottom::after {
  content: '';
  position: absolute;
  bottom: 3px;
  left: 50%;
  transform: translateX(-50%);
  width: 32px;
  height: 3px;
  background: var(--text-tertiary);
  border-radius: 2px;
  opacity: 0;
  transition: opacity 0.15s;
}

.resize-handle-right::after {
  content: '';
  position: absolute;
  right: 3px;
  top: 50%;
  transform: translateY(-50%);
  width: 3px;
  height: 32px;
  background: var(--text-tertiary);
  border-radius: 2px;
  opacity: 0;
  transition: opacity 0.15s;
}

.resize-handle-corner::after {
  content: '';
  position: absolute;
  bottom: 3px;
  right: 3px;
  width: 8px;
  height: 8px;
  border-right: 2px solid var(--text-tertiary);
  border-bottom: 2px solid var(--text-tertiary);
  opacity: 0;
  transition: opacity 0.15s;
}

.source-card:hover .resize-handle::after {
  opacity: 1;
}

.source-card-embed {
  grid-column: 1 / -1;
  padding-bottom: 0;
}

.source-embed-container {
  margin: 0 -16px;
  border-top: 1px solid var(--border-color);
  background: var(--bg-primary);
  border-radius: 0 0 8px 8px;
  overflow: hidden;
}

.source-embed-container iframe {
  display: block;
}

.embed-fallback {
  padding: 12px 16px;
  background: var(--bg-secondary);
  border-top: 1px solid var(--border-color);
  text-align: center;
  font-size: 13px;
  color: var(--text-secondary);
  border-radius: 0 0 8px 8px;
}

.embed-fallback p {
  margin: 0;
}

.embed-fallback a {
  color: var(--accent-color);
  text-decoration: none;
}

.embed-fallback a:hover {
  text-decoration: underline;
}

.source-card-header {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  margin-bottom: 12px;
}

.source-card-icon {
  width: 40px;
  height: 40px;
  background: var(--accent-bg);
  color: var(--accent-color);
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.source-card-info {
  flex: 1;
  min-width: 0;
}

.source-card-info h3 {
  font-size: 14px;
  font-weight: 600;
  margin: 0 0 4px 0;
  color: var(--text-primary);
}

.source-type-badge {
  font-size: 11px;
  padding: 2px 6px;
  background: var(--bg-hover);
  border-radius: 4px;
  color: var(--text-secondary);
}

.source-card-actions {
  display: flex;
  gap: 4px;
}

.source-card-actions button {
  background: none;
  border: none;
  padding: 6px;
  border-radius: 4px;
  color: var(--text-tertiary);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}

.source-card-actions button:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.source-card-actions button.danger:hover {
  background: var(--danger-bg);
  color: var(--danger-color);
}

.source-card-config {
  padding: 12px;
  background: var(--bg-primary);
  border-radius: 6px;
  margin-bottom: 12px;
}

.config-row {
  display: flex;
  gap: 8px;
  margin-bottom: 6px;
  font-size: 13px;
}

.config-row:last-child {
  margin-bottom: 0;
}

.config-label {
  color: var(--text-tertiary);
  flex-shrink: 0;
}

.config-value {
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.config-query {
  font-size: 12px;
  color: var(--text-secondary);
  background: var(--bg-secondary);
  padding: 2px 4px;
  border-radius: 3px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  display: block;
}

.source-card-footer {
  display: flex;
  justify-content: flex-end;
}

.btn-small {
  padding: 6px 10px;
  font-size: 12px;
  display: flex;
  align-items: center;
  gap: 4px;
}

/* Source type selector */
.source-type-selector {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.source-type-option {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  background: #1a1a1a;
  border: 2px solid #333;
  border-radius: 8px;
  cursor: pointer;
  text-align: left;
  transition: border-color 0.15s, background 0.15s;
}

[data-theme="light"] .source-type-option {
  background: #f5f5f5;
  border-color: #ddd;
}

.source-type-option:hover {
  border-color: #666;
}

[data-theme="light"] .source-type-option:hover {
  border-color: #999;
}

.source-type-option.selected {
  border-color: #1db954;
  background: rgba(29, 185, 84, 0.1);
}

.source-type-option svg {
  flex-shrink: 0;
  color: #999;
}

.source-type-option.selected svg {
  color: #1db954;
}

.source-type-text {
  flex: 1;
}

.source-type-name {
  font-size: 14px;
  font-weight: 600;
  color: #fff;
  display: block;
}

[data-theme="light"] .source-type-name {
  color: #111;
}

.source-type-desc {
  font-size: 12px;
  color: #aaa;
  display: block;
  margin-top: 2px;
}

[data-theme="light"] .source-type-desc {
  color: #666;
}

.modal-content.modal-large {
  max-width: 600px;
  max-height: 85vh;
  display: flex;
  flex-direction: column;
}

.modal-content.modal-large .modal-body {
  overflow-y: auto;
  flex: 1;
  min-height: 0;
}

.modal-content.modal-large .modal-footer {
  flex-shrink: 0;
}

.modal-content.modal-large form {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.form-field select {
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--border-color);
  border-radius: 6px;
  background: var(--bg-secondary);
  color: var(--text-primary);
  font-size: 14px;
  font-family: inherit;
  cursor: pointer;
}

.form-field select:focus {
  outline: none;
  border-color: var(--accent-color);
}

.code-textarea {
  font-family: 'SF Mono', Monaco, 'Cascadia Code', monospace;
  font-size: 13px;
}

.form-help {
  font-size: 12px;
  color: var(--text-tertiary);
  margin-top: 6px;
}

.required {
  color: #e74c3c;
}

.metrics-empty-state .btn-primary {
  margin-top: 16px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

/* BigQuery Results */
.source-results {
  border-top: 1px solid var(--border-color);
  background: var(--bg-primary);
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}

.results-toolbar {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--border-color);
  flex-wrap: wrap;
}

.results-info {
  font-size: 13px;
  color: var(--text-secondary);
}

.cached-time {
  color: var(--text-tertiary);
  margin-left: 4px;
}

.view-toggle {
  display: flex;
  gap: 4px;
}

.view-toggle button {
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
  padding: 6px 10px;
  border-radius: 4px;
  color: var(--text-secondary);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}

.view-toggle button:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.view-toggle button.active {
  background: var(--accent-bg);
  border-color: var(--accent-color);
  color: var(--accent-color);
}

.column-selectors {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--text-secondary);
}

.column-selectors select {
  padding: 4px 8px;
  border: 1px solid var(--border-color);
  border-radius: 4px;
  background: var(--bg-secondary);
  color: var(--text-primary);
  font-size: 12px;
}

.results-content {
  padding: 16px;
  flex: 1;
  min-height: 0;
  overflow: auto;
}

.results-table-container {
  overflow-x: auto;
  max-height: 400px;
  overflow-y: auto;
}

.results-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.results-table th,
.results-table td {
  padding: 8px 12px;
  text-align: left;
  border-bottom: 1px solid var(--border-color);
  white-space: nowrap;
}

.results-table th {
  background: var(--bg-secondary);
  font-weight: 600;
  color: var(--text-primary);
  position: sticky;
  top: 0;
}

.results-table td {
  color: var(--text-secondary);
}

.results-table tr:hover td {
  background: var(--bg-hover);
}

.results-truncated {
  padding: 12px;
  text-align: center;
  font-size: 12px;
  color: var(--text-tertiary);
  border-top: 1px solid var(--border-color);
}

.source-error {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 16px;
  background: rgba(231, 76, 60, 0.1);
  color: #e74c3c;
  font-size: 13px;
  border-top: 1px solid var(--border-color);
}

.spin {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

/* Editable description styles */
.metrics-subtitle.editable {
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 4px 8px;
  margin: -4px -8px;
  border-radius: 4px;
  transition: background 0.15s;
}

.metrics-subtitle.editable:hover {
  background: var(--bg-hover);
}

.metrics-subtitle.editable .edit-icon {
  opacity: 0;
  color: var(--text-tertiary);
  transition: opacity 0.15s;
  padding: 4px;
  margin: -4px;
}

.metrics-subtitle.editable:hover .edit-icon {
  opacity: 1;
}

.description-edit {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  margin-top: 8px;
}

.description-input {
  flex: 1;
  padding: 8px 12px;
  border: 1px solid var(--accent-color);
  border-radius: 6px;
  background: var(--bg-secondary);
  color: var(--text-primary);
  font-size: 14px;
  font-family: inherit;
  resize: vertical;
  min-height: 60px;
}

.description-input:focus {
  outline: none;
}

.description-actions {
  display: flex;
  gap: 4px;
}

.btn-icon {
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
  padding: 8px;
  border-radius: 6px;
  color: var(--text-secondary);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background 0.15s, color 0.15s;
}

.btn-icon:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.btn-icon:first-child:hover {
  background: var(--accent-bg);
  color: var(--accent-color);
  border-color: var(--accent-color);
}

/* Product Goal Selector */
.product-goal-selector {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  color: var(--text-secondary);
}

.product-goal-selector svg {
  color: var(--accent-purple, #8250df);
  flex-shrink: 0;
}

.product-goal-selector select {
  padding: 6px 10px;
  border: 1px solid var(--border-color);
  border-radius: 4px;
  background: var(--bg-secondary);
  color: var(--text-primary);
  font-size: 13px;
  cursor: pointer;
  min-width: 200px;
}

.product-goal-selector select:focus {
  outline: none;
  border-color: var(--accent-color);
}

/* Python Validation */
.python-validation {
  margin-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.validation-message {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 4px;
  font-size: 12px;
}

.validation-message.error {
  background: rgba(231, 76, 60, 0.15);
  color: #e74c3c;
}

.validation-message.warning {
  background: rgba(241, 196, 15, 0.15);
  color: #f1c40f;
}

.validation-message svg {
  flex-shrink: 0;
}

/* Python Editor */
.python-editor {
  font-family: 'SF Mono', Monaco, 'Cascadia Code', monospace;
}

.python-editor .cm-editor {
  font-size: 13px;
}
`

// Inject styles
if (typeof document !== 'undefined') {
  const styleId = 'metrics-page-styles'
  if (!document.getElementById(styleId)) {
    const styleEl = document.createElement('style')
    styleEl.id = styleId
    styleEl.textContent = styles
    document.head.appendChild(styleEl)
  }
}

export default MetricsPage
