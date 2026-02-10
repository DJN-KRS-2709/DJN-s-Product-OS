// Product OS Demo - Static Site Application
// Replicates all React components as vanilla JS

const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="32" height="32">
  <defs>
    <linearGradient id="rocketGrad" x1="0%" y1="100%" x2="100%" y2="0%">
      <stop offset="0%" style="stop-color:#6366f1"/>
      <stop offset="100%" style="stop-color:#8b5cf6"/>
    </linearGradient>
    <linearGradient id="flameGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" style="stop-color:#f97316"/>
      <stop offset="50%" style="stop-color:#eab308"/>
      <stop offset="100%" style="stop-color:#fde047"/>
    </linearGradient>
  </defs>
  <circle cx="60" cy="60" r="56" fill="#1e1b4b" opacity="0.1"/>
  <path d="M60 15 C75 15, 85 30, 85 50 L85 70 C85 80, 75 85, 60 85 C45 85, 35 80, 35 70 L35 50 C35 30, 45 15, 60 15Z" fill="url(#rocketGrad)"/>
  <circle cx="60" cy="45" r="12" fill="#1e1b4b"/>
  <circle cx="60" cy="45" r="8" fill="#e0e7ff"/>
  <circle cx="57" cy="42" r="3" fill="white" opacity="0.8"/>
  <path d="M35 65 L20 80 L35 75 Z" fill="#4f46e5"/>
  <path d="M85 65 L100 80 L85 75 Z" fill="#4f46e5"/>
  <ellipse cx="60" cy="95" rx="15" ry="12" fill="url(#flameGrad)"/>
  <ellipse cx="60" cy="100" rx="10" ry="8" fill="#fde047"/>
  <ellipse cx="60" cy="103" rx="5" ry="5" fill="#fef9c3"/>
