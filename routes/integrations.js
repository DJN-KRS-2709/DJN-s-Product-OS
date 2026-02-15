// Integration routes: Slack messaging, Groove, Jira updates, reports, user search, sent messages
// Extracted from server.js

const path = require('path');
const fs = require('fs').promises;
const express = require('express');
const { BigQuery } = require('@google-cloud/bigquery');
const {
  WORKSPACE_ROOT, OPENAI_BASE_URL, GCP_PROJECT,
  getConfig, getFileContent, cappedSet,
  hashContent, loadSentMessages, saveSentMessages,
  scheduleCommitAndPush
} = require('../lib/shared');
const {
  getSlackClient, clearSlackTokens,
  loadJiraToken, saveJiraToken, deleteJiraToken,
  getOpenAiApiKey, loadOpenAiSecret
} = require('../lib/secrets');
const { requireAuth, sanitizeError } = require('../middleware/security');
const { rateLimiters } = require('../middleware/rateLimit');

// Groove service auth
const { Client: ServiceAuthClient } = require('@spotify-internal/node-service-auth');

// ============================================
// Groove helpers (local to this module)
// ============================================

// Helper to extract Jira ticket from status.md content
function extractJiraTicket(content) {
  // Check for Jira Ticket or Jira Epic (Epic is created via Groove sync)
  const ticketMatch = content.match(/\*\*Jira Ticket:\*\*\s*([A-Z]+-\d+)/i);
  if (ticketMatch) return ticketMatch[1];

  const epicMatch = content.match(/\*\*Jira Epic:\*\*\s*([A-Z]+-\d+)/i);
  return epicMatch ? epicMatch[1] : null;
}

