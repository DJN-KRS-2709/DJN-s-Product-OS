# Changelog

## v1.1.2 (2026-02-09)

### ✨ Features

- **undo:** add undo functionality for AI text refinements (6c56f96)
- **diagrams:** embed Backstage Excalidraw instead of excalidraw.com (3e19c68)

### 🐛 Bug Fixes

- **ui:** terminal panel layout and add landing site link to update banner (87318c9)
- **slack:** add error handling to auth status endpoint (7728af7)

### 🔨 Chores

- bump version to 1.1.2 (18ae6ba)

## v1.1.2 (2026-02-09)

### ✨ Features

- **undo:** add undo functionality for AI text refinements (6c56f96)
- **diagrams:** embed Backstage Excalidraw instead of excalidraw.com (3e19c68)

### 🐛 Bug Fixes

- **slack:** add error handling to auth status endpoint (7728af7)

### 🔨 Chores

- bump version to 1.1.2 (18ae6ba)

## v1.1.0 (2026-02-05)

### ✨ Features

- **settings:** Add unified Settings page with Integrations, Preferences, and Analytics tabs
- **settings:** Move Settings to sidebar footer, separate from core navigation
- **settings:** Slack OAuth-only connection with pending approval notice
- **settings:** Jira API key input form with validation
- **analytics:** Add usage analytics dashboard with page views, API performance, and feature tracking

### 🐛 Bug Fixes

- Fix layout shift when switching between Settings tabs
- Add disabled button styling for pending Slack approval

## v1.0.2 (2026-02-05)

### ✨ Features

- **updates:** combine Slack and Reports into unified Updates page (037c9d5)
- **metrics:** Add sparklines, trends, search, export, and derived metrics (00ad9cc)
- **diagrams:** Add "Animate" label to sidebar toggle button (82919f9)
- **diagrams:** Add "Animate" label to sidebar toggle button (9430403)
- **metrics:** Integrate dbt semantic layer for metrics (25b4334)
- **diagrams:** integrate animator sidebar with export options (52764ad)
- **tasks:** add task creation modal with improved toolbar UI (ef2ae88)
- Add meeting-booker Claude skill with calendar APIs (ed7556a)
- default to "My Items" view for tasks and bets (7a98d79)

### 🐛 Bug Fixes

- Only initialize terminal when visible (d8492fb)
- Retry loading Slack secrets if ANY are missing, not just all (ab8172e)
- Improve Slack secret loading reliability (6f3ac7d)
- Improve Google OAuth secret loading reliability (58e36be)
- Add better error handling and messaging around common integration issues (def49f2)
- Speed up prompt pasting in terminal (ca0f226)
- Add spawn-helper permission fix to postinstall script (ae59c20)
- **landing:** use snow landing page URL in install script (1241eb0)
- **install:** clean up DMG from Downloads after install (2fc4084)
- **install:** ad-hoc sign app to fix Gatekeeper errors (69bb89d)
- **server:** add cooldown retry for Secret Manager failures (e0c0037)

### ♻️ Refactoring

- **install:** use versionless DMG filenames (30b2e64)

### 📚 Documentation

- changelog for v1.0.2 (9a1256f)

### 🔨 Chores

- Update metrics products config and ignore dbt project data (16da8d0)
- Add .google-oauth-secret to gitignore (1c80420)

## v1.0.2 (2026-02-04)

### ✨ Features

- **report:** add Jira epic description sync from bet docs (34592e4)

### 🐛 Bug Fixes

- **release:** improve release process with retry and verification (cb6e1e8)
- use consistent token storage path for dev and Electron (4626c6c)

### ♻️ Refactoring

- **landing:** update download page with curl install command (42a95e7)
- use version-less DMG filenames for stable download URLs (c56e4a8)

### 📚 Documentation

- changelog for v1.0.1 (54f7469)

### 🔨 Chores

- bump to v1.0.2 (457a7eb)

## v1.0.2 (2026-02-03)

### 🐛 Bug Fixes

- use consistent token storage path for dev and Electron (4626c6c)

### ♻️ Refactoring

- use version-less DMG filenames for stable download URLs (c56e4a8)

### 📚 Documentation

- changelog for v1.0.1 (54f7469)

## v1.0.1 (2026-02-03)

### 🐛 Bug Fixes

- use consistent token storage path for dev and Electron (4626c6c)

## v1.0.0 (2026-02-03)

Initial release.
