// Shared workspace extraction helpers
// Centralizes markdown parsing and bet scanning used across triggers and routes

const fs = require('fs').promises;
const path = require('path');
const { WORKSPACE_ROOT } = require('./shared');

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

// Extract Groove Epic ID (e.g. EPIC-1234)
function extractGrooveEpic(content) {
  const match = content.match(/\*\*Groove Epic:\*\*\s*(?:\[)?(EPIC-\d+)/i);
  return match ? match[1] : null;
}

// Extract owner email
function extractOwnerEmail(content) {
  const match = content.match(/\*\*Owner:\*\*\s*(\S+@\S+)/i);
  return match ? match[1].trim() : null;
}

// Extract blockers section as array of strings
function extractBlockers(content) {
  const section = content.match(/## Blockers\s*\n([\s\S]*?)(?=\n##|\n---|\s*$)/i);
  if (!section) return [];
  return section[1]
    .split('\n')
    .map(line => line.replace(/^[\s*•\-]+/, '').trim())
    .filter(line => line.length > 0 && !/^none$/i.test(line));
}

// Extract next steps section as array of strings
function extractNextSteps(content) {
  const section = content.match(/## Next Steps\s*\n([\s\S]*?)(?=\n##|\n---|\s*$)/i);
  if (!section) return [];
  return section[1]
    .split('\n')
    .map(line => line.replace(/^[\s*•\-\d.]+/, '').trim())
    .filter(line => line.length > 0);
}

// Extract summary points from Current Status section
function extractSummaryPoints(content) {
  // Look for **Summary:** within ## Current Status, or standalone
  const summaryMatch = content.match(/\*\*Summary:\*\*\s*(.+)/i);
  if (summaryMatch) return [summaryMatch[1].trim()];

  // Fallback: extract bullet points from ## Current Status
  const section = content.match(/## Current Status\s*\n([\s\S]*?)(?=\n##|\n---|\s*$)/i);
  if (!section) return [];
  return section[1]
    .split('\n')
    .map(line => line.replace(/^[\s*•\-]+/, '').trim())
    .filter(line => line.length > 0 && !line.startsWith('**'));
}

// Returns false for completed/done/killed/cancelled phases
function isActiveBet(phase) {
  return !/complete|done|killed|cancelled|shipped/i.test(phase);
}

// Scan all bets in workspace, returning structured data
// Returns: [{ domain, betName, betPath, statusContent, statusMtime, phase, jiraTicket, grooveEpic, ownerEmail, description, blockers, nextSteps, summaryPoints }]
async function scanAllBets() {
  if (!WORKSPACE_ROOT) return [];

  const domainsDir = path.join(WORKSPACE_ROOT, 'domains');

  let domains;
  try {
    domains = await fs.readdir(domainsDir);
  } catch {
    return [];
  }

  const bets = [];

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

      const statusContent = await fs.readFile(statusPath, 'utf-8').catch(() => '');
      const phase = extractPhase(statusContent);

      bets.push({
        domain,
        betName: entry,
        betPath,
        statusPath,
        statusContent,
        statusMtime: statusStat.mtimeMs,
        phase,
        jiraTicket: extractJiraTicket(statusContent),
        grooveEpic: extractGrooveEpic(statusContent),
        ownerEmail: extractOwnerEmail(statusContent),
        description: extractDescription(statusContent),
        blockers: extractBlockers(statusContent),
        nextSteps: extractNextSteps(statusContent),
        summaryPoints: extractSummaryPoints(statusContent)
      });
    }
  }

  return bets;
}

module.exports = {
  extractJiraTicket,
  extractPhase,
  extractDescription,
  extractGrooveEpic,
  extractOwnerEmail,
  extractBlockers,
  extractNextSteps,
  extractSummaryPoints,
  isActiveBet,
  scanAllBets
};