</svg>`

class ProductOSDemo {
  constructor() {
    this.currentView = 'dashboard'
    this.currentDomain = null
    this.currentBet = null
    this.terminalOpen = false
    this.terminalMaximized = false
    this.isDark = true
    this.expandedDomains = {}
    this.structure = { domains: [], strategy: [] }
    this.terminals = [{ id: 1, name: 'Terminal 1', history: [] }]
    this.activeTerminalId = 1
    this.nextTerminalId = 2
    this.terminalInput = ''
    this.activeBetFile = 'status'
    this.slackUnread = 3
    this.updatesTab = 'slack'
    this.slackTab = 'inbox'
    this.selectedSlackMessage = null
    this.slackReplyDraft = ''
    this.settingsTab = 'integrations'
    this.metricsSearch = ''
    this.expandedMetrics = {}
    this.favoriteMetrics = new Set(['monthly_recurring_revenue', 'reconciliation_discrepancy_rate'])
    this.metricsFilterFavorites = false
    this.weekOffset = 0

    this.init()
  }

  async init() {
    // Load structure
    this.structure = await api.getStructure()

    // Set theme
    document.documentElement.dataset.theme = this.isDark ? 'dark' : 'light'

    // Render
    this.renderSidebar()
    this.renderPage()

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === '`') {
        e.preventDefault()
        this.toggleTerminal()
      }
    })

    // Handle custom events
    window.addEventListener('open-claude-task', (e) => {
      this.terminalOpen = true
      this.terminalMaximized = false
      const terminal = this.terminals.find(t => t.id === this.activeTerminalId)
      if (terminal) {
        terminal.history.push({ type: 'system', text: `Starting Claude for: ${e.detail.task.title}` })
        terminal.history.push({ type: 'prompt', text: e.detail.prompt })
        setTimeout(() => {
          terminal.history.push({ type: 'response', text: this.getClaudeResponse(e.detail.prompt) })
          this.renderTerminal()
        }, 600)
      }
      this.renderTerminal()
      this.renderSidebar()
    })
  }

  navigate(view, domain, bet) {
    this.currentView = view
    this.currentDomain = domain || null
    this.currentBet = bet || null
    if (this.terminalMaximized) {
      this.terminalMaximized = false
      this.renderTerminal()
    }
    this.renderPage()
    this.renderSidebar()
  }

  toggleTerminal() {
    this.terminalOpen = !this.terminalOpen
    this.renderTerminal()
    this.renderSidebar()
  }

  toggleTheme() {
    this.isDark = !this.isDark
    document.documentElement.dataset.theme = this.isDark ? 'dark' : 'light'
    this.renderSidebar()
  }

  toggleDomain(domain) {
    this.expandedDomains[domain] = !this.expandedDomains[domain]
    this.renderSidebar()
  }

  // ─── SIDEBAR ───────────────────────────────────────────────
  renderSidebar() {
    const sidebar = document.getElementById('sidebar')
    const domains = this.structure.domains || []
    const strategy = this.structure.strategy || []

    const navItem = (view, icon, label, badge) => {
      const active = this.currentView === view || (view === 'dashboard' && this.currentView === '') ? 'active' : ''
      const badgeHtml = badge ? `<span class="nav-badge">${badge > 9 ? '9+' : badge}</span>` : ''
      return `<div class="nav-item ${active}" onclick="app.navigate('${view}')">
        <i data-lucide="${icon}"></i>
        ${label}${badgeHtml}
      </div>`
    }

    sidebar.innerHTML = `
      <div class="sidebar-titlebar"></div>
      <div class="sidebar-header">
        <div class="sidebar-logo">
          ${LOGO_SVG}
          <div>
            <h1>Product OS</h1>
            <div class="subtitle">Operating System</div>
          </div>
        </div>
        <div class="current-user">
          <i data-lucide="user"></i>
          <span>jamals</span>
        </div>
      </div>

      <nav class="sidebar-nav">
        ${navItem('dashboard', 'layout-dashboard', 'Dashboard')}
        ${navItem('tasks', 'check-square', 'Tasks')}
        ${navItem('goals', 'target', 'Goals')}
        ${navItem('calendar', 'calendar', 'Calendar')}
        ${navItem('updates', 'send', 'Updates', this.slackUnread)}
        ${navItem('metrics', 'bar-chart-3', 'Metrics')}
        ${navItem('draw', 'pen-tool', 'Diagrams')}
        <div class="nav-item ${this.terminalOpen ? 'active' : ''}" onclick="app.toggleTerminal()" title="Toggle terminal (Ctrl+\`)">
          <i data-lucide="terminal"></i>
          Terminal
        </div>
      </nav>

      <div class="sidebar-content">
        ${strategy.length > 0 ? `
          <div class="sidebar-section">
            <div class="sidebar-section-header">
              <i data-lucide="target" style="width:14px;height:14px"></i>
              Strategy
            </div>
            ${strategy.map(file => `
              <div class="domain-item" onclick="app.navigate('strategy')">
                <i data-lucide="file-text" style="width:14px;height:14px"></i>
                ${file.name.replace(/_/g, ' ')}
              </div>
            `).join('')}
          </div>
        ` : ''}

        <div class="sidebar-section">
          <div class="sidebar-section-header">
            <i data-lucide="folder-open" style="width:14px;height:14px"></i>
            Domains
          </div>
          ${domains.map(domain => `
            <div>
              <div class="domain-item ${this.expandedDomains[domain.name] ? 'active' : ''}">
                <span class="domain-expand" onclick="event.stopPropagation(); app.toggleDomain('${domain.name}')">
                  <i data-lucide="${this.expandedDomains[domain.name] ? 'chevron-down' : 'chevron-right'}" style="width:14px;height:14px"></i>
                </span>
                <span class="domain-name" onclick="app.navigate('domain', '${domain.name}')">
                  ${domain.name}
                </span>
              </div>
              ${this.expandedDomains[domain.name] ? `
                ${domain.activeBets.map(bet => `
                  <div class="bet-item" onclick="app.navigate('bet', '${domain.name}', '${bet.name}')">
                    <i data-lucide="lightbulb" style="width:12px;height:12px;display:inline;margin-right:6px"></i>
                    ${bet.name}
                  </div>
                `).join('')}
                ${domain.folders.filter(f => f.name !== '01_active_bets').map(folder => `
                  <div class="bet-item">
                    <i data-lucide="folder-open" style="width:12px;height:12px;display:inline;margin-right:6px"></i>
                    ${folder.name.replace(/^\d+_/, '')}
                  </div>
                `).join('')}
              ` : ''}
            </div>
          `).join('')}
        </div>
      </div>

      <div class="sidebar-footer">
        <div class="nav-item settings-link ${this.currentView === 'settings' ? 'active' : ''}" onclick="app.navigate('settings')">
          <i data-lucide="settings"></i>
          <span>Settings</span>
          <div class="theme-indicator ${this.isDark ? 'dark' : 'light'}" onclick="event.stopPropagation(); app.toggleTheme()">
            <i data-lucide="${this.isDark ? 'moon' : 'sun'}" style="width:12px;height:12px"></i>
          </div>
        </div>
      </div>
    `
    lucide.createIcons({ nameAttr: 'data-lucide' })
  }

  // ─── PAGE ROUTER ───────────────────────────────────────────
  renderPage() {
    const main = document.getElementById('mainContent')
    switch (this.currentView) {
      case 'dashboard': case '': this.renderDashboard(main); break
      case 'tasks': this.renderTaskBoard(main); break
      case 'goals': this.renderGoalsPage(main); break
      case 'calendar': this.renderCalendarPage(main); break
      case 'updates': this.renderUpdatesPage(main); break
      case 'metrics': this.renderMetricsPage(main); break
      case 'settings': this.renderSettingsPage(main); break
      case 'draw': this.renderDiagramsPage(main); break
      case 'bet': this.renderBetViewer(main); break
      case 'domain': this.renderDomainPage(main); break
      case 'strategy': this.renderStrategyPage(main); break
      default: this.renderDashboard(main)
    }
    this.renderTerminal()
    lucide.createIcons({ nameAttr: 'data-lucide' })
  }

  // ─── DASHBOARD ─────────────────────────────────────────────
  renderDashboard(el) {
    const bets = MOCK_DATA.bets
    const tasks = MOCK_DATA.tasks
    const domains = MOCK_DATA.domains

    // Calendar widget - today's meetings
    const todayStr2 = new Date().toISOString().split('T')[0]
    const todayEvents = MOCK_DATA.calendarEvents.filter(e => e.start.startsWith(todayStr2))
    const nextMeeting = todayEvents[0]

    const domainsWithGoals = domains.filter(d => d.goals && d.goals.length > 0)

    el.innerHTML = `
      <header class="content-header">
        <h2>Dashboard</h2>
      </header>
      <div class="content-body">
        <div class="dashboard">
          <div class="dashboard-row">
            <div class="card">
              <div class="card-header">
                <h3>Active Bets</h3>
                <i data-lucide="lightbulb" style="width:18px;height:18px;color:var(--accent-blue)"></i>
              </div>
              <div class="card-body">
                <div class="stat-value">${bets.length}</div>
                <div class="stat-label">across ${domains.length} domains</div>
              </div>
            </div>

            <div class="card clickable" onclick="app.navigate('tasks')">
              <div class="card-header">
                <h3>Tasks In Progress (${tasks.inProgress.length})</h3>
                <i data-lucide="clock" style="width:18px;height:18px;color:var(--accent-yellow)"></i>
              </div>
              <div class="card-body" style="padding:0">
                <div class="dashboard-tasks-list">
                  ${tasks.inProgress.map(t => `<div class="dashboard-task-item">${t.title}</div>`).join('')}
                </div>
              </div>
            </div>

            <div class="card" onclick="app.navigate('calendar')" style="cursor:pointer">
              <div class="card-header">
                <a style="text-decoration:none;color:inherit;display:flex;align-items:center;gap:6px">
                  <h3>Upcoming (${todayEvents.length})</h3>
                  <i data-lucide="external-link" style="width:14px;height:14px;color:var(--text-muted)"></i>
                </a>
                <i data-lucide="calendar" style="width:18px;height:18px;color:var(--accent-blue)"></i>
              </div>
              <div class="card-body" style="padding:0">
                ${todayEvents.length === 0 ? `
                  <div style="padding:16px;text-align:center">
                    <div style="font-size:13px;color:var(--text-secondary)">No more meetings today</div>
                  </div>
                ` : `
                  <div class="calendar-widget-meetings">
                    ${todayEvents.slice(0, 5).map(meeting => {
                      const startTime = new Date(meeting.start).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})
                      const endTime = new Date(meeting.end).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})
                      return `
                        <div class="meeting-item">
                          <div class="meeting-time">
                            <i data-lucide="clock" style="width:12px;height:12px"></i>
                            ${startTime} - ${endTime}
                          </div>
                          <div class="meeting-title">${meeting.summary}</div>
                          <div class="meeting-actions">
                            <button class="meeting-link" onclick="event.stopPropagation(); app.prepareMeeting('${meeting.id}')" title="Prepare for this meeting with Claude">
                              <i data-lucide="sparkles" style="width:12px;height:12px"></i>
                              Prepare
                            </button>
                            ${meeting.hangoutLink ? `
                              <a href="${meeting.hangoutLink}" target="_blank" rel="noopener noreferrer" class="meeting-link primary" onclick="event.stopPropagation()">
                                <i data-lucide="video" style="width:12px;height:12px"></i>
                                Join
                              </a>
                            ` : ''}
                          </div>
                        </div>
                      `
                    }).join('')}
                    ${todayEvents.length > 5 ? `<div style="padding:8px 16px;font-size:12px;color:var(--text-muted)">+${todayEvents.length - 5} more meetings</div>` : ''}
                  </div>
                `}
              </div>
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <h3>Active Bets</h3>
              <button class="filter-toggle" onclick="event.stopPropagation()">
                <i data-lucide="filter" style="width:14px;height:14px"></i>
                All Bets
              </button>
            </div>
            <div class="card-body" style="padding:0">
              ${bets.map(bet => {
                const phase = bet.phase || 'Discovery'
                return `
                  <div class="bet-card ${bet.owner === 'jamals' ? 'own-bet' : ''}" onclick="app.navigate('bet', '${bet.domain}', '${bet.slug}')">
                    <div class="bet-card-header">
                      <div style="display:flex;align-items:center;gap:8px">
                        <div class="drag-handle">
                          <i data-lucide="grip-vertical" style="width:16px;height:16px"></i>
                        </div>
                        <div style="cursor:pointer">
                          <div class="bet-card-title">${bet.name}</div>
                          <div class="bet-card-meta">
                            <span class="bet-card-domain">${bet.domain}</span>
                            <span class="bet-card-owner ${bet.owner === 'jamals' ? 'own' : ''}">
                              <i data-lucide="user" style="width:10px;height:10px"></i>
                              ${bet.owner}
                            </span>
                          </div>
                        </div>
                      </div>
                      <span class="status-badge active">
                        <i data-lucide="check-circle" style="width:12px;height:12px"></i>
                        active
                      </span>
                    </div>
                    <div class="bet-card-footer" style="cursor:pointer">
                      <div class="bet-card-status">Phase: ${phase}</div>
                      ${bet.goalTitle ? `<div class="bet-card-goal"><i data-lucide="target" style="width:10px;height:10px"></i>${bet.goalTitle}</div>` : ''}
                    </div>
                  </div>
                `
              }).join('')}
            </div>
          </div>

          ${domainsWithGoals.length > 0 ? `
            <div class="card">
              <div class="card-header">
                <h3>Domain Goals</h3>
                <i data-lucide="target" style="width:18px;height:18px;color:var(--accent-purple)"></i>
              </div>
              <div class="card-body" style="padding:0">
                <div class="goals-summary">
                  ${domainsWithGoals.map(domain => `
                    <div class="goals-domain-section">
                      <div class="goals-domain-name" onclick="app.navigate('domain', '${domain.name}')" style="cursor:pointer">${domain.name}</div>
                      <div class="goals-domain-list">
                        ${domain.goals.map(goal => {
                          const betCount = bets.filter(b => b.domain === domain.name && b.goalId === goal.id).length
                          return `<div class="goal-summary-item">
                            <span class="goal-summary-title">${goal.title}</span>
                            <span class="goal-summary-bets ${betCount === 0 ? 'no-bets' : ''}">
                              <i data-lucide="lightbulb" style="width:10px;height:10px"></i>
                              ${betCount}
                            </span>
                          </div>`
                        }).join('')}
                      </div>
                    </div>
                  `).join('')}
                </div>
              </div>
            </div>
          ` : ''}
        </div>
      </div>
    `
  }

  // ─── TASK BOARD ────────────────────────────────────────────
  renderTaskBoard(el) {
    const tasks = MOCK_DATA.tasks
    const columns = [
      { key: 'upNext', title: 'Up Next', icon: 'clock', color: 'var(--accent-yellow)' },
      { key: 'inProgress', title: 'In Progress', icon: 'play', color: 'var(--accent-blue)' },
      { key: 'blocked', title: 'Blocked', icon: 'alert-octagon', color: 'var(--accent-red)' },
      { key: 'done', title: 'Done', icon: 'check-circle', color: 'var(--accent-green)' }
    ]

    el.innerHTML = `
      <header class="content-header">
        <h2>Task Board</h2>
        <div class="toolbar-actions">
          <button class="btn">
            <i data-lucide="filter" style="width:14px;height:14px"></i>
            All Tasks
          </button>
          <button class="btn">Edit Tasks</button>
        </div>
      </header>
      <div class="content-body">
        <div class="task-board">
          ${columns.map(col => `
            <div class="task-column">
              <div class="task-column-header">
                <h4>
                  <i data-lucide="${col.icon}" style="width:16px;height:16px;color:${col.color}"></i>
                  ${col.title}
                </h4>
                <span class="task-count">${(tasks[col.key] || []).length}</span>
              </div>
              <div class="task-column-body">
                ${(tasks[col.key] || []).map(task => {
                  const taskJson = JSON.stringify(task).replace(/'/g, "\\'").replace(/"/g, '&quot;')
                  return `
                  <div class="task-card" onclick='app.openTaskInClaude(${JSON.stringify(task).replace(/'/g, "\\'")})'>
                    <div class="task-card-header-row">
                      <i data-lucide="grip-vertical" style="width:14px;height:14px" class="drag-handle"></i>
                      <div class="task-card-title">${task.title}</div>
                    </div>
                    ${task.owner ? `<div class="task-card-owner"><i data-lucide="user" style="width:12px;height:12px"></i>${task.owner}</div>` : ''}
                    ${task.domain ? `<div class="task-card-domain">${task.domain}</div>` : ''}
                    ${task.context ? `<div class="task-card-context">${task.context}</div>` : ''}
                    ${task.outcome ? `<div class="task-card-context">${task.outcome}</div>` : ''}
                    ${task.subtasks && task.subtasks.length > 0 ? `
                      <div class="task-card-subtasks">
                        <span class="done">${task.subtasks.filter(s => s.done).length}</span>
                        /${task.subtasks.length} subtasks
                      </div>
                    ` : ''}
                  </div>
                `}).join('')}
                ${(tasks[col.key] || []).length === 0 ? '<div class="task-column-empty">Drop tasks here</div>' : ''}
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `
  }

  openTaskInClaude(task) {
    window.dispatchEvent(new CustomEvent('open-claude-task', {
      detail: { task, prompt: `Help me work on: **${task.title}**\n${task.context || ''}` }
    }))
  }

  // ─── GOALS PAGE ────────────────────────────────────────────
  renderGoalsPage(el) {
    const domains = MOCK_DATA.domains
    const bets = MOCK_DATA.bets
    const totalGoals = domains.reduce((sum, d) => sum + d.goals.length, 0)
    const linkedBets = bets.filter(b => b.goalId).length

    el.innerHTML = `
      <header class="content-header">
        <h2>Goals</h2>
      </header>
      <div class="content-body">
        <div class="goals-page">
          <div class="goals-page-summary">
            <div class="goals-stat">
              <div class="goals-stat-value">${totalGoals}</div>
              <div class="goals-stat-label">Active Goals</div>
            </div>
            <div class="goals-stat">
              <div class="goals-stat-value">${domains.length}</div>
              <div class="goals-stat-label">Domains</div>
            </div>
            <div class="goals-stat">
              <div class="goals-stat-value">${linkedBets}</div>
              <div class="goals-stat-label">Linked Bets</div>
            </div>
            <div class="goals-stat">
              <div class="goals-stat-value">0</div>
              <div class="goals-stat-label">Linked Metrics</div>
            </div>
          </div>

          ${domains.map(domain => `
            <div class="goals-domain-card">
              <div class="goals-domain-header">
                <div class="goals-domain-title" onclick="app.navigate('domain', '${domain.name}')">
                  ${domain.name}
                  <i data-lucide="chevron-right" style="width:16px;height:16px"></i>
                </div>
                <button class="btn-icon">
                  <i data-lucide="edit-3" style="width:14px;height:14px"></i>
                </button>
              </div>
              <div class="goals-domain-goals">
                ${domain.goals.map(goal => {
                  const linkedBetsList = bets.filter(b => b.domain === domain.name && b.goalId === goal.id)
                  return `
                    <div class="goal-card">
                      <div class="goal-card-header">
                        <i data-lucide="target" style="width:16px;height:16px"></i>
                        <span class="goal-card-title">${goal.title}</span>
                        <button class="goal-card-count clickable ${linkedBetsList.length === 0 ? 'no-bets' : ''}">
                          <i data-lucide="lightbulb" style="width:12px;height:12px"></i>
                          ${linkedBetsList.length}
                        </button>
                        <button class="goal-card-count clickable metrics no-bets">
                          <i data-lucide="bar-chart-3" style="width:12px;height:12px"></i>
                          0
                        </button>
                      </div>
                      ${linkedBetsList.length > 0 ? `
                        <div class="goal-card-bets">
                          ${linkedBetsList.map(bet => `
                            <div class="goal-bet-link">
                              <span onclick="app.navigate('bet', '${bet.domain}', '${bet.slug}')">
                                <i data-lucide="lightbulb" style="width:12px;height:12px"></i>
                                ${bet.name}
                              </span>
                              <button class="goal-unlink-btn">
                                <i data-lucide="x" style="width:10px;height:10px"></i>
                              </button>
                            </div>
                          `).join('')}
                        </div>
                      ` : ''}
                    </div>
                  `
                }).join('')}
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `
  }

  // ─── CALENDAR PAGE ─────────────────────────────────────────
  renderCalendarPage(el) {
    const getWeekDates = () => {
      const today = new Date()
      const dayOfWeek = today.getDay()
      const monday = new Date(today)
      monday.setDate(today.getDate() - (dayOfWeek === 0 ? 6 : dayOfWeek - 1) + (this.weekOffset * 7))
      const days = []
      for (let i = 0; i < 5; i++) {
        const date = new Date(monday)
        date.setDate(monday.getDate() + i)
        days.push(date)
      }
      return days
    }

    const weekDates = getWeekDates()
    const todayStr = new Date().toISOString().split('T')[0]
    const events = MOCK_DATA.calendarEvents

    const weekTitle = this.weekOffset === 0 ? 'This Week' :
      this.weekOffset === 1 ? 'Next Week' :
      this.weekOffset === -1 ? 'Last Week' :
      `Week of ${weekDates[0].toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`

    el.innerHTML = `
      <header class="content-header">
        <h2>Calendar</h2>
        <div class="toolbar-actions">
          <button class="btn" onclick="window.open('https://calendar.google.com', '_blank')">
            <i data-lucide="external-link" style="width:14px;height:14px"></i>
            Open Google Calendar
          </button>
          <button class="btn">
            <i data-lucide="log-out" style="width:14px;height:14px"></i>
            Disconnect
          </button>
        </div>
      </header>
      <div class="content-body">
        <div class="calendar-page">
          <div class="calendar-week-header">
            <button class="btn" onclick="app.weekOffset--; app.renderPage()">
              <i data-lucide="chevron-left" style="width:16px;height:16px"></i>
            </button>
            <div class="calendar-week-title">${weekTitle}</div>
            <button class="btn" onclick="app.weekOffset++; app.renderPage()">
              <i data-lucide="chevron-right" style="width:16px;height:16px"></i>
            </button>
            ${this.weekOffset !== 0 ? `<button class="btn" onclick="app.weekOffset=0; app.renderPage()" style="margin-left:8px">Today</button>` : ''}
          </div>

          <div class="calendar-week-grid">
            ${weekDates.map(date => {
              const dateKey = date.toISOString().split('T')[0]
              const dayMeetings = events.filter(e => e.start.startsWith(dateKey))
              const isToday = todayStr === dateKey

              return `
                <div class="calendar-day-column ${isToday ? 'today' : ''}">
                  <div class="calendar-day-header">
                    <span class="calendar-day-name">${date.toLocaleDateString('en-US', { weekday: 'short' })}</span>
                    <span class="calendar-day-date ${isToday ? 'today' : ''}">${date.getDate()}</span>
                  </div>
                  <div class="calendar-day-meetings">
                    ${dayMeetings.length === 0 ? '<div class="calendar-day-empty">No meetings</div>' :
                      dayMeetings.map(meeting => {
                        const startTime = new Date(meeting.start).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})
                        const endTime = new Date(meeting.end).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})
                        const now = new Date()
                        const meetingStart = new Date(meeting.start)
                        const meetingEnd = new Date(meeting.end)
                        const isCurrent = now >= meetingStart && now <= meetingEnd
                        const isUpcoming = meetingStart > now && (meetingStart - now) < 3600000

                        return `
                        <div class="calendar-meeting-card compact ${isCurrent ? 'current' : ''} ${isUpcoming ? 'upcoming' : ''}">
                          <div class="calendar-meeting-time">
                            <i data-lucide="clock" style="width:12px;height:12px"></i>
                            <span>${startTime} - ${endTime}</span>
                            ${isCurrent ? '<span class="status-badge active" style="font-size:10px;padding:2px 6px">Now</span>' : ''}
                          </div>
                          <div class="calendar-meeting-title">${meeting.summary}</div>
                          ${meeting.attendees && meeting.attendees.length > 0 ? `
                            <div style="font-size:11px;color:var(--text-muted);margin-top:2px">
                              <i data-lucide="users" style="width:10px;height:10px;display:inline"></i>
                              ${meeting.attendees.length} attendee${meeting.attendees.length > 1 ? 's' : ''}
                            </div>
                          ` : ''}
                          <div class="calendar-meeting-actions">
                            <button class="btn" style="font-size:11px;padding:4px 8px" onclick="event.stopPropagation(); app.prepareMeeting('${meeting.id}')">
                              <i data-lucide="sparkles" style="width:12px;height:12px"></i>
                              Prepare
                            </button>
                            ${meeting.hangoutLink ? `
                              <a href="${meeting.hangoutLink}" target="_blank" rel="noopener noreferrer" class="btn primary" style="font-size:11px;padding:4px 8px" onclick="event.stopPropagation()">
                                <i data-lucide="video" style="width:12px;height:12px"></i>
                                Join
                              </a>
                            ` : ''}
                          </div>
                        </div>
                      `}).join('')
                    }
                  </div>
                </div>
              `
            }).join('')}
          </div>
        </div>
      </div>
    `
  }

  prepareMeeting(meetingId) {
    const meeting = MOCK_DATA.calendarEvents.find(e => e.id === meetingId)
    if (!meeting) return
    const attendeeList = meeting.attendees && meeting.attendees.length > 0
      ? `\nAttendees: ${meeting.attendees.map(a => a.displayName).join(', ')}`
      : ''
    const prompt = `Help me prepare for this meeting:\n\n**${meeting.summary}**\nDate: ${new Date(meeting.start).toLocaleDateString('en-US', {weekday:'long',month:'short',day:'numeric'})} at ${new Date(meeting.start).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}\nLocation: ${meeting.location || 'Not specified'}${attendeeList}\n\nPlease help me:\n1. Identify key topics to discuss\n2. Suggest 2-3 questions I should ask\n3. Note any preparation I should do beforehand\n4. Draft a brief opening or agenda`
    window.dispatchEvent(new CustomEvent('open-claude-task', {
      detail: { task: { title: meeting.summary }, prompt }
    }))
  }

  // ─── UPDATES PAGE (Slack + Jira tabs) ─────────────────────
  renderUpdatesPage(el) {
    el.innerHTML = `
      <div class="updates-page">
        <div class="updates-tabs">
          <button class="updates-tab ${this.updatesTab === 'slack' ? 'active' : ''}" onclick="app.updatesTab='slack'; app.renderPage()">
            <i data-lucide="message-square" style="width:16px;height:16px"></i>
            Slack
          </button>
          <button class="updates-tab ${this.updatesTab === 'jira' ? 'active' : ''}" onclick="app.updatesTab='jira'; app.renderPage()">
            <i data-lucide="file-text" style="width:16px;height:16px"></i>
            Jira
          </button>
        </div>
        <div class="updates-content">
          ${this.updatesTab === 'slack' ? this.getSlackPageHtml() : this.getReportPageHtml()}
        </div>
      </div>
    `
  }

  getSlackPageHtml() {
    const messages = MOCK_DATA.slackMessages
    const selectedId = this.selectedSlackMessage

    return `
      <div class="slack-page embedded">
        <div class="slack-tabs">
          <button class="slack-tab active" onclick="app.slackTab='inbox'; app.renderPage()">
            <i data-lucide="inbox" style="width:14px;height:14px"></i>
            Inbox
            ${messages.filter(m => m.unread).length > 0 ? `<span class="slack-tab-badge">${messages.filter(m => m.unread).length}</span>` : ''}
          </button>
          <button class="slack-tab" onclick="app.slackTab='updates'; app.renderPage()">
            Bet Updates
          </button>
          <button class="slack-tab" onclick="app.slackTab='freeform'; app.renderPage()">
            Free-form Message
          </button>
          <button class="slack-tab" onclick="app.slackTab='tl'; app.renderPage()">
            <i data-lucide="sparkles" style="width:14px;height:14px"></i>
            Thought Leadership
          </button>
        </div>

        <div class="slack-content">
          <div class="slack-inbox-tab">
            <div class="slack-inbox-header">
              <h3>Recent Mentions & Messages</h3>
              <button class="btn">
                <i data-lucide="refresh-cw" style="width:14px;height:14px"></i>
                Refresh
              </button>
            </div>

            ${messages.length === 0 ? `
              <div class="slack-empty">
                <i data-lucide="inbox" style="width:40px;height:40px"></i>
                <h3>No recent messages</h3>
                <p>When someone mentions you or sends a DM, it will appear here.</p>
              </div>
            ` : `
              <div class="slack-inbox-list">
                ${messages.map(msg => `
                  <div class="slack-inbox-item ${selectedId === msg.id ? 'selected' : ''}" data-msg-id="${msg.id}">
                    <div class="slack-inbox-item-header" onclick="app.toggleSlackMessage('${msg.id}')">
                      <div class="slack-inbox-meta">
                        <span class="slack-inbox-type ${msg.type}">
                          <i data-lucide="${msg.type === 'dm' ? 'message-square' : 'at-sign'}" style="width:12px;height:12px"></i>
                          ${msg.type === 'dm' ? 'DM' : 'Mention'}
                        </span>
                        <span class="slack-inbox-channel">
                          ${msg.type === 'dm' ? msg.userName : `#${msg.channelName}`}
                        </span>
                        <span class="slack-inbox-time">
                          ${new Date(msg.timestamp).toLocaleString()}
                        </span>
                      </div>
                      <div class="slack-inbox-sender">${msg.userName}</div>
                    </div>
                    <div class="slack-inbox-text">${msg.text}</div>

                    ${selectedId === msg.id ? `
                      <div class="slack-reply-section">
                        <div class="slack-reply-actions">
                          <span class="slack-quick-reply-label">AI Response:</span>
                          <div class="slack-quick-reply-btns">
                            <button class="btn slack-quick-reply-btn primary" onclick="app.generateQuickReply('${msg.id}', 'default')">
                              <i data-lucide="zap" style="width:12px;height:12px"></i>
                              Auto
                            </button>
                            <button class="btn slack-quick-reply-btn" onclick="app.generateQuickReply('${msg.id}', 'acknowledge')">
                              <i data-lucide="thumbs-up" style="width:12px;height:12px"></i>
                              Acknowledge
                            </button>
                            <button class="btn slack-quick-reply-btn" onclick="app.generateQuickReply('${msg.id}', 'question')">
                              <i data-lucide="help-circle" style="width:12px;height:12px"></i>
                              Question
                            </button>
                            <button class="btn slack-quick-reply-btn" onclick="app.generateQuickReply('${msg.id}', 'schedule')">
                              <i data-lucide="clock" style="width:12px;height:12px"></i>
                              Schedule
                            </button>
                          </div>
                        </div>
                        <textarea class="slack-reply-input" id="reply-${msg.id}" placeholder="Write your reply or use AI to generate one..." rows="4">${this.slackReplyDraft || ''}</textarea>
                        <div class="slack-refine-section">
                          <input type="text" class="slack-refine-input" placeholder="Refine: e.g., 'make it friendlier', 'add more detail', 'be more direct'">
                          <button class="btn slack-refine-btn">
                            <i data-lucide="wand-2" style="width:14px;height:14px"></i>
                            Refine
                          </button>
                        </div>
                        <div class="slack-reply-send">
                          <button class="btn primary">
                            <i data-lucide="reply" style="width:14px;height:14px"></i>
                            Send Reply
                          </button>
                        </div>
                      </div>
                    ` : ''}
                  </div>
                `).join('')}
              </div>
            `}
          </div>
        </div>
      </div>
    `
  }

  toggleSlackMessage(msgId) {
    if (this.selectedSlackMessage === msgId) {
      this.selectedSlackMessage = null
      this.slackReplyDraft = ''
    } else {
      this.selectedSlackMessage = msgId
      this.slackReplyDraft = ''
    }
    this.renderPage()
  }

  generateQuickReply(msgId, type) {
    const msg = MOCK_DATA.slackMessages.find(m => m.id === msgId)
    if (!msg) return

    const replies = {
      default: `Thanks for reaching out, ${msg.userName.split(' ')[0]}! Let me look into this and get back to you shortly. I'll review the details and follow up within the hour.`,
      acknowledge: `Got it, thanks ${msg.userName.split(' ')[0]}! I'll take a look at this.`,
      question: `Thanks ${msg.userName.split(' ')[0]}. A couple of quick questions:\n\n1. What's the timeline on this?\n2. Are there any blockers I should know about?\n\nHappy to jump on a call if easier.`,
      schedule: `Hey ${msg.userName.split(' ')[0]}! Let me find a time that works. How about tomorrow afternoon? I'll send a calendar invite.`
    }

    this.slackReplyDraft = replies[type] || replies.default
    this.renderPage()

    // Focus the textarea after render
    setTimeout(() => {
      const textarea = document.getElementById(`reply-${msgId}`)
      if (textarea) {
        textarea.value = this.slackReplyDraft
        textarea.focus()
      }
    }, 50)
  }

  getReportPageHtml() {
    const bets = MOCK_DATA.bets

    return `
      <div class="report-page" style="padding:16px">
        <div class="card">
          <div class="card-header">
            <h3>Progress Reports</h3>
            <i data-lucide="file-text" style="width:18px;height:18px;color:var(--accent-blue)"></i>
          </div>
          <div class="card-body" style="padding:0">
            ${bets.filter(b => b.jiraTicket).map(bet => `
              <div class="bet-card" style="cursor:pointer">
                <div class="bet-card-header">
                  <div>
                    <div class="bet-card-title">${bet.name}</div>
                    <div class="bet-card-meta">
                      <span class="bet-card-domain">${bet.domain}</span>
                      <span style="font-size:11px;color:var(--text-muted)">${bet.jiraTicket}</span>
                    </div>
                  </div>
                  <span class="status-badge active">
                    <i data-lucide="check-circle" style="width:12px;height:12px"></i>
                    ${bet.phase}
                  </span>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
        <div style="margin-top:16px;display:flex;gap:8px">
          <button class="btn primary">
            <i data-lucide="send" style="width:14px;height:14px"></i>
            Generate & Send Reports
          </button>
        </div>
      </div>
    `
  }

  // ─── METRICS PAGE ──────────────────────────────────────────
  toggleFavoriteMetric(metricName) {
    if (this.favoriteMetrics.has(metricName)) {
      this.favoriteMetrics.delete(metricName)
    } else {
      this.favoriteMetrics.add(metricName)
    }
    this.renderPage()
  }

  renderMetricsPage(el) {
    const metrics = MOCK_DATA.metrics
    const favCount = this.favoriteMetrics.size
    let filtered = metrics.filter(m => {
      if (this.metricsFilterFavorites && !this.favoriteMetrics.has(m.name)) return false
      if (!this.metricsSearch) return true
      return m.name.toLowerCase().includes(this.metricsSearch.toLowerCase()) ||
        m.description.toLowerCase().includes(this.metricsSearch.toLowerCase())
    })

    el.innerHTML = `
      <div class="metrics-page">
        <div class="metrics-header">
          <div class="metrics-title">
            <i data-lucide="bar-chart-3" style="width:24px;height:24px"></i>
            <h1>Metrics</h1>
          </div>
          <p class="metrics-subtitle">
            ${metrics.length} metrics from
            <a href="#" class="metrics-link">dbt semantic layer</a>
          </p>
          <div class="metrics-toolbar">
            <div class="metrics-search">
              <i data-lucide="search" style="width:16px;height:16px"></i>
              <input type="text" placeholder="Search metrics..." value="${this.metricsSearch}" oninput="app.metricsSearch=this.value; app.renderPage()">
            </div>
            <button class="metrics-favorite-filter ${this.metricsFilterFavorites ? 'active' : ''}" onclick="app.metricsFilterFavorites=!app.metricsFilterFavorites; app.renderPage()" title="${this.metricsFilterFavorites ? 'Show all metrics' : 'Show favorites only'}">
              <i data-lucide="star" style="width:16px;height:16px"></i>
              Favorites${favCount > 0 ? ` (${favCount})` : ''}
            </button>
            <button class="metrics-refresh">
              <i data-lucide="refresh-cw" style="width:16px;height:16px"></i>
              Refresh
            </button>
          </div>
        </div>

        <div class="metrics-grid">
          ${filtered.map(metric => {
            const expanded = this.expandedMetrics[metric.name]
            const isFav = this.favoriteMetrics.has(metric.name)
            const lastVal = metric.sampleData[metric.sampleData.length - 1]?.value
            const prevVal = metric.sampleData[metric.sampleData.length - 2]?.value
            const trend = prevVal ? ((lastVal - prevVal) / prevVal * 100).toFixed(1) : 0
            const trendDir = trend > 0 ? 'up' : 'down'
            const trendIcon = trend > 0 ? 'trending-up' : 'trending-down'

            return `
              <div class="metric-card ${expanded ? 'expanded' : ''}">
                <div class="metric-card-header" onclick="app.expandedMetrics['${metric.name}']=!app.expandedMetrics['${metric.name}']; app.renderPage()">
                  <button class="metric-favorite-btn ${isFav ? 'active' : ''}" onclick="event.stopPropagation(); app.toggleFavoriteMetric('${metric.name}')" title="${isFav ? 'Remove from favorites' : 'Add to favorites'}">
                    <i data-lucide="star" style="width:16px;height:16px"></i>
                  </button>
                  <div class="metric-card-info">
                    <div class="metric-card-title-row">
                      <h3>${metric.name.replace(/_/g, ' ')}</h3>
                      <span class="metric-trend ${trendDir}">
                        <i data-lucide="${trendIcon}" style="width:12px;height:12px"></i>
                        ${Math.abs(trend)}%
                      </span>
                    </div>
                    <p>${metric.description}</p>
                  </div>
                  <button class="metric-card-toggle">
                    <i data-lucide="${expanded ? 'chevron-up' : 'chevron-down'}" style="width:16px;height:16px"></i>
                  </button>
                </div>
                ${expanded ? `
                  <div class="metric-card-body">
                    <div class="metric-config">
                      <div class="config-field">
                        <label>GROUP BY</label>
                        <select>
                          <option>None</option>
                          ${metric.dimensions.map(d => `<option>${d.name}</option>`).join('')}
                        </select>
                      </div>
                      <div class="config-field">
                        <label>TIME GRAIN</label>
                        <select>
                          <option>month</option>
                          <option>week</option>
                          <option>day</option>
                        </select>
                      </div>
                      <div class="config-field">
                        <label>DATE RANGE</label>
                        <select>
                          <option>Last 12 months</option>
                          <option>Last 6 months</option>
                          <option>Last 3 months</option>
                        </select>
                      </div>
                      <button class="btn-run">
                        <i data-lucide="play" style="width:14px;height:14px"></i>
                        Run
                      </button>
                    </div>
                    <div class="metric-results">
                      <div class="results-header">
                        <span class="results-count">${metric.sampleData.length} rows</span>
                      </div>
                      <div class="results-table-container">
                        <table class="results-table">
                          <thead><tr><th>Month</th><th>Value</th></tr></thead>
                          <tbody>
                            ${metric.sampleData.map(d => `<tr><td>${d.month}</td><td>${typeof d.value === 'number' ? d.value.toLocaleString() : d.value}</td></tr>`).join('')}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                ` : ''}
              </div>
            `
          }).join('')}
          ${filtered.length === 0 ? `<div class="metrics-empty">No metrics match "${this.metricsSearch}"</div>` : ''}
        </div>
      </div>
    `
  }

  // ─── SETTINGS PAGE ────────────────────────────────────────
  renderSettingsPage(el) {
    const integrationsHtml = `
      <div class="settings-section">
        <h2>Connected Services</h2>
        <p class="settings-section-desc">Connect external services to enable calendar sync, Slack messaging, and Jira integration.</p>
        <div class="integration-cards">
          <div class="integration-card">
            <div class="integration-icon google"><i data-lucide="calendar" style="width:24px;height:24px"></i></div>
            <div class="integration-info">
              <h3>Google Calendar</h3>
              <p>View and manage calendar events</p>
            </div>
            <div class="integration-status">
              <span class="status-badge connected"><i data-lucide="check" style="width:12px;height:12px"></i> Connected</span>
            </div>
          </div>
          <div class="integration-card">
            <div class="integration-icon slack"><i data-lucide="message-square" style="width:24px;height:24px"></i></div>
            <div class="integration-info">
              <h3>Slack</h3>
              <p>Send updates and receive messages</p>
            </div>
            <div class="integration-status">
              <span class="status-badge connected"><i data-lucide="check" style="width:12px;height:12px"></i> Connected</span>
              <span class="status-mode">OAuth</span>
            </div>
          </div>
          <div class="integration-card">
            <div class="integration-icon jira"><i data-lucide="file-text" style="width:24px;height:24px"></i></div>
            <div class="integration-info">
              <h3>Jira</h3>
              <p>Track and update tickets</p>
            </div>
            <div class="integration-status">
              <span class="status-badge connected"><i data-lucide="check" style="width:12px;height:12px"></i> Connected</span>
            </div>
          </div>
        </div>
      </div>
    `

    const preferencesHtml = `
      <div class="settings-section">
        <h2>Appearance</h2>
        <div class="preference-row">
          <div class="preference-info">
            <h3>Theme</h3>
            <p>Choose your preferred color scheme</p>
          </div>
          <div class="preference-control">
            <button class="theme-option ${!this.isDark ? 'active' : ''}" onclick="app.isDark=false; document.documentElement.dataset.theme='light'; app.renderPage(); app.renderSidebar()">
              <i data-lucide="sun" style="width:14px;height:14px"></i> Light
            </button>
            <button class="theme-option ${this.isDark ? 'active' : ''}" onclick="app.isDark=true; document.documentElement.dataset.theme='dark'; app.renderPage(); app.renderSidebar()">
              <i data-lucide="moon" style="width:14px;height:14px"></i> Dark
            </button>
          </div>
        </div>
        <div class="preference-row">
          <div class="preference-info">
            <h3>Notifications</h3>
            <p>Browser notifications for Slack messages</p>
          </div>
          <div class="preference-control">
            <button class="theme-option active">
              <i data-lucide="bell" style="width:14px;height:14px"></i> On
            </button>
          </div>
        </div>
        <div class="preference-row">
          <div class="preference-info">
            <h3>Default Task View</h3>
            <p>Choose how tasks are displayed</p>
          </div>
          <div class="preference-control">
            <select class="preference-select">
              <option>Board</option>
              <option>List</option>
            </select>
          </div>
        </div>
      </div>
    `

    const analyticsHtml = `
      <div class="settings-section analytics-section">
        <h2>Usage Analytics</h2>
        <p class="settings-section-desc">Overview of your Product OS usage patterns</p>

        <div class="analytics-summary-grid">
          <div class="analytics-summary-card blue">
            <div class="summary-icon"><i data-lucide="eye" style="width:18px;height:18px"></i></div>
            <div><div class="summary-value">247</div><div class="summary-label">Page Views</div></div>
          </div>
          <div class="analytics-summary-card green">
            <div class="summary-icon"><i data-lucide="mouse-pointer" style="width:18px;height:18px"></i></div>
            <div><div class="summary-value">1,432</div><div class="summary-label">Interactions</div></div>
          </div>
          <div class="analytics-summary-card purple">
            <div class="summary-icon"><i data-lucide="zap" style="width:18px;height:18px"></i></div>
            <div><div class="summary-value">38</div><div class="summary-label">Features Used</div></div>
          </div>
          <div class="analytics-summary-card amber">
            <div class="summary-icon"><i data-lucide="users" style="width:18px;height:18px"></i></div>
            <div><div class="summary-value">12</div><div class="summary-label">Active Days</div></div>
          </div>
        </div>

        <div class="analytics-subsection">
          <h3>Feature Usage</h3>
          <div class="feature-bars">
            ${[
              { name: 'Dashboard', count: 89, pct: 100 },
              { name: 'Task Board', count: 67, pct: 75 },
              { name: 'Calendar', count: 45, pct: 50 },
              { name: 'Updates', count: 38, pct: 43 },
              { name: 'Metrics', count: 23, pct: 26 },
              { name: 'Goals', count: 18, pct: 20 },
              { name: 'Terminal', count: 12, pct: 13 }
            ].map(f => `
              <div class="feature-bar-row">
                <div class="feature-name">${f.name}</div>
                <div class="feature-bar-container">
                  <div class="feature-bar-fill" style="width:${f.pct}%"></div>
                </div>
                <div class="feature-count">${f.count}</div>
              </div>
            `).join('')}
          </div>
        </div>

        <div class="analytics-subsection">
          <h3>API Performance</h3>
          <div class="api-table-container">
            <table class="api-table">
              <thead><tr><th>Endpoint</th><th>Calls</th><th>Avg (ms)</th><th>Error %</th></tr></thead>
              <tbody>
                <tr><td class="endpoint-cell">/api/bets</td><td>156</td><td>45</td><td>0%</td></tr>
                <tr><td class="endpoint-cell">/api/tasks</td><td>234</td><td>38</td><td>0%</td></tr>
                <tr><td class="endpoint-cell">/api/calendar/week</td><td>89</td><td>120</td><td>1.1%</td></tr>
                <tr><td class="endpoint-cell">/api/slack/inbox</td><td>178</td><td>95</td><td>0.5%</td></tr>
                <tr><td class="endpoint-cell">/api/metrics/dbt/catalog</td><td>34</td><td>210</td><td>2.9%</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `

    el.innerHTML = `
      <div class="settings-page">
        <div class="settings-header">
          <div class="settings-title">
            <i data-lucide="settings" style="width:24px;height:24px"></i>
            <h1>Settings</h1>
          </div>
          <p class="settings-subtitle">Manage integrations, preferences, and analytics</p>
        </div>

        <div class="settings-tabs">
          <button class="settings-tab ${this.settingsTab === 'integrations' ? 'active' : ''}" onclick="app.settingsTab='integrations'; app.renderPage()">
            <i data-lucide="link-2" style="width:16px;height:16px"></i>
            Integrations
          </button>
          <button class="settings-tab ${this.settingsTab === 'preferences' ? 'active' : ''}" onclick="app.settingsTab='preferences'; app.renderPage()">
            <i data-lucide="palette" style="width:16px;height:16px"></i>
            Preferences
          </button>
          <button class="settings-tab ${this.settingsTab === 'analytics' ? 'active' : ''}" onclick="app.settingsTab='analytics'; app.renderPage()">
            <i data-lucide="bar-chart-3" style="width:16px;height:16px"></i>
            Analytics
          </button>
        </div>

        <div class="settings-content">
          ${this.settingsTab === 'integrations' ? integrationsHtml :
            this.settingsTab === 'preferences' ? preferencesHtml : analyticsHtml}
        </div>
      </div>
    `
  }

  // ─── DIAGRAMS PAGE ────────────────────────────────────────
  renderDiagramsPage(el) {
    el.innerHTML = `
      <header class="content-header">
        <h2>Diagrams</h2>
      </header>
      <div class="content-body">
        <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:calc(100vh - 200px);gap:16px">
          <div style="width:100%;height:100%;border:1px solid var(--border-color);border-radius:8px;background:var(--bg-secondary);display:flex;align-items:center;justify-content:center">
            <div class="empty-state">
              <i data-lucide="pen-tool" style="width:48px;height:48px;color:var(--text-muted)"></i>
              <h3>Excalidraw</h3>
              <p>Interactive whiteboard for diagrams and architecture sketches</p>
              <p style="font-size:12px;color:var(--text-muted)">Excalidraw integration is not available in the static demo</p>
            </div>
          </div>
        </div>
      </div>
    `
  }

  // ─── BET VIEWER ────────────────────────────────────────────
  renderBetViewer(el) {
    const bet = MOCK_DATA.bets.find(b => b.slug === this.currentBet || b.name === this.currentBet)
    if (!bet) {
      el.innerHTML = `<header class="content-header"><h2>Bet not found</h2></header><div class="content-body"><div class="empty-state"><p>Could not find bet: ${this.currentBet}</p></div></div>`
      return
    }

    const BET_FILES = [
      { key: 'hypothesis', label: 'Hypothesis', icon: 'lightbulb' },
      { key: 'problem_frame', label: 'Problem Frame', icon: 'target' },
      { key: 'prd', label: 'PRD', icon: 'file-check' },
      { key: 'evidence', label: 'Evidence', icon: 'flask-conical' },
      { key: 'status', label: 'Status', icon: 'book-open' },
      { key: 'decision_log', label: 'Decision Log', icon: 'history' },
      { key: 'success_metrics', label: 'Success Metrics', icon: 'bar-chart-3' }
    ]

    const activeFileConfig = BET_FILES.find(f => f.key === this.activeBetFile) || BET_FILES[4]
    const content = bet.files?.[this.activeBetFile] || ''
    const renderedContent = content ? marked.parse(content) : ''

    el.innerHTML = `
      <header class="content-header">
        <div>
          <div class="breadcrumb">
            <span>${bet.domain}</span>
            <span>/</span>
            <span>active_bets</span>
            <span>/</span>
            <i data-lucide="lightbulb" style="width:14px;height:14px"></i>
            <span style="color:var(--text-primary)">${bet.name}</span>
          </div>
        </div>
        <div class="toolbar-actions">
          <button class="btn">
            <i data-lucide="edit-3" style="width:14px;height:14px"></i>
            Edit
          </button>
        </div>
      </header>
      <div class="content-body" style="padding:0">
        <div class="document-viewer">
          <div class="document-sidebar">
            <div class="document-sidebar-header">Bet Documents</div>
            <div class="document-list">
              ${BET_FILES.map(file => `
                <div class="document-list-item ${this.activeBetFile === file.key ? 'active' : ''}"
                     onclick="app.activeBetFile='${file.key}'; app.renderPage()"
                     style="opacity:${bet.files?.[file.key] ? 1 : 0.5}">
                  <i data-lucide="${file.icon}" style="width:16px;height:16px"></i>
                  ${file.label}
                </div>
              `).join('')}
            </div>
          </div>
          <div class="document-content">
            <div class="document-toolbar">
              <div class="document-title" style="display:flex;align-items:center;gap:8px">
                <i data-lucide="${activeFileConfig.icon}" style="width:18px;height:18px"></i>
                ${activeFileConfig.label}
              </div>
            </div>
            ${renderedContent ? `
              <div class="document-body">
                <div class="markdown-content">${renderedContent}</div>
              </div>
            ` : `
              <div class="document-body">
                <div class="empty-state">
                  <i data-lucide="${activeFileConfig.icon}" style="width:32px;height:32px"></i>
                  <h3>No ${activeFileConfig.label}</h3>
                  <p>This document hasn't been created yet</p>
                </div>
              </div>
            `}
          </div>
        </div>
      </div>
    `
  }

  // ─── DOMAIN PAGE ──────────────────────────────────────────
  renderDomainPage(el) {
    const domain = MOCK_DATA.domains.find(d => d.name === this.currentDomain)
    const domainBets = MOCK_DATA.bets.filter(b => b.domain === this.currentDomain)

    if (!domain) {
      el.innerHTML = `<header class="content-header"><h2>Domain not found</h2></header>`
      return
    }

    el.innerHTML = `
      <header class="content-header">
        <h2>${domain.name}</h2>
      </header>
      <div class="content-body">
        <div class="dashboard">
          <div class="card">
            <div class="card-header">
              <h3>Goals</h3>
              <i data-lucide="target" style="width:18px;height:18px;color:var(--accent-purple)"></i>
            </div>
            <div class="card-body" style="padding:0">
              ${domain.goals.map(goal => `
                <div style="padding:12px 16px;border-bottom:1px solid var(--border-color)">
                  <div style="font-weight:500;color:var(--text-primary)">${goal.title}</div>
                  <div style="font-size:12px;color:var(--text-secondary);margin-top:4px">${goal.description}</div>
                </div>
              `).join('')}
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <h3>Active Bets</h3>
              <i data-lucide="lightbulb" style="width:18px;height:18px;color:var(--accent-blue)"></i>
            </div>
            <div class="card-body" style="padding:0">
              ${domainBets.map(bet => `
                <div class="bet-card" onclick="app.navigate('bet', '${bet.domain}', '${bet.slug}')" style="cursor:pointer">
                  <div class="bet-card-header">
                    <div>
                      <div class="bet-card-title">${bet.name}</div>
                      <div class="bet-card-meta">
                        <span class="bet-card-owner"><i data-lucide="user" style="width:10px;height:10px"></i>${bet.owner}</span>
                      </div>
                    </div>
                    <span class="status-badge active">${bet.phase}</span>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      </div>
    `
  }

  // ─── STRATEGY PAGE ────────────────────────────────────────
  renderStrategyPage(el) {
    el.innerHTML = `
      <header class="content-header">
        <h2>Strategy Documents</h2>
      </header>
      <div class="content-body">
        <div class="card">
          <div class="card-body">
            <div class="markdown-content">
              <h1>FinE Alliance Strategy v4</h1>
              <p>FinE is the financial operating system behind every Spotify launch — ensuring every product, in every market, runs with clarity, control, and scale.</p>
              <h2>Strategic Pillars</h2>
              <ol>
                <li><strong>People & Flow</strong> — Unified org, consistent flow measurement, delivery efficiency</li>
                <li><strong>Monetization Speed</strong> — Revenue and cost visibility at the point of decision</li>
                <li><strong>FinE Platform</strong> — Reusable capabilities, reduced complexity, golden paths</li>
                <li><strong>AI Compatibility</strong> — Preparing systems for safe automation and GenAI</li>
                <li><strong>Structured Data</strong> — Data governance, producer experience, data products</li>
              </ol>
            </div>
          </div>
        </div>
      </div>
    `
  }

  // ─── TERMINAL PANEL ───────────────────────────────────────
  addTerminal() {
    const newTerminal = {
      id: this.nextTerminalId++,
      name: `Terminal ${this.terminals.length + 1}`,
      history: [
        { type: 'system', text: 'Claude PM Copilot v1.1.3' },
        { type: 'system', text: 'Type a message to get help with product management tasks.' }
      ]
    }
    this.terminals.push(newTerminal)
    this.activeTerminalId = newTerminal.id
    this.renderTerminal()
  }

  closeTerminalTab(terminalId) {
    if (this.terminals.length <= 1) {
      // Last terminal - close the panel
      this.terminalOpen = false
      this.renderTerminal()
      this.renderSidebar()
      return
    }
    this.terminals = this.terminals.filter(t => t.id !== terminalId)
    if (this.activeTerminalId === terminalId) {
      this.activeTerminalId = this.terminals[this.terminals.length - 1].id
    }
    this.renderTerminal()
  }

  toggleMaximize() {
    this.terminalMaximized = !this.terminalMaximized
    this.renderTerminal()
  }

  getClaudeResponse(input) {
    const lower = (input || '').toLowerCase()
    if (lower.includes('prepare') || lower.includes('meeting')) {
      return 'Here\'s a preparation brief for your meeting:\n\n**Key Topics:**\n1. Review current sprint progress and any blockers\n2. Discuss upcoming milestones and timeline adjustments\n3. Align on priorities for next week\n\n**Suggested Questions:**\n- What are the biggest risks to our Q1 targets?\n- Are there any dependencies we need to unblock?\n- Do we need to adjust scope based on recent learnings?\n\n**Preparation Checklist:**\n- [ ] Review latest status updates from team\n- [ ] Check Jira board for blocked items\n- [ ] Prepare 2-minute summary of your bets\' progress'
    }
    if (lower.includes('cost allocation') || lower.includes('self-serve')) {
      return 'Based on your current bets and priorities, I\'d recommend focusing on the Self-Serve Cost Allocation discovery work. The user research is complete and the next step is finalizing UI mockups.\n\n**Current Status:**\n- 8/8 user interviews completed\n- Key insight: preview functionality is a must-have\n- Rule builder approach selected (visual node-based)\n\n**Next Steps:**\n1. Finalize UI mockups with design team\n2. Schedule prototype review with finance pilot group\n3. Write technical spec for allocation engine integration'
    }
    if (lower.includes('blocked') || lower.includes('netsuite')) {
      return 'Looking at your task board, the Netsuite API integration is blocked waiting for API credentials from IT.\n\n**Suggested Actions:**\n1. Send a follow-up to IT with escalation to your manager\n2. Identify alternative API endpoints that may already be provisioned\n3. In parallel, build the integration layer with mock data\n\nWant me to draft a follow-up message to IT?'
    }
    if (lower.includes('reconciliation')) {
      return 'The automated reconciliation parallel run shows 94% accuracy. That\'s promising but below the 95% target.\n\n**Edge Cases to Investigate:**\n- Currency conversion timing differences (3% of mismatches)\n- Refund processing delays (2% of mismatches)\n- Partial payment allocations (1% of mismatches)\n\nI recommend scheduling a deep-dive with Sarah to review the edge case patterns.'
    }
    if (lower.includes('revenue') || lower.includes('dashboard')) {
      return 'Your revenue dashboard bet is in implementation phase. The estimation model has been validated at 95% accuracy within 4 hours. Next milestone is the dashboard UI.\n\n**Progress:**\n- [x] Data pipeline architecture approved\n- [x] Streaming ingestion implemented\n- [x] Estimation model validated\n- [ ] Dashboard UI complete\n- [ ] Anomaly detection tuned'
    }
    const responses = [
      'Based on your current bets and priorities, I\'d recommend focusing on the Self-Serve Cost Allocation discovery work. The user research is complete and the next step is finalizing UI mockups.',
      'I can see you have meetings today. Would you like me to help prepare talking points based on the current status of your active bets?',
      'Looking at your task board, the Netsuite API integration is blocked. Would you like me to draft a follow-up message to IT about the API credentials?',
      'The automated reconciliation parallel run shows 94% accuracy. That\'s promising but below the 95% target. Want me to analyze the edge cases?',
      'Your revenue dashboard bet is in implementation phase. The estimation model has been validated at 95% accuracy within 4 hours. Next milestone is the dashboard UI.'
    ]
    return responses[Math.floor(Math.random() * responses.length)]
  }

  renderTerminal() {
    const panel = document.getElementById('terminalPanel')
    if (!panel) return

    panel.className = `terminal-panel ${this.terminalOpen ? 'open' : 'closed'} ${this.terminalMaximized ? 'maximized' : ''}`

    // Set width for side panel mode
    if (this.terminalOpen && !this.terminalMaximized) {
      panel.style.width = '480px'
      panel.style.minWidth = '480px'
    } else {
      panel.style.width = ''
      panel.style.minWidth = ''
    }

    // Toggle terminal-visible class on app container so main content adjusts
    const appEl = document.getElementById('app')
    if (appEl) {
      appEl.classList.toggle('terminal-visible', this.terminalOpen && !this.terminalMaximized)
    }

    if (!this.terminalOpen) {
      panel.innerHTML = ''
      return
    }

    const activeTerminal = this.terminals.find(t => t.id === this.activeTerminalId)
    if (!activeTerminal) return

    // Initialize with a welcome if empty
    if (activeTerminal.history.length === 0) {
      activeTerminal.history = [
        { type: 'system', text: 'Claude PM Copilot v1.1.3' },
        { type: 'system', text: 'Type a message to get help with product management tasks.' },
        { type: 'prompt', text: 'What would you like to work on today?' }
      ]
    }

    panel.innerHTML = `
      ${!this.terminalMaximized ? '<div class="terminal-resize-handle"></div>' : ''}
      <div class="terminal-panel-header">
        <div class="terminal-tabs">
          ${this.terminals.map(term => `
            <div class="terminal-tab ${term.id === this.activeTerminalId ? 'active' : ''}" onclick="app.activeTerminalId=${term.id}; app.renderTerminal()">
              <i data-lucide="terminal" style="width:12px;height:12px"></i>
              <span class="terminal-tab-name">${term.name}</span>
              <button class="terminal-tab-close" title="Close terminal" onclick="event.stopPropagation(); app.closeTerminalTab(${term.id})">
                <i data-lucide="x" style="width:12px;height:12px"></i>
              </button>
            </div>
          `).join('')}
          <button class="terminal-add-btn" title="New terminal" onclick="app.addTerminal()">
            <i data-lucide="plus" style="width:14px;height:14px"></i>
          </button>
        </div>
        <div class="terminal-header-actions">
          <button class="terminal-maximize-btn" title="${this.terminalMaximized ? 'Restore' : 'Maximize'}" onclick="app.toggleMaximize()">
            <i data-lucide="${this.terminalMaximized ? 'minimize-2' : 'maximize-2'}" style="width:14px;height:14px"></i>
          </button>
          <button class="terminal-close-btn" onclick="app.toggleTerminal()" title="Close panel (Ctrl+\`)">
            <i data-lucide="x" style="width:16px;height:16px"></i>
          </button>
        </div>
      </div>
      <div class="terminal-panel-body">
        <div id="terminalBody" style="height:100%;background:var(--bg-primary);font-family:'JetBrains Mono',monospace;font-size:13px;padding:12px;overflow-y:auto;color:var(--text-primary)">
          ${activeTerminal.history.map(entry => {
            if (entry.type === 'system') return `<div style="color:var(--text-muted);margin-bottom:4px">$ ${entry.text}</div>`
            if (entry.type === 'prompt') return `<div style="color:var(--accent-blue);margin:8px 0 4px;white-space:pre-wrap">${entry.text}</div>`
            if (entry.type === 'response') return `<div style="color:var(--accent-green);margin:4px 0 8px;white-space:pre-wrap">${entry.text}</div>`
            if (entry.type === 'user') return `<div style="color:var(--accent-purple);margin:4px 0"><span style="color:var(--text-muted)">></span> ${entry.text}</div>`
            return ''
          }).join('')}
          <div style="display:flex;align-items:center;gap:8px;margin-top:8px">
            <span style="color:var(--text-muted)">></span>
            <input type="text" id="terminalInput" style="flex:1;background:transparent;border:none;outline:none;color:var(--text-primary);font-family:inherit;font-size:inherit"
              placeholder="Type a message..."
              onkeydown="if(event.key==='Enter'){app.handleTerminalInput(this.value);this.value=''}">
          </div>
        </div>
      </div>
    `
    lucide.createIcons({ nameAttr: 'data-lucide' })

    // Scroll to bottom and focus input
    const body = document.getElementById('terminalBody')
    if (body) body.scrollTop = body.scrollHeight
    const input = document.getElementById('terminalInput')
    if (input) input.focus()
  }

  handleTerminalInput(text) {
    if (!text.trim()) return
    const terminal = this.terminals.find(t => t.id === this.activeTerminalId)
    if (!terminal) return

    terminal.history.push({ type: 'user', text })
    this.renderTerminal()

    // Simulate Claude response with delay
    setTimeout(() => {
      terminal.history.push({
        type: 'response',
        text: this.getClaudeResponse(text)
      })
      this.renderTerminal()
    }, 600)
  }
}

// Initialize the app
const app = new ProductOSDemo()
