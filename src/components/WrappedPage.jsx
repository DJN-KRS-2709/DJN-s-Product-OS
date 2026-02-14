import { useState, useEffect, useCallback, useRef } from 'react'
import { AreaChart, Area, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts'
import { Flame, FlaskConical, Zap, Lightbulb, FileEdit, Download, Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react'

const ICON_MAP = { Flame, FlaskConical, Zap, Lightbulb, FileEdit }

// Gradient palettes for slides
const SLIDE_GRADIENTS = [
  'linear-gradient(135deg, #1a1a2e 0%, #16213e 50%, #0f3460 100%)',
  'linear-gradient(135deg, #0f3460 0%, #533483 50%, #e94560 100%)',
  'linear-gradient(135deg, #2d1b69 0%, #11998e 100%)',
  'linear-gradient(135deg, #e94560 0%, #533483 50%, #0f3460 100%)',
  'linear-gradient(135deg, #0d7377 0%, #14ffec 30%, #0f3460 100%)',
  'linear-gradient(135deg, #fc466b 0%, #3f5efb 100%)',
  'linear-gradient(135deg, #11998e 0%, #38ef7d 100%)',
  'linear-gradient(135deg, #6a11cb 0%, #2575fc 100%)',
]

function getPresets() {
  const now = new Date()
  const today = now.toISOString().slice(0, 10)
  const thisMonthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10)
  const lastMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0).toISOString().slice(0, 10)
  const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString().slice(0, 10)
  const ninetyDaysAgo = new Date(now - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  return [
    { label: 'This Month', from: thisMonthStart, to: today },
    { label: 'Last Month', from: lastMonthStart, to: lastMonthEnd },
    { label: 'Last 90 Days', from: ninetyDaysAgo, to: today },
    { label: 'All Time', from: '2020-01-01', to: today }
  ]
}

const DEMO_WRAPPED_DATA = {
  period: { from: '2026-01-01', to: '2026-01-31' },
  numbers: {
    totalCommits: 87, betsScaffolded: 5, betsKilled: 2, fileEdits: 34,
    hypothesisEdits: 12, evidenceEdits: 9, decisionEdits: 6, prdEdits: 7,
    messagesSent: 14, messagesByType: { 'slack-update': 8, 'jira-comment': 6 },
    pageViews: 342, sessions: 28, activeDays: 19,
    topPages: [{ page: '/tasks', count: 89 }, { page: '/', count: 76 }, { page: '/metrics', count: 54 }],
    currentDomains: 3, currentBets: 8
  },
  patterns: [
    { text: 'You killed 2 out of 5 bets scaffolded \u2014 a 40% filter rate. That\u2019s a healthy sign of disciplined experimentation.', tone: 'green' },
    { text: '7 workdays with zero workspace commits. Some silence is thinking time \u2014 but 7 days might mean work isn\u2019t being captured.', tone: 'amber' },
    { text: '14 updates sent across 87 commits \u2014 a 0.2:1 comms-to-commit ratio.', tone: 'green' },
    { text: '9 evidence updates for every 6 decision log entries \u2014 a 1.5:1 evidence-to-decision ratio.', tone: 'green' }
  ],
  highlights: [
    { icon: 'Flame', label: 'Busiest Day', value: '2026-01-15', detail: '12 commits' },
    { icon: 'FlaskConical', label: 'Most-Revised Hypothesis', value: 'self-serve adjustments', detail: '5 edits' },
    { icon: 'Zap', label: 'Longest Streak', value: '8 days', detail: '2026-01-06 \u2192 2026-01-13' },
    { icon: 'Lightbulb', label: 'Bets Scaffolded', value: '5', detail: '2 killed' },
    { icon: 'FileEdit', label: 'Most-Edited File Type', value: 'hypothesis.md', detail: '12 edits' }
  ],
  trends: {
    daily: Array.from({ length: 22 }, (_, i) => ({
      date: `2026-01-${String(i + 2).padStart(2, '0')}`,
      count: Math.floor(Math.random() * 10) + 1
    })),
    weekly: [
      { week: '2026-01-06', count: 18 }, { week: '2026-01-13', count: 24 },
      { week: '2026-01-20', count: 21 }, { week: '2026-01-27', count: 14 }
    ]
  }
}

// Animated number counter
function AnimatedNumber({ value, duration = 1200 }) {
  const [display, setDisplay] = useState(0)
  const num = typeof value === 'number' ? value : parseInt(value) || 0

  useEffect(() => {
    if (num === 0) { setDisplay(0); return }
    let start = null
    const step = (ts) => {
      if (!start) start = ts
      const progress = Math.min((ts - start) / duration, 1)
      const eased = 1 - Math.pow(1 - progress, 3) // ease-out cubic
      setDisplay(Math.floor(eased * num))
      if (progress < 1) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }, [num, duration])

  return <span>{display}</span>
}

// Format month name from date string
function formatPeriod(from, to) {
  const f = new Date(from + 'T00:00:00')
  const t = new Date(to + 'T00:00:00')
  const months = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December']
  if (f.getMonth() === t.getMonth() && f.getFullYear() === t.getFullYear()) {
    return `${months[f.getMonth()]} ${f.getFullYear()}`
  }
  return `${months[f.getMonth()].slice(0, 3)} \u2013 ${months[t.getMonth()].slice(0, 3)} ${t.getFullYear()}`
}

// Build slides from data
function buildSlides(data) {
  const n = data.numbers
  const slides = []

  // Slide 0: Title
  slides.push({ type: 'title', gradient: SLIDE_GRADIENTS[0] })

  // Slide 1: Big commit number
  if (n.totalCommits > 0) {
    slides.push({
      type: 'big-number',
      gradient: SLIDE_GRADIENTS[1],
      number: n.totalCommits,
      label: 'commits to your workspace',
      subtitle: n.activeDays > 0
        ? `Across ${n.activeDays} active days`
        : null
    })
  }

  // Slide 2: Bets
  if (n.betsScaffolded > 0 || n.currentBets > 0) {
    slides.push({
      type: 'bets',
      gradient: SLIDE_GRADIENTS[2],
      scaffolded: n.betsScaffolded,
      killed: n.betsKilled,
      current: n.currentBets,
      domains: n.currentDomains
    })
  }

  // Slide 3: File edits breakdown
  if (n.fileEdits > 0) {
    slides.push({
      type: 'file-edits',
      gradient: SLIDE_GRADIENTS[3],
      total: n.fileEdits,
      hypothesis: n.hypothesisEdits,
      evidence: n.evidenceEdits,
      decisions: n.decisionEdits,
      prd: n.prdEdits
    })
  }

  // Slide 4: Communication
  if (n.messagesSent > 0 || n.totalCommits > 0) {
    slides.push({
      type: 'comms',
      gradient: SLIDE_GRADIENTS[4],
      messages: n.messagesSent,
      byType: n.messagesByType,
      commits: n.totalCommits
    })
  }

  // Slide 5: Patterns (one per card, pick top 2)
  const topPatterns = data.patterns.slice(0, 2)
  if (topPatterns.length > 0) {
    slides.push({
      type: 'patterns',
      gradient: SLIDE_GRADIENTS[5],
      patterns: topPatterns
    })
  }

  // Slide 6: Highlights
  if (data.highlights.length > 0) {
    slides.push({
      type: 'highlights',
      gradient: SLIDE_GRADIENTS[6],
      highlights: data.highlights.slice(0, 4)
    })
  }

  // Slide 7: Trends chart
  if (data.trends.daily.length > 1) {
    slides.push({
      type: 'trends',
      gradient: SLIDE_GRADIENTS[7],
      daily: data.trends.daily,
      weekly: data.trends.weekly
    })
  }

  // Slide 8: Outro
  slides.push({
    type: 'outro',
    gradient: SLIDE_GRADIENTS[0]
  })

  return slides
}

function WrappedPage({ currentUser, demoMode }) {
  const presets = getPresets()
  const [from, setFrom] = useState(presets[0].from)
  const [to, setTo] = useState(presets[0].to)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [activePreset, setActivePreset] = useState('This Month')
  const [immersive, setImmersive] = useState(false)
  const [currentSlide, setCurrentSlide] = useState(0)
  const [slideVisible, setSlideVisible] = useState(true)
  const slideRef = useRef(null)

  const fetchData = useCallback(async (fromDate, toDate) => {
    if (demoMode) { setData(DEMO_WRAPPED_DATA); return }
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams({ from: fromDate, to: toDate })
      if (currentUser) params.set('user', currentUser)
      const res = await fetch(`/api/wrapped?${params}`)
      if (!res.ok) throw new Error(`Failed to load: ${res.statusText}`)
      setData(await res.json())
    } catch (e) { setError(e.message) }
    finally { setLoading(false) }
  }, [currentUser, demoMode])

  useEffect(() => { fetchData(from, to) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const handlePreset = (preset) => {
    setFrom(preset.from)
    setTo(preset.to)
    setActivePreset(preset.label)
    fetchData(preset.from, preset.to)
  }

  const handleDateChange = (newFrom, newTo) => {
    setActivePreset(null)
    fetchData(newFrom, newTo)
  }

  const slides = data ? buildSlides(data) : []

  const goToSlide = useCallback((idx) => {
    if (idx < 0 || idx >= slides.length) return
    setSlideVisible(false)
    setTimeout(() => {
      setCurrentSlide(idx)
      setSlideVisible(true)
    }, 250)
  }, [slides.length])

  const enterImmersive = () => {
    setImmersive(true)
    setCurrentSlide(0)
    setSlideVisible(true)
  }

  const exitImmersive = () => {
    setImmersive(false)
    setCurrentSlide(0)
  }

  // Keyboard nav for immersive mode
  useEffect(() => {
    if (!immersive) return
    const handler = (e) => {
      if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); goToSlide(currentSlide + 1) }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); goToSlide(currentSlide - 1) }
      else if (e.key === 'Escape') exitImmersive()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [immersive, currentSlide, goToSlide])

  const handleExport = () => {
    if (!data) return
    const blob = new Blob([generateExportHtml(data)], { type: 'text/html' })
    window.open(URL.createObjectURL(blob), '_blank')
  }

  const slide = slides[currentSlide]
  const n = data?.numbers || {}

  // Immersive full-screen mode
  if (immersive && data && slide) {
    return (
      <div className="wrapped-immersive" style={{ background: slide.gradient }}>
        {/* Progress bar */}
        <div className="wrapped-progress-bar">
          {slides.map((_, i) => (
            <div
              key={i}
              className={`wrapped-progress-dot ${i === currentSlide ? 'active' : ''} ${i < currentSlide ? 'done' : ''}`}
              onClick={() => goToSlide(i)}
            />
          ))}
        </div>

        {/* Close */}
        <button className="wrapped-close" onClick={exitImmersive}><X size={24} /></button>

        {/* Slide content */}
        <div className={`wrapped-slide ${slideVisible ? 'visible' : ''}`} ref={slideRef}>
          {slide.type === 'title' && (
            <div className="wrapped-slide-content slide-title">
              <div className="slide-eyebrow">Product OS</div>
              <h1>Wrapped</h1>
              <p className="slide-period">{formatPeriod(data.period.from, data.period.to)}</p>
              <p className="slide-cta">Your PM activity, in review</p>
            </div>
          )}

          {slide.type === 'big-number' && (
            <div className="wrapped-slide-content slide-big-number">
              <div className="slide-big-num"><AnimatedNumber value={slide.number} /></div>
              <div className="slide-big-label">{slide.label}</div>
              {slide.subtitle && <div className="slide-big-sub">{slide.subtitle}</div>}
            </div>
          )}

          {slide.type === 'bets' && (
            <div className="wrapped-slide-content slide-bets">
              <div className="slide-eyebrow">Your bets</div>
              <div className="slide-bets-row">
                <div className="slide-bet-stat">
                  <div className="slide-bet-num"><AnimatedNumber value={slide.scaffolded} /></div>
                  <div className="slide-bet-label">scaffolded</div>
                </div>
                <div className="slide-bet-stat">
                  <div className="slide-bet-num"><AnimatedNumber value={slide.killed} /></div>
                  <div className="slide-bet-label">killed</div>
                </div>
                <div className="slide-bet-stat">
                  <div className="slide-bet-num"><AnimatedNumber value={slide.current} /></div>
                  <div className="slide-bet-label">active now</div>
                </div>
              </div>
              {slide.killed > 0 && slide.scaffolded > 0 && (
                <div className="slide-bet-insight">
                  {Math.round((slide.killed / slide.scaffolded) * 100)}% filter rate.
                  {' '}Killing bets is a feature, not a bug.
                </div>
              )}
            </div>
          )}

          {slide.type === 'file-edits' && (
            <div className="wrapped-slide-content slide-file-edits">
              <div className="slide-eyebrow">You touched</div>
              <div className="slide-big-num"><AnimatedNumber value={slide.total} /></div>
              <div className="slide-big-label">bet document edits</div>
              <div className="slide-edit-bars">
                {[
                  { label: 'hypothesis', count: slide.hypothesis, color: '#58a6ff' },
                  { label: 'evidence', count: slide.evidence, color: '#3fb950' },
                  { label: 'decisions', count: slide.decisions, color: '#bc8cff' },
                  { label: 'PRDs', count: slide.prd, color: '#f0883e' },
                ].filter(b => b.count > 0).map(bar => (
                  <div key={bar.label} className="slide-edit-row">
                    <span className="slide-edit-label">{bar.label}</span>
                    <div className="slide-edit-track">
                      <div
                        className="slide-edit-fill"
                        style={{
                          width: `${Math.max((bar.count / slide.total) * 100, 8)}%`,
                          background: bar.color
                        }}
                      />
                    </div>
                    <span className="slide-edit-count">{bar.count}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {slide.type === 'comms' && (
            <div className="wrapped-slide-content slide-comms">
              <div className="slide-eyebrow">Communication</div>
              {slide.messages > 0 ? (
                <>
                  <div className="slide-big-num"><AnimatedNumber value={slide.messages} /></div>
                  <div className="slide-big-label">updates shipped</div>
                  {Object.keys(slide.byType).length > 0 && (
                    <div className="slide-comms-types">
                      {Object.entries(slide.byType).map(([type, count]) => (
                        <span key={type} className="slide-comms-chip">
                          {type.replace(/-/g, ' ')} ({count})
                        </span>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="slide-big-num" style={{ fontSize: '48px' }}>0</div>
                  <div className="slide-big-label">updates shipped</div>
                  <div className="slide-comms-nudge">
                    {slide.commits} commits shipped. Time to tell the story {'\u2014'} your next update will land even harder.
                  </div>
                </>
              )}
            </div>
          )}

          {slide.type === 'patterns' && (
            <div className="wrapped-slide-content slide-patterns">
              <div className="slide-eyebrow">Patterns we noticed</div>
              {slide.patterns.map((p, i) => (
                <div key={i} className={`slide-pattern-quote tone-${p.tone}`}>
                  <p>{p.text}</p>
                </div>
              ))}
            </div>
          )}

          {slide.type === 'highlights' && (
            <div className="wrapped-slide-content slide-highlights">
              <div className="slide-eyebrow">Highlights</div>
              <div className="slide-highlights-list">
                {slide.highlights.map((h, i) => {
                  const Icon = ICON_MAP[h.icon] || FileEdit
                  return (
                    <div key={i} className="slide-highlight-item">
                      <Icon size={24} />
                      <div>
                        <div className="slide-hl-label">{h.label}</div>
                        <div className="slide-hl-value">{h.value}</div>
                        {h.detail && <div className="slide-hl-detail">{h.detail}</div>}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {slide.type === 'trends' && (
            <div className="wrapped-slide-content slide-trends">
              <div className="slide-eyebrow">Your rhythm</div>
              <div className="slide-chart-wrap">
                <ResponsiveContainer width="100%" height={240}>
                  <AreaChart data={slide.daily}>
                    <defs>
                      <linearGradient id="immersiveGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#fff" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#fff" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <XAxis dataKey="date" tick={{ fontSize: 10, fill: 'rgba(255,255,255,0.5)' }} tickFormatter={d => d.slice(5)} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 10, fill: 'rgba(255,255,255,0.5)' }} allowDecimals={false} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{ background: 'rgba(0,0,0,0.8)', border: 'none', borderRadius: '8px', color: '#fff', fontSize: '13px' }}
                      labelStyle={{ color: 'rgba(255,255,255,0.6)' }}
                    />
                    <Area type="monotone" dataKey="count" stroke="#fff" fill="url(#immersiveGrad)" strokeWidth={2.5} name="Commits" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <div className="slide-trend-label">Daily commits over time</div>
            </div>
          )}

          {slide.type === 'outro' && (
            <div className="wrapped-slide-content slide-outro">
              <div className="slide-eyebrow">That&apos;s a wrap</div>
              <h2>Keep shipping.</h2>
              <p>Bias toward action, learning, and visibility.</p>
              <div className="slide-outro-actions">
                <button className="slide-outro-btn" onClick={handleExport}><Download size={16} /> Export</button>
                <button className="slide-outro-btn secondary" onClick={exitImmersive}>Back to dashboard</button>
              </div>
            </div>
          )}
        </div>

        {/* Navigation arrows */}
        <div className="wrapped-nav">
          {currentSlide > 0 && (
            <button className="wrapped-nav-btn prev" onClick={() => goToSlide(currentSlide - 1)}>
              <ChevronLeft size={32} />
            </button>
          )}
          {currentSlide < slides.length - 1 && (
            <button className="wrapped-nav-btn next" onClick={() => goToSlide(currentSlide + 1)}>
              <ChevronRight size={32} />
            </button>
          )}
        </div>

        {/* Slide counter */}
        <div className="wrapped-counter">{currentSlide + 1} / {slides.length}</div>
      </div>
    )
  }

  // Landing / picker view
  return (
    <div className="wrapped-page">
      <div className="wrapped-header">
        <div className="wrapped-header-top">
          <div>
            <h1 className="wrapped-title">Wrapped</h1>
            <p className="wrapped-subtitle">Your PM activity recap</p>
          </div>
          <div className="wrapped-header-actions">
            {data && (
              <button className="wrapped-export-btn" onClick={handleExport} title="Export as HTML">
                <Download size={16} /> Export
              </button>
            )}
          </div>
        </div>
        <div className="wrapped-controls">
          <div className="wrapped-presets">
            {presets.map(p => (
              <button key={p.label} className={`wrapped-preset-btn ${activePreset === p.label ? 'active' : ''}`} onClick={() => handlePreset(p)}>
                {p.label}
              </button>
            ))}
          </div>
          <div className="wrapped-date-range">
            <Calendar size={14} />
            <input type="date" value={from} onChange={e => { setFrom(e.target.value); handleDateChange(e.target.value, to) }} />
            <span className="wrapped-date-sep">&mdash;</span>
            <input type="date" value={to} onChange={e => { setTo(e.target.value); handleDateChange(from, e.target.value) }} />
          </div>
        </div>
      </div>

      {loading && !data && <div className="wrapped-loading">Loading your recap...</div>}
      {error && <div className="wrapped-error">{error}</div>}

      {data && (
        <div className={loading ? 'wrapped-refreshing' : ''}>
          {/* Hero CTA to enter immersive mode */}
          <div className="wrapped-hero" onClick={enterImmersive}>
            <div className="wrapped-hero-bg" style={{ background: SLIDE_GRADIENTS[1] }} />
            <div className="wrapped-hero-content">
              <div className="wrapped-hero-eyebrow">Product OS</div>
              <h2>Your {formatPeriod(data.period.from, data.period.to)}<br />Wrapped is ready</h2>
              <div className="wrapped-hero-stats">
                <span><strong>{n.totalCommits}</strong> commits</span>
                <span><strong>{n.betsScaffolded}</strong> bets</span>
                <span><strong>{n.messagesSent}</strong> updates</span>
              </div>
              <button className="wrapped-hero-btn">View your Wrapped</button>
            </div>
          </div>

          {/* Quick stats below hero */}
          <div className="wrapped-quick-grid">
            {[
              { label: 'Commits', value: n.totalCommits, color: '#58a6ff' },
              { label: 'Bets Scaffolded', value: n.betsScaffolded, color: '#3fb950' },
              { label: 'Bets Killed', value: n.betsKilled, color: '#f85149' },
              { label: 'File Edits', value: n.fileEdits, color: '#bc8cff' },
              { label: 'Messages Sent', value: n.messagesSent, color: '#f0883e' },
              { label: 'Active Days', value: n.activeDays, color: '#58a6ff' },
            ].map(s => (
              <div key={s.label} className="wrapped-quick-card">
                <div className="wrapped-quick-value" style={{ color: s.color }}>{s.value}</div>
                <div className="wrapped-quick-label">{s.label}</div>
              </div>
            ))}
          </div>

          {/* Patterns preview */}
          {data.patterns.length > 0 && (
            <div className="wrapped-section-flat">
              <h3>Patterns</h3>
              {data.patterns.map((p, i) => (
                <div key={i} className={`wrapped-pattern-flat tone-${p.tone}`}>
                  <p>{p.text}</p>
                </div>
              ))}
            </div>
          )}

          {/* Trends preview */}
          {data.trends.daily.length > 1 && (
            <div className="wrapped-section-flat">
              <h3>Activity Over Time</h3>
              <div className="wrapped-chart-flat">
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={data.trends.weekly.length > 0 ? data.trends.weekly : data.trends.daily}>
                    <XAxis
                      dataKey={data.trends.weekly.length > 0 ? 'week' : 'date'}
                      tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
                      tickFormatter={d => d.slice(5)}
                      axisLine={false} tickLine={false}
                    />
                    <YAxis tick={{ fontSize: 11, fill: 'var(--text-muted)' }} allowDecimals={false} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '8px', fontSize: '13px' }}
                    />
                    <Bar dataKey="count" fill="var(--accent-purple)" radius={[4, 4, 0, 0]} name="Commits" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Empty state */}
          {n.totalCommits === 0 && !loading && (
            <div className="wrapped-empty">
              <p>No activity found for this period.</p>
              <p>Try selecting a different date range.</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function generateExportHtml(data) {
  const n = data.numbers
  const stats = [['Commits', n.totalCommits], ['Bets Scaffolded', n.betsScaffolded], ['Bets Killed', n.betsKilled],
    ['File Edits', n.fileEdits], ['Messages Sent', n.messagesSent], ['Active Days', n.activeDays]]
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>PM OS Wrapped \u2014 ${data.period.from} to ${data.period.to}</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#0d1117;color:#e6edf3;padding:40px 20px;max-width:800px;margin:0 auto}
h1{font-size:48px;font-weight:900;background:linear-gradient(135deg,#58a6ff,#bc8cff,#f0883e);-webkit-background-clip:text;-webkit-text-fill-color:transparent;margin-bottom:4px}
.sub{color:#8b949e;margin-bottom:40px;font-size:16px}.period{color:#484f58;font-size:13px;margin-bottom:48px}
h2{font-size:20px;font-weight:700;margin:48px 0 20px;color:#58a6ff}
.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-bottom:32px}
.stat{background:#161b22;border-radius:16px;padding:28px 20px;text-align:center}
.stat b{font-size:42px;font-weight:900;display:block;background:linear-gradient(135deg,#58a6ff,#bc8cff);-webkit-background-clip:text;-webkit-text-fill-color:transparent}
.stat span{font-size:12px;color:#8b949e;text-transform:uppercase;letter-spacing:1px}
.pattern{background:#161b22;border-left:3px solid #8b949e;border-radius:0 12px 12px 0;padding:20px 24px;margin-bottom:12px;font-style:italic;line-height:1.7;font-size:15px}
.pattern.green{border-left-color:#3fb950}.pattern.amber{border-left-color:#d29922}.pattern.red{border-left-color:#f85149}
.hl{background:#161b22;border-radius:12px;padding:20px;margin-bottom:10px}.hl-l{font-size:11px;color:#8b949e;text-transform:uppercase;letter-spacing:1px}
.hl-v{font-size:22px;font-weight:800;margin:4px 0}.hl-d{font-size:12px;color:#8b949e}
.foot{margin-top:60px;text-align:center;color:#484f58;font-size:12px}
</style></head><body>
<h1>Wrapped</h1><p class="sub">Your PM Activity Recap</p><p class="period">${data.period.from} \u2014 ${data.period.to}</p>
<h2>The Numbers</h2><div class="stats">${stats.map(([l,v])=>`<div class="stat"><b>${v}</b><span>${l}</span></div>`).join('')}</div>
${data.patterns.length?`<h2>Patterns</h2>${data.patterns.map(p=>`<div class="pattern ${p.tone}">${p.text}</div>`).join('')}`:''}
${data.highlights.length?`<h2>Highlights</h2>${data.highlights.map(h=>`<div class="hl"><div class="hl-l">${h.label}</div><div class="hl-v">${h.value}</div><div class="hl-d">${h.detail||''}</div></div>`).join('')}`:''}
<div class="foot">Generated by PM OS Wrapped</div></body></html>`
}

export default WrappedPage
