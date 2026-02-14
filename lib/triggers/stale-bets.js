// Stale Bets Trigger
// Scans workspace domains for bets with status.md not modified in 7+ days
// Generates jira.comment actions for stale bets that have Jira tickets

const fs = require('fs').promises;
const path = require('path');
const { WORKSPACE_ROOT } = require('../shared');

const STALE_THRESHOLD_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

// Extract Jira ticket from status.md content
function extractJiraTicket(content) {
  const ticketMatch = content.match(/\*\*Jira Ticket:\*\*\s*([A-Z]+-\d+)/i);
  if (ticketMatch) return ticketMatch[1];
  const epicMatch = content.match(/\*\*Jira Epic:\*\*\s*([A-Z]+-\d+)/i);
  return epicMatch ? epicMatch[1] : null;
}

// Extract phase/status from status.md
function extractPhase(content) {
  const match = content.match(/\*\*(Status|Phase):\*\*\s*(.+)/i);
  return match ? match[2].trim() : 'Unknown';
}

// Extract description from status.md
function extractDescription(content) {
  const match = content.match(/\*\*Description:\*\*\s*(.+)/i);
  return match ? match[1].trim() : '';
}

// Check for contradictions between evidence and status
function findWarnings(statusContent, evidenceContent, decisionLogContent) {
  const warnings = [];

  // Check for metric contradictions
  const statusMetrics = statusContent.match(/(\d+)%/g) || [];
  const evidenceMetrics = evidenceContent ? (evidenceContent.match(/(\d+)%/g) || []) : [];

  if (statusMetrics.length > 0 && evidenceMetrics.length > 0) {
    // Simple heuristic: if evidence has significantly different numbers, flag it
    const statusNums = statusMetrics.map(m => parseInt(m));
    const evidenceNums = evidenceMetrics.map(m => parseInt(m));
    for (const sn of statusNums) {
      for (const en of evidenceNums) {
        if (Math.abs(sn - en) > 15 && sn > 0 && en > 0) {
          warnings.push(`Status references ${sn}% but evidence.md shows ${en}%`);
          break;
        }
      }
      if (warnings.length > 0) break;
    }
  }

  return warnings;
}

async function run(queue, options = {}) {
  if (!WORKSPACE_ROOT) return [];

  const user = options.user || null;
  const domainsDir = path.join(WORKSPACE_ROOT, 'domains');

  let domains;
  try {
    domains = await fs.readdir(domainsDir);
  } catch {
    return [];
  }

  const now = Date.now();
  const staleBets = [];

  for (const domain of domains) {
    const domainPath = path.join(domainsDir, domain);
    const stat = await fs.stat(domainPath).catch(() => null);
    if (!stat || !stat.isDirectory()) continue;

    const entries = await fs.readdir(domainPath).catch(() => []);

    for (const entry of entries) {
      const betPath = path.join(domainPath, entry);
      const betStat = await fs.stat(betPath).catch(() => null);
      if (!betStat || !betStat.isDirectory()) continue;

      const statusPath = path.join(betPath, 'status.md');
      const statusStat = await fs.stat(statusPath).catch(() => null);
      if (!statusStat) continue;

      const daysSinceUpdate = Math.floor((now - statusStat.mtimeMs) / (24 * 60 * 60 * 1000));
      if (daysSinceUpdate < 7) continue;

      // Read status.md content
      const statusContent = await fs.readFile(statusPath, 'utf-8').catch(() => '');
      const jiraTicket = extractJiraTicket(statusContent);
      const phase = extractPhase(statusContent);
      const description = extractDescription(statusContent);

      // Skip completed/killed bets
      if (/complete|done|killed|cancelled/i.test(phase)) continue;

      // Read evidence and decision log for warnings
      const evidenceContent = await fs.readFile(path.join(betPath, 'evidence.md'), 'utf-8').catch(() => '');
      const decisionLogContent = await fs.readFile(path.join(betPath, 'decision_log.md'), 'utf-8').catch(() => '');
      const warnings = findWarnings(statusContent, evidenceContent, decisionLogContent);

      // Build update text
      const updateLines = [
        `## Status Update`,
        '',
        `**Phase:** ${phase}`,
        description ? `**Summary:** ${description}` : '',
        '',
        `_Auto-generated update — status.md last modified ${daysSinceUpdate} days ago._`
      ].filter(Boolean);

      staleBets.push({
        type: jiraTicket ? 'jira.comment' : 'notification',
        title: jiraTicket
          ? `Post status update to ${jiraTicket}`
          : `Review stale bet: ${entry}`,
        description: `${entry} (${domain}) — status.md not updated in ${daysSinceUpdate} days`,
        source: 'trigger:stale_bets',
        user,
        payload: {
          jiraTicket,
          updateText: updateLines.join('\n'),
          betName: entry,
          domain
        },
        context: {
          reason: `status.md not updated in ${daysSinceUpdate} days`,
          betPath: path.relative(WORKSPACE_ROOT, betPath),
          lastUpdated: new Date(statusStat.mtimeMs).toISOString(),
          phase,
          warnings
        }
      });
    }
  }

  if (staleBets.length === 0) return [];

  const today = new Date().toISOString().split('T')[0];
  const actions = await queue.enqueueBatch(staleBets, `Stale Bet Updates (${today})`);
  return actions;
}

module.exports = {
  name: 'stale_bets',
  run
};