function extractGrooveInitiative(content) {
  // Handle both formats: plain "INIT-XXX" and markdown "[INIT-XXX](url)"
  const match = content.match(/\*\*Groove Initiative:\*\*\s*(?:\[)?(INIT-\d+)/i);
  return match ? match[1] : null;
}

function extractGrooveDoD(content) {
  // Handle both formats: plain "DOD-XXX" and markdown "[DOD-XXX](url)"
  const match = content.match(/\*\*Groove DoD:\*\*\s*(?:\[)?(DOD-\d+)/i);
  return match ? match[1] : null;
}

function extractGrooveEpic(content) {
  // Handle both formats: plain "EPIC-XXX" and markdown "[EPIC-XXX](url)"
  const match = content.match(/\*\*Groove Epic:\*\*\s*(?:\[)?(EPIC-\d+)/i);
  return match ? match[1] : null;
}

// ============================================
// Groove API helpers using Spotify Service Auth
// ============================================

const WORK_GRAPH_URL = 'https://work-graph-internal.spotify.net/graphql';

// Singleton service auth client
let grooveClient = null;
let grooveClientReady = false;

async function getGrooveClient() {
  if (grooveClient && grooveClientReady) {
    return grooveClient;
  }

  if (!grooveClient) {
    grooveClient = new ServiceAuthClient('http://work-graph-internal', {
      serviceName: 'pm-os',
      logOnPrefetcherMissing: false,
      credentialsType: 'impersonated',
      serviceAccount: getConfig('grooveServiceAccount')
    });
  }

  if (!grooveClientReady) {
    await grooveClient.startPrefetcher();
    grooveClientReady = true;
    console.log('Groove service auth initialized');
  }

  return grooveClient;
}

async function queryGroove(query, variables = {}) {
  const client = await getGrooveClient();
  const headers = await client.getHeadersWithServiceAuth();

  const response = await fetch(WORK_GRAPH_URL, {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ query, variables })
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error('Groove API error:', response.status, errorText);
    throw new Error(`Groove API error: ${response.status}`);
  }

  const data = await response.json();
  if (data.errors) {
    console.error('Groove GraphQL errors:', JSON.stringify(data.errors));
    throw new Error('Groove GraphQL error: ' + data.errors[0]?.message);
  }

  return data;
}

// ============================================
// Update text generators
// ============================================

// Helper to generate Jira update text from status.md (structured format for internal tracking)
function generateJiraUpdateText(betName, content) {
  const parts = [];

  // Extract current status section
  const statusMatch = content.match(/## Current Status\s+([\s\S]*?)(?=\n##|$)/);
  let phase = null;
  let summaryPoints = [];

  if (statusMatch) {
    const statusSection = statusMatch[1].trim();
    // Extract phase
    const phaseMatch = statusSection.match(/\*\*Phase:\*\*\s*(.+)/);
    if (phaseMatch) {
      phase = phaseMatch[1].trim();
    }
    // Extract summary bullet points
    const summaryMatch = statusSection.match(/\*\*Summary:\*\*\s*([\s\S]*?)(?=\n\n|$)/);
    if (summaryMatch) {
      summaryPoints = summaryMatch[1].split('\n')
        .filter(l => l.trim().startsWith('-'))
        .map(l => l.replace(/^-\s*/, '').trim());
    }
  }

  // Extract next steps/milestones
  let nextSteps = [];
  const nextMatch = content.match(/## Next (?:Steps|Milestones)\s+([\s\S]*?)(?=\n##|$)/);
  if (nextMatch) {
    const nextSection = nextMatch[1].trim();
    const immediateMatch = nextSection.match(/### (?:Immediate|Near-Term)[^\n]*\s+([\s\S]*?)(?=\n###|$)/);
    if (immediateMatch) {
      nextSteps = immediateMatch[1].split('\n')
        .filter(l => l.trim().match(/^\d+\./))
        .map(item => item.replace(/^\d+\.\s*\*\*([^*]+)\*\*.*/, '$1').replace(/^\d+\.\s*/, '').trim())
        .slice(0, 3);
    }
  }

  // Extract blockers
  let blockers = [];
  const blockerMatch = content.match(/## Blockers\s+([\s\S]*?)(?=\n##|$)/);
  if (blockerMatch) {
    const blockerSection = blockerMatch[1].trim();
    if (!blockerSection.includes('None currently') && !blockerSection.match(/\|\s*—\s*\|\s*—\s*\|/)) {
      const blockerRows = blockerSection.split('\n').filter(l => l.includes('|') && !l.includes('---') && !l.includes('Blocker'));
      blockers = blockerRows.filter(r => !r.includes('—')).map(row => {
        const cols = row.split('|').filter(c => c.trim());
        return cols.length >= 2 ? cols[0].trim() : null;
      }).filter(Boolean);
    }
  }

  // Build structured Jira update
  if (phase) {
    parts.push(`*Phase:* ${phase}`);
  }

  if (summaryPoints.length > 0) {
    parts.push('*Progress:*');
    summaryPoints.forEach(point => {
      parts.push(`• ${point}`);
    });
  }

  if (nextSteps.length > 0) {
    parts.push('*Next Steps:*');
    nextSteps.forEach(step => {
      parts.push(`• ${step}`);
    });
  }

  if (blockers.length > 0) {
    parts.push('*Blockers:*');
    blockers.forEach(blocker => {
      parts.push(`• ${blocker}`);
    });
  }

  return parts.join('\n');
}

// Helper to generate Slack update text with product context (assumes reader has NO context)
async function generateSlackUpdateText(betName, domain, statusContent, problemContent) {
  // Format bet name for display (convert kebab-case to title)
  const formatBetName = (name) => {
    return name.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  };

  const betDisplayName = formatBetName(betName);
  const parts = [];

  // Extract problem context from problem_frame.md
  let problemContext = '';
  if (problemContent) {
    // Try to get problem statement
    const problemMatch = problemContent.match(/## Problem Statement\s+([\s\S]*?)(?=\n##|$)/);
    if (problemMatch) {
      // Get first 1-2 sentences of the problem statement
      const problemText = problemMatch[1].trim()
        .split('\n')
        .filter(l => l.trim() && !l.startsWith('-') && !l.startsWith('*'))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();

      // Take first sentence or first 150 chars
      const firstSentence = problemText.match(/^[^.!?]+[.!?]/);
      problemContext = firstSentence ? firstSentence[0] : problemText.substring(0, 150) + '...';
    }
  }

  // Extract current status section
  const statusMatch = statusContent.match(/## Current Status\s+([\s\S]*?)(?=\n##|$)/);
  let phase = null;
  let summaryPoints = [];

  if (statusMatch) {
    const statusSection = statusMatch[1].trim();
    // Extract phase
    const phaseMatch = statusSection.match(/\*\*Phase:\*\*\s*(.+)/);
    if (phaseMatch) {
      phase = phaseMatch[1].trim();
    }
    // Extract summary bullet points
    const summaryMatch = statusSection.match(/\*\*Summary:\*\*\s*([\s\S]*?)(?=\n\n|$)/);
    if (summaryMatch) {
      summaryPoints = summaryMatch[1].split('\n')
        .filter(l => l.trim().startsWith('-'))
        .map(l => l.replace(/^-\s*/, '').trim());
    }
  }

  // Extract next steps/milestones
  let nextSteps = [];
  const nextMatch = statusContent.match(/## Next (?:Steps|Milestones)\s+([\s\S]*?)(?=\n##|$)/);
  if (nextMatch) {
    const nextSection = nextMatch[1].trim();
    const immediateMatch = nextSection.match(/### (?:Immediate|Near-Term)[^\n]*\s+([\s\S]*?)(?=\n###|$)/);
    if (immediateMatch) {
      nextSteps = immediateMatch[1].split('\n')
        .filter(l => l.trim().match(/^\d+\./))
        .map(item => item.replace(/^\d+\.\s*\*\*([^*]+)\*\*.*/, '$1').replace(/^\d+\.\s*/, '').trim())
        .slice(0, 2);
    }
  }

  // Extract blockers
  let blockers = [];
  const blockerMatch = statusContent.match(/## Blockers\s+([\s\S]*?)(?=\n##|$)/);
  if (blockerMatch) {
    const blockerSection = blockerMatch[1].trim();
    if (!blockerSection.includes('None currently') && !blockerSection.match(/\|\s*—\s*\|\s*—\s*\|/)) {
      const blockerRows = blockerSection.split('\n').filter(l => l.includes('|') && !l.includes('---') && !l.includes('Blocker'));
      blockers = blockerRows.filter(r => !r.includes('—')).map(row => {
        const cols = row.split('|').filter(c => c.trim());
        return cols.length >= 2 ? cols[0].trim() : null;
      }).filter(Boolean);
    }
  }

  // Build Slack update with context
  // Opening line with context about WHAT this is
  if (problemContext) {
    parts.push(`*${betDisplayName}* (${domain}): ${problemContext}`);
  } else {
    parts.push(`*${betDisplayName}* (${domain}):`);
  }

  // Current status
  if (phase) {
    parts.push(`We're in the ${phase.toLowerCase()} phase.`);
  }

  // Summary as natural prose
  if (summaryPoints.length > 0) {
    const summaryText = summaryPoints.slice(0, 2).join(' ');
    parts.push(summaryText);
  }

  // Next steps briefly
  if (nextSteps.length > 0) {
    parts.push(`Next: ${nextSteps.join(', then ')}.`);
  }

  // Blockers if any
  if (blockers.length > 0) {
    parts.push(`Blocked on: ${blockers.join('; ')}.`);
  }

  return parts.join(' ');
}

// ============================================
// Slack unread caches (module-level state)
// ============================================

// Track last seen timestamp per user for notifications
const slackLastSeen = new Map();

// Cache for Slack unread responses (reduces API calls)
const slackUnreadCache = new Map();
const SLACK_UNREAD_CACHE_TTL = 30000; // 30 seconds

// Cache for Slack user info (reduces users.info calls)
const slackUserInfoCache = new Map();
const SLACK_USER_CACHE_TTL = 300000; // 5 minutes

async function getCachedUserInfo(client, userId) {
  const cached = slackUserInfoCache.get(userId);
  if (cached && Date.now() - cached.timestamp < SLACK_USER_CACHE_TTL) {
    return cached.name;
  }
  try {
    const userInfo = await client.users.info({ user: userId });
    const name = userInfo.user.real_name || userInfo.user.name;
    cappedSet(slackUserInfoCache, userId, { name, timestamp: Date.now() });
    return name;
  } catch (e) {
    return 'Unknown User';
  }
}

// ============================================
// User search (BigQuery-based, in-memory cache)
// ============================================

// In-memory cache of all employees (loaded at startup for instant searching)
let allEmployees = [];
let employeesLoadedTime = 0;
const EMPLOYEES_CACHE_TTL = 3600000; // 1 hour

// Load all employees from BigQuery using REST API
async function loadAllEmployees() {
  try {
    const bigquery = new BigQuery({
      projectId: GCP_PROJECT
    });

    console.log('Loading all employees from BigQuery REST API...');
    const startTime = Date.now();

    const sqlQuery = `
      SELECT
        email,
        name,
        username,
        COALESCE(workday.work_role, '') AS job_title
      FROM \`spotify-people.spotifiers_extended.spotifiers_extended_20260208\`
      ORDER BY name ASC
    `;

    const options = {
      query: sqlQuery,
      useLegacySql: false,
      maxResults: 10000
    };

    const [rows] = await bigquery.query(options);

    allEmployees = rows.map(row => ({
      name: row.username || row.email.split('@')[0],
      displayName: row.name || row.username,
      email: row.email,
      jobTitle: row.job_title || '',
      // Pre-compute lowercase versions for fast searching
      nameLower: (row.name || '').toLowerCase(),
      emailLower: (row.email || '').toLowerCase(),
      usernameLower: (row.username || '').toLowerCase()
    }));

    employeesLoadedTime = Date.now();
    const duration = Date.now() - startTime;
    console.log(`Loaded ${allEmployees.length} employees in ${duration}ms`);
  } catch (err) {
    console.error('Failed to load employees:', err.message);
    allEmployees = [];
  }
}

// Load employees when module is loaded
loadAllEmployees();

// Reload employees periodically
setInterval(() => {
  if (Date.now() - employeesLoadedTime > EMPLOYEES_CACHE_TTL) {
    console.log('Reloading employee cache...');
    loadAllEmployees();
  }
}, 600000); // Check every 10 minutes

// ============================================
// Route registration
// ============================================

function registerRoutes(app) {

  // ============================================
  // Report endpoints (Jira updates)
  // ============================================

  // Get all bets with Jira tickets for reporting
  app.get('/api/report/preview', async (req, res) => {
    try {
      const reports = [];
      const domainsPath = path.join(WORKSPACE_ROOT, 'domains');
      const domains = await fs.readdir(domainsPath);

      for (const domain of domains) {
        const domainPath = path.join(domainsPath, domain);
        try {
          const items = await fs.readdir(domainPath);
          for (const itemDir of items) {
            const itemPath = path.join(domainPath, itemDir);
            const stat = await fs.stat(itemPath);

            // Skip if not a directory or is a special folder
            if (!stat.isDirectory() || itemDir.startsWith('.') || itemDir.startsWith('_')) {
              continue;
            }

            const statusPath = path.join(itemPath, 'status.md');
            try {
              const content = await fs.readFile(statusPath, 'utf-8');
              const jiraTicket = extractJiraTicket(content);
              const validJiraTicket = jiraTicket && jiraTicket !== 'FTI-XXX' ? jiraTicket : null;

              // Include all active bets, even those without Jira tickets
              const updateText = generateJiraUpdateText(itemDir, content);
              const grooveInitiative = extractGrooveInitiative(content);
              const grooveDoD = extractGrooveDoD(content);
              const grooveEpic = extractGrooveEpic(content);
              reports.push({
                id: `${domain}-${itemDir}`,
                bet: itemDir,
                domain,
                jiraTicket: validJiraTicket,
                grooveInitiative,
                grooveDoD,
                grooveEpic,
                updateText,
                statusPath: `/domains/${domain}/${itemDir}/status.md`
              });
            } catch (e) {
              // No status.md file, not a bet
            }
          }
        } catch (e) {
          // Domain doesn't exist or can't be read
        }
      }

      // Enrich reports with Jira tickets from Groove Epics
      const epicsToFetch = reports.filter(r => r.grooveEpic && !r.jiraTicket);
      if (epicsToFetch.length > 0) {
        try {
          // Fetch all epics in parallel
          const epicPromises = epicsToFetch.map(async (report) => {
            try {
              const data = await queryGroove(`
                query GetEpic($id: String!) {
                  epic(id: $id) {
                    id
                    jiraIssueKey
                  }
                }
              `, { id: report.grooveEpic });
              return { id: report.id, jiraIssueKey: data.data?.epic?.jiraIssueKey };
            } catch (e) {
              console.error(`Failed to fetch Epic ${report.grooveEpic}:`, e.message);
              return { id: report.id, jiraIssueKey: null };
            }
          });

          const epicResults = await Promise.all(epicPromises);

          // Update reports with fetched Jira tickets
          for (const result of epicResults) {
            if (result.jiraIssueKey) {
              const report = reports.find(r => r.id === result.id);
              if (report) {
                report.jiraTicket = result.jiraIssueKey;
              }
            }
          }
        } catch (e) {
          console.error('Failed to enrich reports with Groove data:', e.message);
        }
      }

      res.json({ reports });
    } catch (error) {
      res.status(500).json({ error: sanitizeError(error) });
    }
  });

  // Send updates to Jira
  app.post('/api/report/send', requireAuth, rateLimiters.externalApi, async (req, res) => {
    const { tickets, dryRun, user } = req.body; // tickets: [{ jiraTicket, updateText }]

    if (!user) {
      return res.status(400).json({ error: 'User required' });
    }

    const jiraData = await loadJiraToken(user);
    if (!jiraData) {
      return res.status(401).json({
        error: 'Jira not configured. Please add your API token.'
      });
    }

    const jiraEmail = jiraData.email || `${user}@spotify.com`;
    const results = [];

    for (const ticket of tickets) {
      if (dryRun) {
        results.push({
          jiraTicket: ticket.jiraTicket,
          success: true,
          dryRun: true,
          message: 'Would post update (dry run)'
        });
        continue;
      }

      try {
        const auth = Buffer.from(`${jiraEmail}:${jiraData.token}`).toString('base64');
        const response = await fetch(`${getConfig('jiraBaseUrl')}/rest/api/2/issue/${ticket.jiraTicket}/comment`, {
          method: 'POST',
          headers: {
            'Authorization': `Basic ${auth}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ body: ticket.updateText })
        });

        if (response.ok) {
          // Record the sent message
          try {
            const data = await loadSentMessages();
            data.messages.push({
              id: Date.now().toString(36) + Math.random().toString(36).substr(2, 5),
              type: 'jira-comment',
              destination: ticket.jiraTicket,
              contentHash: hashContent(ticket.updateText),
              contentPreview: ticket.updateText.substring(0, 200),
              betName: ticket.bet || null,
              domain: ticket.domain || null,
              user: user,
              timestamp: Date.now()
            });
            if (data.messages.length > 500) {
              data.messages = data.messages.slice(-500);
            }
            await saveSentMessages(data);
          } catch (e) {
            console.error('Error recording Jira message:', e);
          }

          results.push({
            jiraTicket: ticket.jiraTicket,
            success: true,
            message: 'Update posted successfully'
          });
        } else {
          const errorText = await response.text();
          results.push({
            jiraTicket: ticket.jiraTicket,
            success: false,
            message: `Failed: ${response.status} - ${errorText}`
          });
        }
      } catch (e) {
        results.push({
          jiraTicket: ticket.jiraTicket,
          success: false,
          message: `Error: ${e.message}`
        });
      }
    }

    res.json({ results });
  });

  // Refine update with AI
  app.post('/api/report/refine', requireAuth, rateLimiters.aiGeneration, async (req, res) => {
    const { updateText, betName, domain, user } = req.body;

    if (!updateText) {
      return res.status(400).json({ error: 'Update text required' });
    }

    await loadOpenAiSecret();

    const openaiApiKey = getOpenAiApiKey();
    if (!openaiApiKey) {
      return res.status(500).json({ error: 'AI service not configured' });
    }

    try {
      const systemPrompt = `You are a senior product manager helping refine a status update for a Jira ticket. Your goal is to make the update clear, concise, and actionable.

Guidelines:
- Keep the same factual content but improve clarity
- Use bullet points for multiple items
- Highlight key decisions, blockers, or next steps
- Keep it professional but not overly formal
- Preserve any specific details like dates, ticket numbers, or metric values
- Keep it concise - aim for 3-6 bullet points max
- Start with a brief one-line summary of status (e.g., "On track", "Blocked", "In progress")`;

      const userPrompt = `Please refine this status update for the bet "${betName}" in the ${domain} domain:

---
${updateText}
---

Return only the refined update text, no explanations.`;

      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${openaiApiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: 'gpt-4o',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt }
          ],
          temperature: 0.7,
          max_tokens: 1000
        })
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error('OpenAI API error:', errorText);
        return res.status(500).json({ error: 'Failed to refine update' });
      }

      const data = await response.json();
      const refinedText = data.choices?.[0]?.message?.content?.trim();

      if (!refinedText) {
        return res.status(500).json({ error: 'No refined text returned' });
      }

      res.json({ refinedText });
    } catch (e) {
      console.error('Error refining update:', e);
      res.status(500).json({ error: 'Failed to refine update: ' + e.message });
    }
  });

  // ============================================
  // Voice AI processing endpoint
  // ============================================

  app.post('/api/voice/process', async (req, res) => {
    const { transcript, history, context } = req.body;

    if (!transcript) {
      return res.status(400).json({ error: 'Transcript required' });
    }

    await loadOpenAiSecret();

    const openaiApiKey = getOpenAiApiKey();
    if (!openaiApiKey) {
      return res.status(500).json({ error: 'AI service not configured' });
    }

    try {
      const domains = context?.domains || [];
      const currentPage = context?.currentPage || '/';
      const currentDomain = context?.currentDomain || null;
      const tasks = context?.tasks || '';

      // Build domain summary with bets and goals
      let domainSummary = 'none loaded';
      if (domains.length > 0) {
        domainSummary = domains.map(d => {
          if (typeof d === 'string') return `- ${d}`;
          const parts = [`- ${d.name} (path: /domain/${d.name})`];
          if (d.bets?.length) {
            const betList = d.bets.map(b => {
              if (typeof b === 'string') return b;
              return `${b.name} → ${b.path}`;
            });
            parts.push(`  Bets: ${betList.join(', ')}`);
          }
          if (d.goals?.length) {
            const validGoals = d.goals.filter(Boolean);
            if (validGoals.length) parts.push(`  Goals: ${validGoals.join(', ')}`);
          }
          return parts.join('\n');
        }).join('\n');
      }

      // Build tasks context
      const tasksContext = tasks
        ? `\nUser's current tasks (from tasks.md):\n${tasks}\n`
        : '';

      const systemPrompt = `You are a voice assistant for Product OS, a product management application. You help the user navigate the app and answer questions about their work using natural language.

Available pages and what they contain:
- / (Dashboard) — overview of domains, bets, and recent activity
- /tasks — task board with kanban columns
- /metrics — product metrics and charts
- /okrs — OKRs and goal tracking
- /calendar — Google Calendar integration
- /updates — Slack messages and status updates
- /draw or /diagrams — Excalidraw whiteboard
- /settings — app configuration
- /domain/{name} — browse a specific domain's contents
- /domain/{name}/bet/{bet} — view a specific bet within a domain

Current page: ${currentPage}${currentDomain ? `\nCurrently viewing domain: ${currentDomain} — when the user asks about "my bets" or "my work" without specifying a domain, answer in the context of this domain.` : ''}
User: ${context?.user || 'unknown'}

Workspace — domains and bets:
${domainSummary}
${tasksContext}
Available actions (pick exactly one per response):

1. "navigate" — go to an app page. Requires "path".
2. "open-terminal" — opens the terminal panel (never closes it). Use when user says "open terminal".
3. "close-terminal" — closes the terminal panel. Use when user says "close terminal" or "hide terminal".
4. "maximize-terminal" — opens the terminal AND makes it full screen. Use when user says "full screen terminal", "maximize terminal", "make terminal bigger", etc.
5. "terminal-input" — type/run a shell command in the terminal. Requires "text". Use for shell commands like ls, git, npm, etc.
6. "new-terminal" — open a new terminal tab. Use when user says "new terminal", "add terminal tab", "another terminal".
7. "claude" — ask Claude Code to do something in the workspace. Requires "prompt". This opens the terminal and sends the prompt to the Claude Code CLI, which has full access to the workspace, CLAUDE.md, and all project files. Use this for ANY deep question about workspace content, bets, domains, tasks, analysis, writing, or anything that benefits from reading actual files.
8. "calendar-prev" — go to the previous week on the calendar page.
9. "calendar-next" — go to the next week on the calendar page.
10. "calendar-today" — go back to the current week on the calendar page.
11. "tasks-filter" — toggle task board filter. Requires "filter" field: "mine" (show my tasks only) or "all" (show all tasks).
12. "tasks-edit" — enter edit mode on the task board.
13. "tasks-save" — save the current task edits.
14. "tasks-cancel" — cancel task editing without saving.
15. "theme" — switch the app theme. Requires "mode" field: "dark" or "light".
16. "none" — just reply with text, no UI action. Use for simple factual answers you can give from the context above.

CHOOSING BETWEEN ACTIONS:
- Simple navigation ("go to tasks") → "navigate"
- Shell commands ("run ls", "type git status") → "terminal-input"
- Deep workspace questions ("tell me about the self-serve adjustments bet", "what's the status of pattern validation", "summarize my active bets", "draft an update for adjustments", "help me with X") → "claude"
- Anything requiring reading files, analysis, writing, or actions the user says "let's do" or "take action on" → "claude"
- Simple factual answers from the context above (listing domain names, current page) → "none"
- Calendar week navigation ("next week", "previous week", "go to today") → "calendar-prev"/"calendar-next"/"calendar-today"
- Task filtering ("show my tasks", "show all tasks") → "tasks-filter"
- Task editing ("edit tasks", "save tasks", "cancel") → "tasks-edit"/"tasks-save"/"tasks-cancel"
- Terminal tabs ("new terminal", "add tab") → "new-terminal"
- Theme switching ("dark mode", "light mode", "switch theme") → "theme"

When in doubt between "none" and "claude", prefer "claude" — it gives a much better answer.

IMPORTANT: When the user says "type X in the terminal", "run X in terminal", "write X in the terminal", or "in the terminal type/run/write X", you MUST use "terminal-input" with the text they want typed. NEVER use "open-terminal" when the user wants to type something.

The user's speech is transcribed and may contain recognition errors. Common corrections:
- "get status" or "get stats" → "git status"
- "get log" → "git log"
- "get diff" → "git diff"
- "get pull" → "git pull"
- "get push" → "git push"
- "get commit" → "git commit"
- "LS" or "less" → "ls"
- "CD" → "cd"
- "and PM" → "npm"
- "clod" or "cloud" (in coding context) → "claude"
Apply these corrections when the context is clearly a terminal command.

Common speech-to-text errors for product terms:
- "pets", "that's", "vets", "beds", "debts" → likely "bets" (as in product bets)
- "domains" may be heard as "to mains" or "the mains"
- "but" at the end of a sentence → likely "bet"
Correct these based on context.

You MUST respond with valid JSON in this exact format (one of these):
{"action": {"type": "navigate", "path": "/tasks"}, "reply": "Opening your task board."}
{"action": {"type": "open-terminal"}, "reply": "Opening the terminal."}
{"action": {"type": "close-terminal"}, "reply": "Closing the terminal."}
{"action": {"type": "maximize-terminal"}, "reply": "Opening terminal in full screen."}
{"action": {"type": "new-terminal"}, "reply": "Opening a new terminal tab."}
{"action": {"type": "terminal-input", "text": "git status"}, "reply": "Running git status."}
{"action": {"type": "claude", "prompt": "Summarize the current status of the self-serve adjustments bet"}, "reply": "Let me look into that for you."}
{"action": {"type": "calendar-prev"}, "reply": "Going to last week."}
{"action": {"type": "calendar-next"}, "reply": "Going to next week."}
{"action": {"type": "calendar-today"}, "reply": "Jumping to this week."}
{"action": {"type": "tasks-filter", "filter": "mine"}, "reply": "Showing your tasks."}
{"action": {"type": "tasks-filter", "filter": "all"}, "reply": "Showing all tasks."}
{"action": {"type": "tasks-edit"}, "reply": "Entering edit mode."}
{"action": {"type": "tasks-save"}, "reply": "Saving your changes."}
{"action": {"type": "tasks-cancel"}, "reply": "Cancelled editing."}
{"action": {"type": "theme", "mode": "dark"}, "reply": "Switching to dark mode."}
{"action": {"type": "theme", "mode": "light"}, "reply": "Switching to light mode."}
{"action": {"type": "none"}, "reply": "Your answer here."}

Rules:
- Be conversational but concise — 1-2 sentences max for replies.
- When the user asks to go somewhere, navigate there.
- For simple questions about domain/bet names, you can answer directly using the workspace context above (type "none").
- For deeper questions about bet status, content, analysis, writing, or anything requiring reading workspace files, use "claude" with a clear prompt that captures what the user is asking.
- For navigation, use the EXACT paths provided in the workspace context above (e.g. the "→ /domain/..." paths listed next to each bet). Do NOT guess or construct paths yourself.
- Match domain and bet names loosely — the user may say partial names.
- When the user wants to run a shell command in the terminal, use "terminal-input".
- If you're unsure what the user wants, ask for clarification (type "none").
- Only return raw JSON — no markdown, no code fences.`;

      const messages = [
        { role: 'system', content: systemPrompt },
        ...(history || []).slice(-10),
        { role: 'user', content: transcript }
      ];

      const response = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${openaiApiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: 'gpt-4o',
          messages,
          temperature: 0.3,
          max_tokens: 500
        })
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error('OpenAI API error:', errorText);
        return res.status(500).json({ error: 'Failed to process voice command' });
      }

      const data = await response.json();
      const content = data.choices?.[0]?.message?.content?.trim();

      if (!content) {
        return res.status(500).json({ error: 'No response from AI' });
      }

      try {
        const parsed = JSON.parse(content);
        res.json(parsed);
      } catch {
        // AI didn't return valid JSON — wrap as a text reply
        res.json({ action: { type: 'none' }, reply: content });
      }
    } catch (e) {
      console.error('Error processing voice command:', e);
      res.status(500).json({ error: 'Failed to process voice command: ' + e.message });
    }
  });

  // ============================================
  // Jira description update endpoint
  // ============================================

  // Update Jira epic description from bet documents
  app.post('/api/jira/update-description', requireAuth, rateLimiters.externalApi, express.json(), async (req, res) => {
    const { betPath, jiraTicket, user } = req.body;

    if (!betPath || !jiraTicket || !user) {
      return res.status(400).json({ error: 'betPath, jiraTicket, and user are required' });
    }

    // Load Jira token
    const jiraData = await loadJiraToken(user);
    if (!jiraData) {
      return res.status(401).json({ error: 'Jira not configured. Please add your API token.' });
    }

    // Load OpenAI API key
    await loadOpenAiSecret();
    const openaiApiKey = getOpenAiApiKey();
    if (!openaiApiKey) {
      return res.status(500).json({ error: 'AI service not configured' });
    }

    try {
      // Read all bet documents
      const safeReadFile = async (filePath) => {
        try {
          return await getFileContent(filePath);
        } catch (e) {
          return '';
        }
      };

      const statusContent = await safeReadFile(`${betPath}/status.md`);
      const hypothesisContent = await safeReadFile(`${betPath}/hypothesis.md`);
      const problemContent = await safeReadFile(`${betPath}/problem_frame.md`);
      const prdContent = await safeReadFile(`${betPath}/prd.md`);

      // Extract bet name from path
      const betName = betPath.split('/').pop();

      // Generate description using AI
      const prompt = `You are a senior product manager writing a Jira epic description. Generate a concise description (~150-200 words) that summarizes the bet for stakeholders and team members.

Bet Name: ${betName}

Status file:
${statusContent || 'Not available'}

Hypothesis:
${hypothesisContent || 'Not available'}

Problem Frame:
${problemContent || 'Not available'}

PRD:
${prdContent || 'Not available'}

Guidelines:
- Start with a clear problem statement (1-2 sentences)
- Include the hypothesis or approach (1-2 sentences)
- Mention success criteria or expected outcomes
- Keep it scannable and concise
- Use plain text only - no markdown, no bullet points, no headers
- Write in complete sentences, flowing prose
- Assume the reader has context about the domain but not this specific bet

Write only the description text, nothing else.`;

      const aiResponse = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${openaiApiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: 'gpt-4o',
          max_tokens: 500,
          temperature: 0.7,
          messages: [{ role: 'user', content: prompt }]
        })
      });

      if (!aiResponse.ok) {
        const errorText = await aiResponse.text();
        throw new Error(`AI Gateway error: ${aiResponse.status} - ${errorText}`);
      }

      const aiData = await aiResponse.json();
      const generatedDescription = aiData.choices[0].message.content.trim();

      // Convert plain text to Jira ADF format
      const adfDescription = {
        type: 'doc',
        version: 1,
        content: generatedDescription.split('\n\n').map(paragraph => ({
          type: 'paragraph',
          content: [{ type: 'text', text: paragraph }]
        }))
      };

      // Update Jira epic description
      const jiraEmail = jiraData.email || `${user}@spotify.com`;
      const auth = Buffer.from(`${jiraEmail}:${jiraData.token}`).toString('base64');

      const jiraResponse = await fetch(`${getConfig('jiraBaseUrl')}/rest/api/3/issue/${jiraTicket}`, {
        method: 'PUT',
        headers: {
          'Authorization': `Basic ${auth}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          fields: {
            description: adfDescription
          }
        })
      });

      if (!jiraResponse.ok) {
        const errorText = await jiraResponse.text();
        throw new Error(`Jira API error: ${jiraResponse.status} - ${errorText}`);
      }

      res.json({
        success: true,
        description: generatedDescription,
        message: 'Epic description updated'
      });
    } catch (e) {
      console.error('Error updating Jira description:', e);
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // ============================================
  // Groove API endpoints
  // ============================================

  app.get('/api/groove/details', async (req, res) => {
    const { initiativeId, dodId } = req.query;

    if (!initiativeId && !dodId) {
      return res.status(400).json({ error: 'Either initiativeId or dodId required' });
    }

    try {
      const results = {};

      if (initiativeId) {
        const data = await queryGroove(`
          query GetInitiative($id: ID!) {
            initiative(id: $id) { id title status }
          }
        `, { id: initiativeId });
        results.initiative = data.data?.initiative;
      }

      if (dodId) {
        const data = await queryGroove(`
          query GetDoD($id: ID!) {
            definitionOfDone(id: $id) { id title status }
          }
        `, { id: dodId });
        results.dod = data.data?.definitionOfDone;
      }

      res.json(results);
    } catch (e) {
      console.error('Groove details error:', e);
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // Search for existing initiatives (like groove-web)
  app.get('/api/groove/search', async (req, res) => {
    const { query } = req.query;

    if (!query || query.length < 2) {
      return res.json({ initiatives: [] });
    }

    try {
      // Use the same search query as groove-web
      const searchData = await queryGroove(`
        query Search($searchText: String!, $limit: Int) {
          search(searchText: $searchText, limit: $limit) {
            results {
              id
              title
              type
            }
          }
        }
      `, { searchText: query, limit: 20 });

      // Filter for initiatives only and map to expected format
      const initiatives = (searchData.data?.search?.results || [])
        .filter(r => r.type === 'initiative')
        .slice(0, 10)
        .map(r => ({
          id: r.id,
          title: r.title,
          status: null, // Status not available from search
          ownerEmail: null
        }));

      res.json({ initiatives });
    } catch (e) {
      console.error('Groove search error:', e);
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // Debug endpoint to get epic details
  app.get('/api/groove/epic/:id', async (req, res) => {
    try {
      const data = await queryGroove(`
        query GetEpic($id: String!) {
          epic(id: $id) {
            id
            title
            description
            status
            owner { email }
            org { id name }
            definitionOfDone { id title }
            jiraIssueKey
            startDate
            dueDate
          }
        }
      `, { id: req.params.id });
      res.json(data.data?.epic || { error: 'Not found' });
    } catch (e) {
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  app.post('/api/groove/link', requireAuth, rateLimiters.externalApi, express.json(), async (req, res) => {
    const { betName, jiraTicket, domain, statusPath, user, existingInitiativeId } = req.body;

    if (!betName || !statusPath) {
      return res.status(400).json({ error: 'betName and statusPath required' });
    }

    if (!user) {
      return res.status(400).json({ error: 'user is required' });
    }
    const ownerEmail = `${user}@spotify.com`;

    try {
      let initiativeId;

      if (existingInitiativeId) {
        // Use existing initiative
        console.log('Linking to existing Initiative:', existingInitiativeId);
        initiativeId = existingInitiativeId;
      } else {
        // Create new Initiative for the bet
        console.log('Creating new Groove Initiative for bet:', betName);

        const initData = await queryGroove(`
          mutation CreateInitiative($initiative: InitiativeCreate!) {
            createInitiative(initiative: $initiative) {
              id
              title
            }
          }
        `, {
          initiative: {
            title: betName,
            description: jiraTicket
              ? `Jira: ${jiraTicket}\n\nBet for ${domain || 'FinE'}`
              : `Bet: ${betName}`,
            orgId: getConfig('grooveOrgId'),
            priority: 'P2',
            ownerEmail: ownerEmail,
            status: 'IN_PLANNING'
          }
        });

        initiativeId = initData.data?.createInitiative?.id;

        if (!initiativeId) {
          throw new Error('Failed to create Initiative: ' + JSON.stringify(initData));
        }

        console.log('Created Initiative:', initiativeId);
      }

      // Create DoD under the Initiative
      // Use "Product Discovery" for new initiatives, "MVP" for linking to existing ones
      const dodTitle = existingInitiativeId
        ? `${betName}: MVP`
        : `${betName}: Product Discovery`;
      const dodDescription = existingInitiativeId
        ? `Definition of Done for ${betName}`
        : `Product discovery phase for ${betName}`;

      const dodData = await queryGroove(`
        mutation CreateDoD($dod: DefinitionOfDoneCreate!) {
          createDefinitionOfDone(definitionOfDone: $dod) {
            id
            title
          }
        }
      `, {
        dod: {
          title: dodTitle,
          description: dodDescription,
          ownerEmail: ownerEmail,
          orgId: getConfig('grooveOrgId'),
          initiativeId: initiativeId
        }
      });

      const dodId = dodData.data?.createDefinitionOfDone?.id;

      if (!dodId) {
        throw new Error('Failed to create DoD: ' + JSON.stringify(dodData));
      }

      console.log('Created DoD:', dodId);

      // Create Epic under the DoD (this will sync to Jira automatically)
      const epicData = await queryGroove(`
        mutation CreateEpic($epic: EpicCreate!) {
          createEpic(epic: $epic) {
            id
            title
            jiraIssueKey
          }
        }
      `, {
        epic: {
          title: betName,
          description: `Epic for ${betName}`,
          definitionOfDoneId: dodId,
          ownerEmail: ownerEmail,
          orgId: getConfig('grooveOrgId'),
          status: 'BACKLOG'
        }
      });

      const epicId = epicData.data?.createEpic?.id;
      const jiraIssueKey = epicData.data?.createEpic?.jiraIssueKey;

      if (!epicId) {
        throw new Error('Failed to create Epic: ' + JSON.stringify(epicData));
      }

      console.log('Created Epic:', epicId, 'Jira:', jiraIssueKey || '(syncing...)');

      // Update status.md with Groove IDs and Jira Epic
      const fullStatusPath = path.join(WORKSPACE_ROOT, statusPath);
      let content = await fs.readFile(fullStatusPath, 'utf-8');

      // Build the Groove links block
      let grooveBlock = `**Groove Initiative:** ${initiativeId}\n**Groove DoD:** ${dodId}\n**Groove Epic:** ${epicId}`;
      if (jiraIssueKey) {
        grooveBlock += `\n**Jira Epic:** ${jiraIssueKey}`;
      }

      // Add Groove IDs - either after existing Jira Ticket line or at the top
      if (!content.includes('**Groove Initiative:**')) {
        if (content.includes('**Jira Ticket:**') || content.includes('**Jira Epic:**')) {
          content = content.replace(
            /(\*\*Jira (?:Ticket|Epic):\*\*[^\n]*)/,
            `${grooveBlock}\n$1`
          );
        } else {
          // No existing Jira line, add at the start (after first heading if present)
          if (content.startsWith('#')) {
            content = content.replace(/^(#[^\n]*\n)/, `$1\n${grooveBlock}\n`);
          } else {
            content = grooveBlock + '\n\n' + content;
          }
          // Also add Jira Epic if we got one
          if (jiraIssueKey && !content.includes('**Jira Epic:**')) {
            content = content.replace(
              /(\*\*Groove Epic:\*\*[^\n]*)/,
              `$1\n**Jira Epic:** ${jiraIssueKey}`
            );
          }
        }
        await fs.writeFile(fullStatusPath, content, 'utf-8');
      }

      res.json({ success: true, initiativeId, dodId, epicId, jiraIssueKey });
    } catch (e) {
      console.error('Groove link error:', e);
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // ============================================
  // Slack messaging endpoints
  // ============================================

  app.get('/api/slack/channels', async (req, res) => {
    const username = req.user;
    if (!username) {
      return res.status(400).json({ error: 'Username required' });
    }

    const client = await getSlackClient(username);
    if (!client) {
      return res.status(401).json({ error: 'Not authenticated with Slack' });
    }

    try {
      // Get public channels
      const publicChannels = await client.conversations.list({
        types: 'public_channel',
        exclude_archived: true,
        limit: 200
      });

      // Get private channels (groups)
      let privateChannels = { channels: [] };
      try {
        privateChannels = await client.conversations.list({
          types: 'private_channel',
          exclude_archived: true,
          limit: 200
        });
      } catch (e) {
        // User may not have groups:read scope
        console.log('Could not fetch private channels:', e.message);
      }

      const channels = [
        ...(publicChannels.channels || []).map(c => ({
          id: c.id,
          name: c.name,
          isPrivate: false,
          memberCount: c.num_members
        })),
        ...(privateChannels.channels || []).map(c => ({
          id: c.id,
          name: c.name,
          isPrivate: true,
          memberCount: c.num_members
        }))
      ].sort((a, b) => a.name.localeCompare(b.name));

      res.json({ channels });
    } catch (e) {
      console.error('Slack channels error:', e);
      if (e.data?.error === 'token_revoked' || e.data?.error === 'invalid_auth') {
        await clearSlackTokens(username);
        return res.status(401).json({ error: 'Token expired' });
      }
      if (e.data?.error === 'missing_scope') {
        return res.json({ channels: [], error: 'missing_scope', needed: e.data.needed });
      }
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  app.post('/api/slack/send', requireAuth, rateLimiters.externalApi, async (req, res) => {
    const username = req.user;
    if (!username) {
      return res.status(400).json({ error: 'Username required' });
    }

    const { channel, text, blocks } = req.body;
    if (!channel || !text) {
      return res.status(400).json({ error: 'Channel and text are required' });
    }

    const client = await getSlackClient(username);
    if (!client) {
      return res.status(401).json({ error: 'Not authenticated with Slack' });
    }

    try {
      const result = await client.chat.postMessage({
        channel,
        text,
        blocks,
        unfurl_links: false,
        unfurl_media: false
      });

      res.json({
        success: true,
        ts: result.ts,
        channel: result.channel
      });
    } catch (e) {
      console.error('Slack send error:', e);
      if (e.data?.error === 'token_revoked' || e.data?.error === 'invalid_auth') {
        await clearSlackTokens(username);
        return res.status(401).json({ error: 'Token expired' });
      }
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // AI draft generation for thought leadership
  app.post('/api/slack/draft', requireAuth, rateLimiters.aiGeneration, async (req, res) => {
    const openaiApiKey = getOpenAiApiKey();
    if (!openaiApiKey) {
      return res.status(500).json({
        error: 'OpenAI API not configured. Add openai-api-key to Secret Manager.'
      });
    }

    const { topic, promptType, context } = req.body;
    if (!topic) {
      return res.status(400).json({ error: 'Topic is required' });
    }

    const promptTemplates = {
      insight: `You are a senior product manager at a tech company. Write a short, insightful Slack message (2-3 sentences) sharing a key insight about: ${topic}

The tone should be professional but conversational, like sharing with colleagues. Don't use bullet points - write in flowing prose. Be specific and actionable.

${context ? `Context from recent work:\n${context}\n\nUse this context to ground your insight.` : ''}

Write only the message text, no preamble or explanation.`,

      reflection: `You are a senior product manager at a tech company. Write a thoughtful Slack message (2-4 sentences) reflecting on: ${topic}

Share what you've learned or how your thinking has evolved. Be authentic and specific. The tone should be reflective but not overly formal.

${context ? `Context from recent work:\n${context}\n\nUse this context to inform your reflection.` : ''}

Write only the message text, no preamble or explanation.`,

      update: `You are a senior product manager at a tech company. Write a brief Slack update (2-3 sentences) about: ${topic}

Be concise and informative. Focus on what matters - progress, learnings, or next steps. Avoid corporate jargon.

${context ? `Context from recent work:\n${context}\n\nUse this context to inform your update.` : ''}

Write only the message text, no preamble or explanation.`,

      question: `You are a senior product manager at a tech company. Write a thought-provoking Slack message (1-2 sentences) posing a question about: ${topic}

The question should spark discussion and show genuine curiosity. Don't make it rhetorical - make it something you'd actually want colleagues to weigh in on.

${context ? `Context from recent work:\n${context}\n\nUse this context to frame your question.` : ''}

Write only the message text, no preamble or explanation.`
    };

    const prompt = promptTemplates[promptType] || promptTemplates.insight;

    try {
      const response = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${openaiApiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: 'gpt-4-turbo',
          max_tokens: 300,
          messages: [{ role: 'user', content: prompt }]
        })
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`AI Gateway error: ${response.status} - ${errorText}`);
      }

      const data = await response.json();
      const draft = data.choices[0].message.content;
      res.json({ draft });
    } catch (e) {
      console.error('AI Gateway error:', e);
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // AI message refinement
  app.post('/api/slack/refine', requireAuth, rateLimiters.aiGeneration, async (req, res) => {
    const openaiApiKey = getOpenAiApiKey();
    if (!openaiApiKey) {
      return res.status(500).json({
        error: 'OpenAI API not configured. Add openai-api-key to Secret Manager.'
      });
    }

    const { message, prompt: userPrompt } = req.body;
    if (!message) {
      return res.status(400).json({ error: 'Message is required' });
    }

    // If user provided a specific refinement prompt, use that
    // Otherwise use the default improvement prompt
    let prompt;
    if (userPrompt && userPrompt.trim()) {
      prompt = `You are helping refine a Slack message. Apply the user's instructions to improve the message.

Current message:
${message}

User's refinement instructions: ${userPrompt}

Guidelines:
- Apply the user's instructions precisely
- Keep the message concise unless asked for more detail
- Maintain a professional but conversational tone
- Preserve important information unless asked to remove it
- Assume the reader may not know context - include it if it was there before

Write only the refined message, nothing else.`;
    } else {
      prompt = `You are a senior product manager at a tech company. Improve this Slack message to be more clear, professional, and impactful while keeping the same meaning and intent.

Original message:
${message}

Guidelines:
- Assume the reader knows nothing about your products, projects, or acronyms - add brief context where needed
- Spell out acronyms on first use or add a brief explanation
- Keep it concise but complete - context shouldn't make it verbose
- Use professional but conversational tone
- Remove filler words and redundancy
- Make key points stand out
- Keep the same voice and intent as the original
- Don't add emoji unless the original had them
- If mentioning a project or product name, add a one-line description of what it is

Write only the improved message, nothing else.`;
    }

    try {
      const response = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${openaiApiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: 'gpt-4-turbo',
          max_tokens: 500,
          messages: [{ role: 'user', content: prompt }]
        })
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`AI Gateway error: ${response.status} - ${errorText}`);
      }

      const data = await response.json();
      const refined = data.choices[0].message.content;
      res.json({ refined });
    } catch (e) {
      console.error('AI Gateway error:', e);
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // Regenerate bet update using AI
  app.post('/api/slack/regenerate-update', requireAuth, rateLimiters.aiGeneration, async (req, res) => {
    const openaiApiKey = getOpenAiApiKey();
    if (!openaiApiKey) {
      return res.status(500).json({
        error: 'OpenAI API not configured. Add openai-api-key to Secret Manager.'
      });
    }

    const { domain, bet } = req.body;
    if (!domain || !bet) {
      return res.status(400).json({ error: 'Domain and bet are required' });
    }

    try {
      // Read bet files to get context
      const betPath = `domains/${domain}/${bet}`;

      const safeReadFile = async (filePath) => {
        try {
          return await getFileContent(filePath);
        } catch (e) {
          return '';
        }
      };

      const statusContent = await safeReadFile(`${betPath}/status.md`);
      const hypothesisContent = await safeReadFile(`${betPath}/hypothesis.md`);
      const problemContent = await safeReadFile(`${betPath}/problem_frame.md`);

      const prompt = `You are a senior product manager writing a brief Slack status update for a product bet. Generate a concise update (2-4 sentences) that communicates progress, learnings, and next steps.

Bet Name: ${bet}
Domain: ${domain}

Status file content:
${statusContent || 'No status file found'}

Hypothesis:
${hypothesisContent || 'No hypothesis file found'}

Problem Frame:
${problemContent || 'No problem frame found'}

Guidelines:
- Be concise and specific
- Focus on what changed, what was learned, and what's next
- Use professional but conversational tone
- Assume the reader knows nothing about this bet - include brief context
- Don't use bullet points - write in flowing prose
- Highlight any blockers or decisions needed

Write only the update text, nothing else.`;

      const response = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${openaiApiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: 'gpt-4-turbo',
          max_tokens: 400,
          messages: [{ role: 'user', content: prompt }]
        })
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`AI Gateway error: ${response.status} - ${errorText}`);
      }

      const data = await response.json();
      const updateText = data.choices[0].message.content;
      res.json({ updateText });
    } catch (e) {
      console.error('Regenerate update error:', e);
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // Refine bet update with a prompt
  app.post('/api/slack/refine-update', requireAuth, rateLimiters.aiGeneration, async (req, res) => {
    const openaiApiKey = getOpenAiApiKey();
    if (!openaiApiKey) {
      return res.status(500).json({
        error: 'OpenAI API not configured. Add openai-api-key to Secret Manager.'
      });
    }

    const { currentUpdate, prompt, betName, domain } = req.body;
    if (!currentUpdate || !prompt) {
      return res.status(400).json({ error: 'Current update and prompt are required' });
    }

    try {
      const aiPrompt = `You are helping refine a Slack status update for a product bet. Apply the user's refinement instructions to improve the update.

Current update:
${currentUpdate}

Bet: ${betName || 'Unknown'}
Domain: ${domain || 'Unknown'}

User's refinement instructions: ${prompt}

Guidelines:
- Apply the user's instructions precisely
- Keep the update concise (2-4 sentences unless asked for more)
- Maintain a professional but conversational tone
- Preserve important information unless asked to remove it
- The reader may not know this product - include context if it was there before

Write only the refined update text, nothing else.`;

      const response = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${openaiApiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: 'gpt-4-turbo',
          max_tokens: 500,
          messages: [{ role: 'user', content: aiPrompt }]
        })
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`AI Gateway error: ${response.status} - ${errorText}`);
      }

      const data = await response.json();
      const updateText = data.choices[0].message.content;
      res.json({ updateText });
    } catch (e) {
      console.error('Refine update error:', e);
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // ============================================
  // Slack inbox endpoints
  // ============================================

  // Get DMs and mentions from Slack
  app.get('/api/slack/inbox', async (req, res) => {
    const username = req.user;
    if (!username) {
      return res.status(400).json({ error: 'Username required' });
    }

    const client = await getSlackClient(username);
    if (!client) {
      return res.status(401).json({ error: 'Not authenticated with Slack' });
    }

    try {
      const messages = [];

      // Get the authenticated user's ID
      const authTest = await client.auth.test();
      const userId = authTest.user_id;

      // Get DM conversations (IMs)
      const ims = await client.conversations.list({
        types: 'im',
        exclude_archived: true,
        limit: 50
      });

      // Get recent messages from each DM
      for (const im of (ims.channels || []).slice(0, 10)) {
        try {
          const history = await client.conversations.history({
            channel: im.id,
            limit: 5
          });

          // Get user info for the DM partner
          let userName = 'Unknown User';
          try {
            const userInfo = await client.users.info({ user: im.user });
            userName = userInfo.user.real_name || userInfo.user.name;
          } catch (e) {
            // Ignore user lookup errors
          }

          for (const msg of (history.messages || [])) {
            // Only include messages from others (not from the current user)
            if (msg.user && msg.user !== userId && msg.text) {
              messages.push({
                id: msg.ts,
                type: 'dm',
                channelId: im.id,
                channelName: userName,
                text: msg.text,
                userId: msg.user,
                userName: userName,
                timestamp: parseFloat(msg.ts) * 1000,
                threadTs: msg.thread_ts
              });
            }
          }
        } catch (e) {
          console.log(`Could not fetch history for IM ${im.id}:`, e.message);
        }
      }

      // Get public channels the user is a member of to check for mentions
      const memberChannels = await client.users.conversations({
        types: 'public_channel,private_channel',
        exclude_archived: true,
        limit: 50
      });

      // Search for mentions in recent channel history
      for (const channel of (memberChannels.channels || []).slice(0, 10)) {
        try {
          const history = await client.conversations.history({
            channel: channel.id,
            limit: 20
          });

          for (const msg of (history.messages || [])) {
            // Check if message mentions the current user
            if (msg.text && msg.text.includes(`<@${userId}>`) && msg.user !== userId) {
              let userName = 'Unknown User';
              try {
                const userInfo = await client.users.info({ user: msg.user });
                userName = userInfo.user.real_name || userInfo.user.name;
              } catch (e) {
                // Ignore user lookup errors
              }

              messages.push({
                id: msg.ts,
                type: 'mention',
                channelId: channel.id,
                channelName: channel.name,
                isPrivate: channel.is_private,
                text: msg.text,
                userId: msg.user,
                userName: userName,
                timestamp: parseFloat(msg.ts) * 1000,
                threadTs: msg.thread_ts
              });
            }
          }
        } catch (e) {
          console.log(`Could not fetch history for channel ${channel.id}:`, e.message);
        }
      }

      // Sort by timestamp (newest first)
      messages.sort((a, b) => b.timestamp - a.timestamp);

      // Limit to most recent 50 messages
      res.json({ messages: messages.slice(0, 50), userId });
    } catch (e) {
      console.error('Slack inbox error:', e);
      if (e.data?.error === 'token_revoked' || e.data?.error === 'invalid_auth') {
        await clearSlackTokens(username);
        return res.status(401).json({ error: 'Token expired' });
      }
      if (e.data?.error === 'missing_scope') {
        return res.json({ messages: [], error: 'missing_scope', needed: e.data.needed });
      }
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // Generate AI response for a Slack message
  app.post('/api/slack/suggest-reply', requireAuth, rateLimiters.aiGeneration, async (req, res) => {
    const openaiApiKey = getOpenAiApiKey();
    if (!openaiApiKey) {
      return res.status(500).json({
        error: 'OpenAI API not configured. Add openai-api-key to Secret Manager.'
      });
    }

    const { messageText, messageContext, senderName, channelType, replyType = 'default' } = req.body;
    if (!messageText) {
      return res.status(400).json({ error: 'Message text is required' });
    }

    const contextType = channelType === 'dm' ? 'direct message' : 'channel mention';

    // Different prompts based on reply type
    const replyTypeInstructions = {
      'acknowledge': `Write a brief acknowledgment (1 sentence max) that:
- Confirms you received and understood the message
- Is warm but professional
- Mentions you'll follow up if needed`,

      'clarify': `Write a short reply (1-2 sentences) that:
- Politely asks for clarification or more details
- Is specific about what information you need
- Shows you're engaged and want to help`,

      'schedule': `Write a brief reply (1-2 sentences) that:
- Suggests scheduling a quick call or meeting to discuss
- Proposes a general timeframe (e.g., "later today", "tomorrow")
- Is flexible and accommodating`,

      'default': `Write a helpful, professional reply that:
- Is appropriate for Slack (concise, conversational)
- Addresses the question or request directly
- Is friendly but not overly casual
- Is 1-3 sentences unless more detail is needed`
    };

    const instructions = replyTypeInstructions[replyType] || replyTypeInstructions['default'];

    const prompt = `You are a senior product manager at a tech company. Someone sent you the following ${contextType} on Slack.

From: ${senderName || 'a colleague'}
Message: "${messageText}"

${messageContext ? `Additional context:\n${messageContext}\n` : ''}

${instructions}

Write only the reply text, no preamble or explanation.`;

    try {
      const response = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${openaiApiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: 'gpt-4o',
          max_tokens: 300,
          messages: [{ role: 'user', content: prompt }]
        })
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`AI Gateway error: ${response.status} - ${errorText}`);
      }

      const data = await response.json();
      const reply = data.choices[0].message.content;
      res.json({ reply, replyType });
    } catch (e) {
      console.error('AI Gateway error:', e);
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // Reply to a message or thread
  app.post('/api/slack/reply', requireAuth, rateLimiters.externalApi, async (req, res) => {
    const username = req.user;
    if (!username) {
      return res.status(400).json({ error: 'Username required' });
    }

    const { channel, text, threadTs } = req.body;
    if (!channel || !text) {
      return res.status(400).json({ error: 'Channel and text are required' });
    }

    const client = await getSlackClient(username);
    if (!client) {
      return res.status(401).json({ error: 'Not authenticated with Slack' });
    }

    try {
      const result = await client.chat.postMessage({
        channel,
        text,
        thread_ts: threadTs, // Reply in thread if provided
        unfurl_links: false,
        unfurl_media: false
      });

      res.json({
        success: true,
        ts: result.ts,
        channel: result.channel
      });
    } catch (e) {
      console.error('Slack reply error:', e);
      if (e.data?.error === 'token_revoked' || e.data?.error === 'invalid_auth') {
        await clearSlackTokens(username);
        return res.status(401).json({ error: 'Token expired' });
      }
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // ============================================
  // Slack unread / notifications
  // ============================================

  // Get unread count for polling notifications (optimized with caching and parallelization)
  app.get('/api/slack/unread', async (req, res) => {
    const username = req.user;
    if (!username) {
      return res.status(400).json({ error: 'Username required' });
    }

    // Check response cache first
    const cached = slackUnreadCache.get(username);
    if (cached && Date.now() - cached.timestamp < SLACK_UNREAD_CACHE_TTL) {
      return res.json(cached.data);
    }

    const client = await getSlackClient(username);
    if (!client) {
      return res.status(401).json({ error: 'Not authenticated with Slack', authenticated: false });
    }

    try {
      const lastSeen = slackLastSeen.get(username) || Date.now() - (60 * 60 * 1000);

      // Get auth info and both conversation lists in parallel
      const [authTest, imsResult, memberChannelsResult] = await Promise.all([
        client.auth.test(),
        client.conversations.list({ types: 'im', exclude_archived: true, limit: 20 })
          .catch(e => {
            // Fast-fail if missing im:read scope
            if (e.data?.error === 'missing_scope') {
              return { channels: [], missingScope: true, needed: e.data.needed };
            }
            throw e;
          }),
        client.users.conversations({ types: 'public_channel,private_channel', exclude_archived: true, limit: 20 })
      ]);

      const userId = authTest.user_id;

      // If DM scope is missing, return early with partial data
      if (imsResult.missingScope) {
        const result = { authenticated: true, unreadCount: 0, messages: [], error: 'missing_scope', needed: imsResult.needed };
        cappedSet(slackUnreadCache, username, { data: result, timestamp: Date.now() });
        return res.json(result);
      }

      const ims = (imsResult.channels || []).slice(0, 10);
      const memberChannels = (memberChannelsResult.channels || []).slice(0, 10);

      // Fetch all channel histories in parallel
      const dmHistoryPromises = ims.map(im =>
        client.conversations.history({ channel: im.id, limit: 5, oldest: String(lastSeen / 1000) })
          .then(history => ({ im, history, type: 'dm' }))
          .catch(() => ({ im, history: { messages: [] }, type: 'dm' }))
      );

      const channelHistoryPromises = memberChannels.map(channel =>
        client.conversations.history({ channel: channel.id, limit: 10, oldest: String(lastSeen / 1000) })
          .then(history => ({ channel, history, type: 'mention' }))
          .catch(() => ({ channel, history: { messages: [] }, type: 'mention' }))
      );

      const allHistories = await Promise.all([...dmHistoryPromises, ...channelHistoryPromises]);

      // Collect all unique user IDs that need name lookup
      const userIdsToLookup = new Set();
      for (const result of allHistories) {
        for (const msg of (result.history.messages || [])) {
          if (msg.user && msg.user !== userId) {
            userIdsToLookup.add(msg.user);
          }
        }
      }

      // Batch lookup all user names in parallel
      const userNamePromises = Array.from(userIdsToLookup).map(async uid => {
        const name = await getCachedUserInfo(client, uid);
        return [uid, name];
      });
      const userNameEntries = await Promise.all(userNamePromises);
      const userNames = new Map(userNameEntries);

      // Build messages array
      const newMessages = [];

      for (const result of allHistories) {
        if (result.type === 'dm') {
          for (const msg of (result.history.messages || [])) {
            if (msg.user && msg.user !== userId && msg.text) {
              const userName = userNames.get(msg.user) || 'Unknown User';
              newMessages.push({
                id: msg.ts,
                type: 'dm',
                channelId: result.im.id,
                channelName: userName,
                text: msg.text.substring(0, 100),
                userName,
                timestamp: parseFloat(msg.ts) * 1000
              });
            }
          }
        } else {
          for (const msg of (result.history.messages || [])) {
            if (msg.text && msg.text.includes(`<@${userId}>`) && msg.user !== userId) {
              const userName = userNames.get(msg.user) || 'Unknown User';
              newMessages.push({
                id: msg.ts,
                type: 'mention',
                channelId: result.channel.id,
                channelName: result.channel.name,
                text: msg.text.substring(0, 100),
                userName,
                timestamp: parseFloat(msg.ts) * 1000
              });
            }
          }
        }
      }

      // Sort by timestamp
      newMessages.sort((a, b) => b.timestamp - a.timestamp);

      const responseData = {
        authenticated: true,
        unreadCount: newMessages.length,
        messages: newMessages.slice(0, 10),
        lastSeen
      };

      // Cache the response
      cappedSet(slackUnreadCache, username, { data: responseData, timestamp: Date.now() });

      res.json(responseData);
    } catch (e) {
      console.error('Slack unread check error:', e);
      if (e.data?.error === 'token_revoked' || e.data?.error === 'invalid_auth') {
        await clearSlackTokens(username);
        return res.status(401).json({ error: 'Token expired', authenticated: false });
      }
      if (e.data?.error === 'missing_scope') {
        return res.json({ authenticated: true, unreadCount: 0, messages: [], error: 'missing_scope', needed: e.data.needed });
      }
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // Mark messages as seen (update last seen timestamp)
  app.post('/api/slack/mark-seen', requireAuth, rateLimiters.fileOps, async (req, res) => {
    const username = req.user;
    if (!username) {
      return res.status(400).json({ error: 'Username required' });
    }

    cappedSet(slackLastSeen, username, Date.now());
    // Invalidate unread cache so next poll gets fresh data
    slackUnreadCache.delete(username);
    res.json({ success: true, lastSeen: Date.now() });
  });

  // ============================================
  // Slack bets endpoint
  // ============================================

  // Get bets for Slack updates (includes problem context for external readers)
  app.get('/api/slack/bets', async (req, res) => {
    try {
      const bets = [];
      const domainsPath = path.join(WORKSPACE_ROOT, 'domains');
      const domains = await fs.readdir(domainsPath);

      for (const domain of domains) {
        const domainPath = path.join(domainsPath, domain);
        try {
          const items = await fs.readdir(domainPath);
          for (const itemDir of items) {
            const itemPath = path.join(domainPath, itemDir);
            const stat = await fs.stat(itemPath);

            // Skip if not a directory or is a special folder
            if (!stat.isDirectory() || itemDir.startsWith('.') || itemDir.startsWith('_')) {
              continue;
            }

            const statusPath = path.join(itemPath, 'status.md');
            const problemPath = path.join(itemPath, 'problem_frame.md');
            try {
              const statusContent = await fs.readFile(statusPath, 'utf-8');
              let problemContent = '';
              try {
                problemContent = await fs.readFile(problemPath, 'utf-8');
              } catch (e) {
                // No problem_frame.md, that's ok
              }
              const updateText = await generateSlackUpdateText(itemDir, domain, statusContent, problemContent);
              bets.push({
                bet: itemDir,
                domain,
                updateText,
                statusPath: `/domains/${domain}/${itemDir}/status.md`
              });
            } catch (e) {
              // No status.md file, not a bet
            }
          }
        } catch (e) {
          // Domain doesn't exist or can't be read
        }
      }

      res.json({ bets });
    } catch (error) {
      res.status(500).json({ error: sanitizeError(error) });
    }
  });

  // ============================================
  // User search endpoints
  // ============================================

  // Test BigQuery connection
  app.get('/api/users/test', async (req, res) => {
    try {
      const bigquery = new BigQuery({
        projectId: GCP_PROJECT
      });

      const dataset = bigquery.dataset('spotifiers_extended', { projectId: 'spotify-people' });
      const today = new Date();
      const dateFormat = today.toISOString().split('T')[0].replace(/-/g, '');
      const table = dataset.table(`spotifiers_extended_${dateFormat}`);

      const metadata = await table.get();
      res.json({
        status: 'ok',
        table: `spotifiers_extended_${dateFormat}`,
        exists: true
      });
    } catch (err) {
      console.error('BigQuery test error:', err.message);
      res.status(500).json({
        status: 'error',
        message: err.message
      });
    }
  });

  // Search Spotify users (instant, in-memory)
  app.get('/api/users/search', async (req, res) => {
    const query = (req.query.q || '').toLowerCase().trim();

    if (!query || query.length < 1) {
      return res.json({ users: [] });
    }

    try {
      // Filter in-memory employees (very fast - no database call)
      const results = allEmployees.filter(emp =>
        emp.nameLower.includes(query) ||
        emp.emailLower.includes(query) ||
        emp.usernameLower.includes(query)
      ).slice(0, 20).map(emp => ({
        name: emp.name,
        displayName: emp.displayName,
        email: emp.email,
        jobTitle: emp.jobTitle
      }));

      console.log(`Found ${results.length} results for "${query}"`);

      res.json({ users: results });
    } catch (err) {
      console.error('User search error:', err.message);
      return res.json({ users: [] });
    }
  });

  // ============================================
  // Sent Messages Tracking API
  // ============================================

  // Record a sent message
  app.post('/api/messages/record', requireAuth, rateLimiters.fileOps, async (req, res) => {
    try {
      const { type, destination, content, betName, domain, user } = req.body;

      if (!type || !destination || !content) {
        return res.status(400).json({ error: 'type, destination, and content are required' });
      }

      const data = await loadSentMessages();

      const record = {
        id: Date.now().toString(36) + Math.random().toString(36).substr(2, 5),
        type, // 'slack-update', 'slack-freeform', 'slack-tl', 'jira-comment'
        destination, // channel ID or Jira ticket
        contentHash: hashContent(content),
        contentPreview: content.substring(0, 200),
        betName: betName || null,
        domain: domain || null,
        user: user || null,
        timestamp: Date.now()
      };

      data.messages.push(record);

      // Keep only last 500 messages
      if (data.messages.length > 500) {
        data.messages = data.messages.slice(-500);
      }

      await saveSentMessages(data);
      res.json({ success: true, id: record.id });
    } catch (e) {
      console.error('Error recording message:', e);
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // Check for recent similar messages
  app.get('/api/messages/check', async (req, res) => {
    try {
      const { type, destination, content, hoursBack } = req.query;

      if (!content) {
        return res.status(400).json({ error: 'content is required' });
      }

      const data = await loadSentMessages();
      const contentHash = hashContent(content);
      const cutoff = Date.now() - (parseInt(hoursBack) || 24) * 60 * 60 * 1000;

      // Find similar messages
      const similar = data.messages.filter(msg => {
        // Must be recent
        if (msg.timestamp < cutoff) return false;

        // Check type and destination if provided
        if (type && msg.type !== type) return false;
        if (destination && msg.destination !== destination) return false;

        // Check content similarity (exact hash match)
        return msg.contentHash === contentHash;
      });

      res.json({
        hasSimilar: similar.length > 0,
        similarMessages: similar.map(m => ({
          id: m.id,
          timestamp: m.timestamp,
          contentPreview: m.contentPreview,
          destination: m.destination,
          user: m.user
        }))
      });
    } catch (e) {
      console.error('Error checking messages:', e);
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // Get recent sent messages (for display)
  app.get('/api/messages/recent', async (req, res) => {
    try {
      const { type, destination, limit } = req.query;
      const data = await loadSentMessages();

      let messages = data.messages;

      // Filter by type if provided
      if (type) {
        messages = messages.filter(m => m.type === type);
      }

      // Filter by destination if provided
      if (destination) {
        messages = messages.filter(m => m.destination === destination);
      }

      // Sort by timestamp descending and limit
      messages = messages
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, parseInt(limit) || 20);

      res.json({ messages });
    } catch (e) {
      console.error('Error getting recent messages:', e);
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

}

function resetGrooveClient() {
  grooveClient = null;
  grooveClientReady = false;
}

module.exports = { registerRoutes, queryGroove, getGrooveClient, resetGrooveClient };
