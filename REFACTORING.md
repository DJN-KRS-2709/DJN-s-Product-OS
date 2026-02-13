# Server.js Refactoring Plan

## Current Status
- ✅ **COMPLETE** — `server.js` reduced from 7,530 lines to ~380 lines
- All 105+ API endpoints extracted into 8 route modules
- Shared utilities and secrets extracted into `lib/` modules

## Architecture

```
pm-os/
├── server.js                    (entry point, middleware, SSE, startup — ~380 lines)
├── lib/
│   ├── shared.js               (configuration, path helpers, file utilities)
│   └── secrets.js              (Secret Manager, OAuth tokens, Jira/Slack/Google credentials)
└── routes/
    ├── core.js                 (health, config, structure, files, tasks, bets, git)
    ├── auth.js                 (Google/Slack/Jira OAuth flows, calendar API)
    ├── metrics.js              (dbt queries, BigQuery, bet metrics, Netsuite)
    ├── analytics.js            (event tracking, sessions, performance)
    ├── integrations.js         (Slack messaging, Groove, Jira reports, users, messages)
    ├── excalidraw.js           (diagram generation and storage)
    ├── okrs.js                 (OKR CRUD, bet config, bet metrics)
    └── terminal.js             (WebSocket PTY terminal)
```

## What Lives Where

### server.js (orchestrator)
- Express app creation, CORS, JSON middleware
- Analytics middleware (API response time tracking)
- SSE broadcast mechanism (`/api/events`)
- Workspace repo sync on startup
- `getServerState()` — assembles state from lib/secrets + routes/metrics + routes/integrations
- File watcher (chokidar) for live updates
- HTTP server creation + static file serving
- Startup sequence (secrets, dbt sync)

### lib/shared.js
- All configuration constants (PORT, URLs, paths)
- Config schema and `getConfig()` / `saveConfigFile()`
- File helpers (`safePath`, `getFileContent`, `listDirectory`)
- Token path helpers
- Workspace commit/push scheduling
- Sent messages tracking
- Analytics exclusion logic

### lib/secrets.js
- Secret Manager client with cooldown/retry logic
- Google OAuth client secret loading
- Google token management (load/save/clear/refresh)
- Slack secrets loading (token, client ID, client secret)
- Slack token management
- OpenAI API key loading
- Jira token management (Secret Manager + local fallback)

### Route Module Patterns

| Module | Export Pattern | Params |
|--------|--------------|--------|
| core.js | `function(app, {broadcast, getServerState})` → `{invalidateStructureCache}` | app + deps |
| auth.js | `function(app)` | app only |
| metrics.js | `{registerRoutes, syncDbtRepo, getMetricsState}` | app only |
| analytics.js | `{registerRoutes, bufferAnalyticsEvent}` | app only |
| integrations.js | `{registerRoutes, queryGroove, getGrooveClient, resetGrooveClient}` | app only |
| excalidraw.js | `function(app)` | app only |
| okrs.js | `function(app)` | app only |
| terminal.js | `function(server)` | HTTP server |

## Completed Phases

### Phase 1: Foundation ✅
- Extracted shared utilities to `lib/shared.js`
- Extracted secret loading to `lib/secrets.js`

### Phase 2: Core Routes ✅
- Created `routes/core.js` — health, config, bets, tasks, structure, git sync
- Created `routes/metrics.js` — dbt, BigQuery, bet metrics

### Phase 3: Auth Routes ✅
- Created `routes/auth.js` — Google OAuth, Calendar API, Slack OAuth, Jira auth

### Phase 4: Feature Routes ✅
- Created `routes/analytics.js` — event tracking, sessions, BigQuery streaming
- Created `routes/integrations.js` — Slack messaging, Groove API, Jira reports, user search
- Created `routes/excalidraw.js` — diagrams, text-to-diagram, wireframe-to-code
- Created `routes/okrs.js` — OKR CRUD, bet config

### Phase 5: Final ✅
- Created `routes/terminal.js` — WebSocket PTY terminal
- Rewrote `server.js` as slim orchestrator (~380 lines)
- Verified all endpoints working
