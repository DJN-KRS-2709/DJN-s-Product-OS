// Mock API Layer for PM OS Demo
// This simulates all backend API calls with realistic delays and responses

class MockAPI {
  constructor(data) {
    this.data = data;
    this.latency = { min: 100, max: 500 }; // Simulated network latency
  }

  // Simulate network delay
  async delay() {
    const ms = Math.random() * (this.latency.max - this.latency.min) + this.latency.min;
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  // Log API call for demo purposes
  logCall(method, endpoint, data = null) {
    console.log(`%c[API] ${method} ${endpoint}`, 'color: #58a6ff', data || '');
  }

  // Structure endpoints
  async getStructure() {
    this.logCall('GET', '/api/structure');
    await this.delay();
    return {
      domains: this.data.domains.map(d => ({
        name: d.name,
        path: d.path,
        goals: d.goals,
        folders: [
          { name: '01_active_bets', path: `${d.path}/01_active_bets` },
          { name: '02_parking_lot', path: `${d.path}/02_parking_lot` },
          { name: '03_killed_ideas', path: `${d.path}/03_killed_ideas` },
          { name: '04_decisions', path: `${d.path}/04_decisions` }
        ],
        activeBets: d.activeBets.map(b => ({
          name: b,
          path: `${d.path}/01_active_bets/${b}`
        }))
      })),
      strategy: this.data.strategy
    };
  }

  // File endpoints
  async getFile(path) {
    this.logCall('GET', `/api/file?path=${path}`);
    await this.delay();

    // Find bet and return the appropriate file
    const bet = this.data.bets.find(b => path.includes(b.slug));
    if (bet) {
      const fileName = path.split('/').pop().replace('.md', '');
      if (bet.files && bet.files[fileName]) {
        return { content: bet.files[fileName], path };
      }
    }

    return { content: '# File not found\n\nThis file does not exist in the demo.', path };
  }

  async saveFile(path, content) {
    this.logCall('POST', '/api/file', { path, contentLength: content.length });
    await this.delay();
    return { success: true };
  }

  // Bets endpoints
  async getBets() {
    this.logCall('GET', '/api/bets');
    await this.delay();
    return this.data.bets.map(b => ({
      name: b.name,
      slug: b.slug,
      domain: b.domain,
      path: b.path,
      priority: b.priority,
      owner: b.owner,
      phase: b.phase,
      goalId: b.goalId,
      goalTitle: b.goalTitle,
      jiraTicket: b.jiraTicket,
      grooveEpic: b.grooveEpic,
      grooveDoD: b.grooveDoD,
      files: b.files
    }));
  }

  async updateBetPriorities(priorities) {
    this.logCall('POST', '/api/bets/priorities', priorities);
    await this.delay();
    // Update local data
    priorities.forEach(({ path, priority }) => {
      const bet = this.data.bets.find(b => b.path === path);
      if (bet) bet.priority = priority;
    });
    return { success: true };
  }

  async updateBetGoal(domain, bet, goalId) {
    this.logCall('POST', '/api/bets/goal', { domain, bet, goalId });
    await this.delay();
    return { success: true };
  }

  // Tasks endpoints
  async getTasks() {
    this.logCall('GET', '/api/tasks');
    await this.delay();
    return this.data.tasks;
  }

  async saveTasks(content) {
    this.logCall('POST', '/api/tasks', { contentLength: content.length });
    await this.delay();
    return { success: true };
  }

  // Goals endpoints
  async getGoals(domain) {
    this.logCall('GET', `/api/domains/${domain}/goals`);
    await this.delay();
    const domainData = this.data.domains.find(d => d.name === domain);
    return { goals: domainData ? domainData.goals : [] };
  }

  async saveGoals(domain, goals) {
    this.logCall('POST', `/api/domains/${domain}/goals`, goals);
    await this.delay();
    return { success: true };
  }

  // Calendar endpoints
  async getCalendarStatus(user) {
    this.logCall('GET', `/api/auth/google/status?user=${user}`);
    await this.delay();
    return this.data.integrations.googleCalendar;
  }

  async getTodayEvents(user) {
    this.logCall('GET', `/api/calendar/today?user=${user}`);
    await this.delay();
    const today = new Date().toISOString().split('T')[0];
    const events = this.data.calendarEvents.filter(e =>
      e.start.startsWith(today) || e.start.startsWith('2026-02-07')
    );
    return { events };
  }

  async getWeekEvents(start, end, user) {
    this.logCall('GET', `/api/calendar/week?start=${start}&end=${end}&user=${user}`);
    await this.delay();
    return { events: this.data.calendarEvents };
  }

  async createEvent(eventData) {
    this.logCall('POST', '/api/calendar/events', eventData);
    await this.delay();
    const newEvent = {
      id: 'e' + Date.now(),
      ...eventData
    };
    this.data.calendarEvents.push(newEvent);
    return { success: true, eventId: newEvent.id };
  }

  async findSlots(duration, attendees, constraints) {
    this.logCall('POST', '/api/calendar/find-slots', { duration, attendees, constraints });
    await this.delay();
    // Return mock available slots
    const slots = [];
    const baseDate = new Date('2026-02-10');
    for (let i = 0; i < 5; i++) {
      const date = new Date(baseDate);
      date.setDate(date.getDate() + i);
      slots.push({
        start: date.toISOString().replace('T00:', 'T10:'),
        end: date.toISOString().replace('T00:', `T${10 + duration/60}:`),
        attendeeAvailability: attendees.map(a => ({ email: a, available: Math.random() > 0.3 }))
      });
    }
    return { slots };
  }

  // Slack endpoints
  async getSlackStatus(user) {
    this.logCall('GET', `/api/auth/slack/status?user=${user}`);
    await this.delay();
    return this.data.integrations.slack;
  }

  async getSlackInbox(user) {
    this.logCall('GET', `/api/slack/inbox?user=${user}`);
    await this.delay();
    return {
      messages: this.data.slackMessages,
      userId: 'U999'
    };
  }

  async getSlackChannels(user) {
    this.logCall('GET', `/api/slack/channels?user=${user}`);
    await this.delay();
    return { channels: this.data.slackChannels };
  }

  async getUnreadCount(user) {
    this.logCall('GET', `/api/slack/unread?user=${user}`);
    await this.delay();
    const unread = this.data.slackMessages.filter(m => m.unread);
    return { unreadCount: unread.length, messages: unread };
  }

  async sendSlackMessage(channel, text, blocks) {
    this.logCall('POST', '/api/slack/send', { channel, text: text.substring(0, 50) + '...' });
    await this.delay();
    return { success: true, ts: Date.now().toString() };
  }

  async suggestReply(messageText, replyType) {
    this.logCall('POST', '/api/slack/suggest-reply', { replyType });
    await this.delay();
    const replies = {
      acknowledge: "Thanks for the update! I'll take a look shortly.",
      question: "Thanks for sharing. A few follow-up questions:\n1. What's the priority level for this?\n2. Is there a deadline I should be aware of?",
      schedule: "Thanks! Let me find some time on my calendar. I'll send an invite shortly.",
      decline: "Thanks for thinking of me, but I don't have bandwidth for this right now. Happy to revisit next sprint."
    };
    return { reply: replies[replyType] || replies.acknowledge };
  }

  async replyToMessage(channelId, threadTs, text) {
    this.logCall('POST', '/api/slack/reply', { channelId, threadTs });
    await this.delay();
    return { success: true, ts: Date.now().toString() };
  }

  async markSlackSeen(user) {
    this.logCall('POST', `/api/slack/mark-seen?user=${user}`);
    await this.delay();
    this.data.slackMessages.forEach(m => m.unread = false);
    return { success: true };
  }

  async getBetsForReporting(user) {
    this.logCall('GET', `/api/slack/bets?user=${user}`);
    await this.delay();
    return this.data.bets.map(b => ({
      id: b.slug,
      bet: b.name,
      domain: b.domain,
      jiraTicket: b.jiraTicket || null,
      grooveEpic: b.grooveEpic || null,
      grooveDoD: b.grooveDoD || null,
      statusPath: `${b.path}/status.md`
    }));
  }

  async generateDraft(bets) {
    this.logCall('POST', '/api/slack/draft', { bets: bets.length });
    await this.delay();
    return {
      drafts: bets.map(b => ({
        bet: b,
        draft: `## ${b.name}\n\n**Status:** On track\n\n**This Week:**\n- Completed key milestone\n- Addressed blocker\n\n**Next Week:**\n- Continue implementation\n- Stakeholder review`
      }))
    };
  }

  async refineUpdate(text, instruction) {
    this.logCall('POST', '/api/slack/refine-update', { instruction });
    await this.delay();
    return { refined: text + '\n\n_(Refined based on: ' + instruction + ')_' };
  }

  // Jira endpoints
  async getJiraStatus(user) {
    this.logCall('GET', `/api/jira/status?user=${user}`);
    await this.delay();
    return this.data.integrations.jira;
  }

  async saveJiraToken(email, token) {
    this.logCall('POST', '/api/jira/token', { email });
    await this.delay();
    return { success: true };
  }

  async getReportPreview(betPaths) {
    this.logCall('GET', `/api/report/preview?bets=${betPaths.join(',')}`);
    await this.delay();

    const reports = betPaths.map(path => {
      const bet = this.data.bets.find(b => b.path === path);
      if (!bet) return null;

      return {
        bet: bet.name,
        domain: bet.domain,
        jiraTicket: bet.jiraTicket,
        grooveEpic: bet.grooveEpic,
        updateText: `## Status Update: ${bet.name}

**Phase:** ${bet.phase}
**Owner:** ${bet.owner}

### Progress This Week
- Completed user research and analysis
- Drafted initial design specifications
- Identified key technical constraints

### Planned Next Week
- Finalize UI mockups
- Begin technical implementation planning
- Schedule stakeholder review

### Risks & Blockers
- Awaiting API credentials from IT (medium risk)

### Key Metrics
- User interviews completed: 8/8
- Design iterations: 3
- Estimated completion: Q1 2026`
      };
    }).filter(Boolean);

    return { reports };
  }

  async sendReport(bets, channel, preview) {
    this.logCall('POST', '/api/report/send', { bets: bets.length, channel });
    await this.delay();
    return {
      success: true,
      results: bets.map(b => ({
        bet: b.name,
        slackSent: true,
        jiraUpdated: !!b.jiraTicket
      }))
    };
  }

  async updateJiraDescription(issueKey, description) {
    this.logCall('POST', '/api/jira/update-description', { issueKey });
    await this.delay();
    return { success: true };
  }

  // Groove endpoints
  async getGrooveDetails(id) {
    this.logCall('GET', `/api/groove/details?id=${id}`);
    await this.delay();
    return {
      id,
      title: 'Mock Groove Item',
      status: 'IN_PROGRESS',
      owner: 'jamals@spotify.com'
    };
  }

  async searchGroove(query, type) {
    this.logCall('GET', `/api/groove/search?q=${query}&type=${type}`);
    await this.delay();
    return {
      results: [
        { id: 'EPIC-2847', title: 'Self-Serve Cost Allocation', type: 'epic' },
        { id: 'DOD-891', title: 'Enable finance self-serve', type: 'dod' }
      ]
    };
  }

  // Metrics endpoints
  async getMetricsCatalog(refresh = false) {
    this.logCall('GET', `/api/metrics/dbt/catalog?refresh=${refresh}`);
    await this.delay();
    return {
      metrics: this.data.metrics,
      semanticModels: [...new Set(this.data.metrics.map(m => m.semanticModelName))],
      cachedAt: new Date().toISOString(),
      source: 'mock'
    };
  }

  async queryMetric(metricName, dimensions, timeGrain, dateRange) {
    this.logCall('POST', '/api/metrics/dbt/query', { metricName, dimensions, timeGrain });
    await this.delay();
    return {
      sql: `SELECT ${dimensions.join(', ')}, ${metricName} FROM ${metricName}_table WHERE date BETWEEN '${dateRange.start}' AND '${dateRange.end}'`,
      metric: metricName,
      dimensions
    };
  }

  async executeMetricQuery(metricName, dimensions, timeGrain, dateRange) {
    this.logCall('POST', '/api/metrics/dbt/execute', { metricName });
    await this.delay();

    const metric = this.data.metrics.find(m => m.name === metricName);
    if (metric && metric.sampleData) {
      return {
        data: metric.sampleData,
        sql: `SELECT * FROM ${metricName}_table`,
        columns: ['month', 'value']
      };
    }

    return { data: [], sql: '', columns: [] };
  }

  async runBigQuery(sql) {
    this.logCall('POST', '/api/metrics/bigquery', { sql: sql.substring(0, 50) + '...' });
    await this.delay();
    return {
      data: [
        { column1: 'value1', column2: 123 },
        { column1: 'value2', column2: 456 }
      ],
      columns: ['column1', 'column2']
    };
  }

  // Excalidraw endpoints
  async listDiagrams() {
    this.logCall('GET', '/api/excalidraw/list');
    await this.delay();
    return {
      diagrams: [
        { name: 'System Architecture', path: '/diagrams/architecture.excalidraw' },
        { name: 'Data Flow', path: '/diagrams/data-flow.excalidraw' }
      ]
    };
  }

  async loadDiagram(path) {
    this.logCall('GET', `/api/excalidraw/load?path=${path}`);
    await this.delay();
    return { elements: [], appState: {} };
  }

  async saveDiagram(path, elements, appState) {
    this.logCall('POST', '/api/excalidraw/save', { path });
    await this.delay();
    return { success: true };
  }

  // Analytics endpoints
  async trackEvent(event) {
    this.logCall('POST', '/api/analytics/event', event);
    // No delay for analytics
    return { success: true };
  }

  async trackEvents(events) {
    this.logCall('POST', '/api/analytics/events', { count: events.length });
    return { success: true };
  }

  // Health endpoints
  async getHealth() {
    this.logCall('GET', '/api/health');
    await this.delay();
    return { ok: true };
  }

  async getIntegrationsHealth(user) {
    this.logCall('GET', `/api/health/integrations?user=${user}`);
    await this.delay();
    return {
      integrations: {
        googleCalendar: { ...this.data.integrations.googleCalendar, healthy: true },
        slack: { ...this.data.integrations.slack, healthy: true },
        jira: { ...this.data.integrations.jira, healthy: true }
      }
    };
  }

  async checkVersion() {
    this.logCall('GET', '/api/version-check');
    await this.delay();
    return {
      currentVersion: '1.1.1',
      latestVersion: '1.1.1',
      updateAvailable: false
    };
  }

  // Git operations (mock)
  async gitPull() {
    this.logCall('POST', '/api/git/pull');
    await this.delay();
    return { success: true, output: 'Already up to date.' };
  }

  async gitStatus() {
    this.logCall('GET', '/api/git/status');
    await this.delay();
    return { branch: 'main', status: 'clean' };
  }
}

// Create global API instance
const api = new MockAPI(MOCK_DATA);
