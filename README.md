<p align="center">
  <img src="public/logo.svg" alt="PM OS" width="120" height="120" />
</p>

<h1 align="center">PM OS</h1>

<p align="center">
  <strong>The AI-native operating system for product managers.</strong>
</p>

<p align="center">
  Product management, reimagined for AI.
</p>

---

## The Problem

You're a PM trying to use AI. But your workflow looks like this:

1. Copy context from Jira into ChatGPT
2. Get AI to help you think
3. Copy the output back into Jira
4. Repeat 47 times per day

Your tools are fighting you. Jira wasn't built for AI. Neither was Confluence, Notion, or whatever else you're duct-taping together.

## The Solution

PM OS is a **markdown-first, AI-native product management system** designed to work seamlessly with AI coding assistants like Claude Code.

```
You: "Generate a status update for all my active bets and post to Jira"
AI:  Done. Posted updates to FTI-522, FTI-523, FTI-531.
```

```
You: "Create a new bet for revenue reconciliation with Groove tracking"
AI:  Created Initiative, DoD, and Epic. Synced to Jira as FTI-547.
```

```
You: "What's the status of the subledger migration?"
AI:  *reads your markdown files, queries BigQuery, synthesizes across docs*
```

---

## How It Works

### Markdown-first artifacts

Every bet, decision, and update lives in structured markdown that AI can read and write:

```
domains/
├── payments/
│   └── 01_active_bets/
│       └── revenue-reconciliation/
│           ├── hypothesis.md
│           ├── status.md
│           ├── evidence.md
│           └── decision_log.md
```

### AI-native skills

Built-in commands that let AI do real PM work:

| Command | What it does |
|---------|--------------|
| `/report` | Generate status updates and post to Jira |
| `/link-groove` | Create Initiative → DoD → Epic in Groove (syncs to Jira) |
| `/ralph-wiggum` | Stress-test your docs for contradictions |

### Deep integrations

- **Jira** — Read tickets, post comments, sync status
- **Groove** — Create and manage work items in Spotify's Work Graph
- **BigQuery** — Query data directly from your AI conversation
- **Slack** — Send updates to channels
- **Google Calendar** — See your schedule alongside your work

### Meeting prep on autopilot

AI reads your calendar, pulls context from your bets, and prepares you for every meeting:

```
You: "What do I need to know for my 2pm with Finance?"
AI:  Here's the context:
     - They'll likely ask about the subledger migration (you're blocked on schema approval)
     - Last meeting you committed to a timeline — you're 3 days behind
     - Open question: cost allocation for Q3 still unresolved
     Here's a suggested agenda...
```

### Your tasks, managed by AI

No more stale task lists. AI tracks your commitments across meetings, docs, and Slack — and keeps you honest:

```
You: "What should I focus on today?"
AI:  Based on your calendar and open commitments:
     1. Respond to Maria's design feedback (promised yesterday)
     2. Update hypothesis.md before 3pm strategy review
     3. You said you'd share the BigQuery results with Accounting — still pending
```

### The methodology

PM OS encodes a complete PM operating system:

- **Bets over backlogs** — Every initiative is a testable hypothesis with kill signals
- **Learning velocity over polish** — Ship understanding, not just features
- **Explicit tradeoffs** — Make capacity decisions visible
- **Narrative coherence** — AI detects contradictions across your docs

---

## Demo

<!--
<p align="center">
  <img src="docs/screenshots/dashboard.png" alt="Dashboard" width="800" />
</p>

<p align="center">
  <em>Your bets, tasks, and calendar in one view</em>
</p>

<p align="center">
  <img src="docs/screenshots/reports.png" alt="Jira Reports" width="800" />
</p>

<p align="center">
  <em>Generate and send status updates to Jira with one click</em>
</p>

<p align="center">
  <img src="docs/screenshots/terminal.png" alt="AI Terminal" width="800" />
</p>

<p align="center">
  <em>Claude Code running inside PM OS — query data, update docs, manage bets</em>
</p>
-->

```bash
# AI reads all your active bets
> What's the status of my bets?

# AI generates and posts Jira updates
> /report

# AI creates linked work items across Groove and Jira
> /link-groove --new "Saved Searches Platform"

# AI queries your data warehouse
> How many adjustments did we process last month?
```

---

## Get Started

### Install (1 minute)

**You'll need:** A Mac and [Claude Code](https://claude.ai/code) installed.

Open Terminal (press `Cmd + Space`, type "Terminal") and paste:

```bash
curl -fsSL https://raw.githubusercontent.com/jamals/pm-os/master/install.sh | bash
```

That's it. The app installs to your Applications folder and opens automatically.

**Or download directly:** [PM OS for Mac →](http://pm-os.spotify.net/downloads/PM%20OS-1.0.0-arm64.dmg)

### First run

1. **Connect your tools** — The setup wizard walks you through Jira, Calendar, and Slack
2. **Open the Terminal tab** — This is where you talk to AI
3. **Start with:** *"What can you help me with?"*

---

### For developers

<details>
<summary>For developers who want full control</summary>

```bash
git clone https://github.com/jamals/pm-os.git
cd pm-os
npm install
npm run dev
```

Open http://localhost:5847

**Configure integrations** in `.env.local`:

```bash
# Jira
JIRA_EMAIL=you@company.com
JIRA_API_TOKEN=your_token  # Get at https://id.atlassian.com/manage-profile/security/api-tokens

# Google Calendar OAuth
GOOGLE_CLIENT_ID=your_client_id
GOOGLE_CLIENT_SECRET=your_client_secret
```

</details>

---

### Customize your AI copilot

The magic is in `CLAUDE.md` — a prompt file that teaches AI how *you* think about product management.

Edit it to include:
- Your company's terminology
- Your team's methodology
- Your planning rhythms
- What "done" looks like for you

The more context you give, the better AI can help.

---

## Why Markdown?

| Traditional Tools | PM OS |
|-------------------|-------|
| Data locked in proprietary formats | Plain text AI can read/write |
| Context requires API calls | Just read the file |
| Version history in their cloud | Git history you control |
| AI integration = copy/paste | AI integration = native |

---

## Built for Claude Code

PM OS is designed to work with [Claude Code](https://claude.ai/code), Anthropic's AI coding assistant. But the architecture works with any AI that can read files and run commands.

The key insight: **AI assistants are better when they can read your actual artifacts**, not summarized context you paste into a chat window.

---

## Who's This For?

- PMs who already use AI and want a better workflow
- Teams adopting AI-first practices
- Anyone tired of context-switching between tools
- Orgs using Jira/Groove who want seamless AI integration

---

## Status

PM OS is in active development. It's being used in production at Spotify for managing product bets in Financial Engineering.

**What's working:**
- Bet management with structured markdown
- Jira integration (read/write)
- Groove integration (create Initiatives, DoDs, Epics)
- BigQuery queries from AI conversation
- Status reporting to Jira
- Slack and Calendar integrations

**What's coming:**
- Easier self-hosting without Spotify-specific deps
- More AI skills
- Team collaboration features

---

## License

MIT

---

<p align="center">
  <b>Stop copy-pasting. Start collaborating with AI.</b>
</p>
