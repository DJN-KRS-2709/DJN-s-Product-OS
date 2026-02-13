# Changelog

## v1.2.0 (2026-02-13)

### ✨ Features

- **okrs:** add OKRs tab with key results, proxy metrics, and bet linking (1e4b781)
- **excalidraw:** integrate native Excalidraw component with tabs, text-to-diagram, and sharing (985baa6, f3e59c8)
- **excalidraw:** add wireframe-to-code toolbar with streaming results and library persistence (29f4aa6, 289c25a)
- **metrics:** enhance metrics page with favorites, filter toggle, and additional features (3ac11e7, 2e1554c)
- **metrics:** add bet metrics progress visualization (2bd8941)
- **settings:** add settings page with configuration options (d87f845)
- **analytics:** migrate endpoints to query BigQuery with fallback to local JSON (5142535)
- **report:** add skeleton loading animations for Jira page (b33da3f)
- **dbt:** implement non-blocking startup for metrics sync (f2afead)
- **ui:** terminal focus mode, Jira updates fixes, and UX improvements (4eeff60)
- **undo:** add undo functionality for AI text refinements (6c56f96)

### 🐛 Bug Fixes

- **security:** bind server to localhost instead of all interfaces (e7ae525)
- **folder-browser:** handle 404 responses gracefully and improve error handling (65a7d59)
- **jira:** add timeout to Secret Manager call for Jira token loading (ac2c009)
- **terminal:** improve terminal component handling (b481782)
- **ui:** terminal panel layout and add landing link to demo banner (b13c62e)
- **slack:** add error handling to auth status endpoint (7728af7)
- **icons:** restore Sparkles icon import in CalendarPage and SlackPage (94e98f2)
- pre-launch security hardening and demo data cleanup (0cb373f)

### ⚡ Performance

- **calendar:** add response caching and timeout to calendar/today endpoint (e4d05c5)

### ♻️ Refactoring

- **nav:** replace Goals with OKRs tab and restructure sidebar (330ba05)
- **diagrams:** simplify text-to-diagram prompts for cleaner results (96faf74)
- **server:** create refactoring foundation for server.js modularization (4b53158)

### 📚 Documentation

- add Developing PM OS section to README (76e3ebb)
- scope README to internal Spotify context (84f3976)
- streamline dev setup to use setup.sh (f060501, 3d51f38)

### ✅ Tests

- skip flaky terminal interaction tests (ba7e5a4)
- update test suite with global setup/teardown and modernized specs (105e4b4)

## v1.1.1 (2026-02-06)

### 🐛 Bug Fixes

- **server:** properly kill server process on app quit
- **server:** kill any existing server on port before starting
- **server:** change port to 31415 to avoid conflicts

## v1.1.0 (2026-02-06)

### ✨ Features

- **settings:** add unified Settings page with Integrations, Preferences, and Analytics tabs
- **settings:** move Settings to sidebar footer, separate from core navigation
- **settings:** Slack OAuth-only connection with pending approval notice
- **settings:** Jira API key input form with validation
- **analytics:** add usage analytics dashboard with page views, API performance, and feature tracking

### 🐛 Bug Fixes

- fix layout shift when switching between Settings tabs
- add disabled button styling for pending Slack approval

## v1.0.0 (2026-02-03)

Initial release.
