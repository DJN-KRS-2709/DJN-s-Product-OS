# Server.js Refactoring Plan

## Current Status
- `server.js` is 7,507 lines with 105+ API endpoints
- Code is functionally organized but hard to navigate
- Large blocks of similar logic (auth, integrations, etc.)

## Target Architecture

```
pm-os/
├── server.js                    (main entry point, middleware, startup)
├── lib/
│   ├── shared.js               (configuration, path helpers, file utilities)
│   ├── secrets.js              (secret loading, token management)
│   └── ...
└── routes/
    ├── core.js                 (health, config, structure, files, tasks, bets)
    ├── auth.js                 (Google, Slack, Jira OAuth flows)
    ├── metrics.js              (dbt queries, bet metrics)
    ├── goals.js                (domain goals management)
    ├── analytics.js            (event tracking, sessions, performance)
    ├── integrations.js         (Slack, Groove, Jira API calls)
    ├── excalidraw.js           (diagram generation and storage)
    ├── okrs.js                 (OKR CRUD operations)
    ├── report.js               (status updates, Jira posting)
    └── terminal.js             (WebSocket PTY terminal)
```

## Refactoring Phases

### Phase 1: Foundation (CURRENT)
- ✅ Extract shared utilities to `lib/shared.js`
- [ ] Extract secret loading to `lib/secrets.js`
- [ ] Document endpoint locations in server.js with comments

### Phase 2: Core Routes
- [ ] Create `routes/core.js` - health, config, bets, tasks
- [ ] Create `routes/metrics.js` - dbt and bet metrics
- [ ] Update server.js to require() these modules

### Phase 3: Auth Routes
- [ ] Create `routes/auth.js` - Google, Slack, Jira OAuth
- [ ] Move shared auth helpers to lib/auth.js if needed

### Phase 4: Feature Routes
- [ ] Create `routes/analytics.js`
- [ ] Create `routes/integrations.js`
- [ ] Create `routes/excalidraw.js`
- [ ] Create `routes/okrs.js`
- [ ] Create `routes/report.js`

### Phase 5: Final
- [ ] Create `routes/terminal.js`
- [ ] Verify all endpoints working
- [ ] Update documentation

## Migration Strategy

Each route file will:
1. Export a function that takes `app` as parameter
2. Keep all require() statements at the top
3. Access shared config from `lib/shared.js`
4. Follow the same patterns as the original code

Example structure:
```javascript
// routes/core.js
const { WORKSPACE_ROOT } = require('../lib/shared');
const { getConfig } = require('../lib/config');

module.exports = function setupCoreRoutes(app) {
  app.get('/api/health', (req, res) => {
    // endpoint implementation
  });
};
```

Then in server.js:
```javascript
const setupCoreRoutes = require('./routes/core');
const setupMetricsRoutes = require('./routes/metrics');

// ... after app initialization ...

setupCoreRoutes(app);
setupMetricsRoutes(app);
```

## Current Endpoint Locations

### Health & Status (line 803-1145)
- `/api/health`
- `/api/health/integrations`
- `/api/health/dbt-sync`
- `/api/integrations/status`

### Git & Config (line 768-1094)
- `/api/git/pull`
- `/api/git/status`
- `/api/refresh`
- `/api/config` (GET/POST)
- `/api/version-check`

### Structure & Files (line 1305-1371)
- `/api/structure`
- `/api/file` (GET/POST)
- `/api/folder`
- `/api/domains/:domain/goals` (GET/POST)

### Tasks & Bets (line 1349-1686)
- `/api/tasks` (GET/POST)
- `/api/bets` (GET)
- `/api/bets/priorities` (POST)
- `/api/bets/goal` (POST)
- `/api/recent-wins` (GET)
- `/api/contradictions` (GET)
- `/api/bet-metrics` (GET)

### Authentication (line 3173-5050)
- `/api/auth/google` (GET)
- `/api/auth/google/callback` (GET)
- `/api/auth/google/status` (GET)
- `/api/auth/google/logout` (POST)
- `/api/auth/slack` (GET)
- `/api/auth/slack/callback` (GET)
- `/api/auth/slack/status` (GET)
- `/api/auth/slack/mode` (POST)
- `/api/auth/slack/logout` (POST)
- `/api/auth/jira/...` (various)

### Metrics & dBT (line 2020-7100+)
- `/api/metrics/products` (GET/POST)
- `/api/metrics/dbt/catalog` (GET)
- `/api/metrics/dbt/query` (POST)
- `/api/metrics/dbt/execute` (POST)
- `/api/metrics/dbt/latest` (GET)
- `/api/metrics/netsuite-exports` (GET)
- `/api/bet-metrics` (GET)

### Analytics (line 2047-2490)
- `/api/analytics/event` (POST)
- `/api/analytics/events` (POST)
- `/api/analytics/session` (POST)
- `/api/analytics/summary` (GET)
- `/api/analytics/pageviews` (GET)
- `/api/analytics/api-performance` (GET)
- `/api/analytics/features` (GET)

### Excalidraw (line 2490-2850+)
- `/api/excalidraw/library` (GET/POST)
- `/api/excalidraw/list` (GET)
- `/api/excalidraw/load` (GET)
- `/api/excalidraw/save` (POST)
- `/api/excalidraw/delete` (DELETE)
- `/api/excalidraw/text-to-diagram` (POST)

### Slack Integration (line 2850-4892)
- `/api/slack/bets` (GET)
- `/api/slack/threads` (POST)
- `/api/slack/message` (POST)
- `/api/slack/mentions` (GET)

### Jira Integration (line 4230-4892)
- `/api/report/preview` (GET)
- `/api/report/send` (POST)
- `/api/report/refine` (POST)
- `/api/jira/...` (various)

### OKRs (line 5100+)
- `/api/okrs` (GET/POST)
- `/api/okrs/:id` (GET/POST/DELETE)
- `/api/okrs/:id/progress` (POST)
- `/api/okrs/:id/status` (PATCH)

### Terminal (WebSocket)
- `/terminal` (WebSocket)

## Notes
- State management (clients Set, structureCache) will need to be carefully handled
- Secret Manager and token handling should be extracted to lib/secrets.js
- Middleware (CORS, analytics) stays in server.js
- Event broadcasting (SSE) should probably stay in server.js or go in lib/events.js
