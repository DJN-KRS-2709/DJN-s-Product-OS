// Stale Bets Trigger
// Scans workspace domains for bets with status.md not modified in 7+ days
// Generates jira.comment actions for stale bets that have Jira tickets

const fs = require('fs').promises;
const path = require('path');
const { WORKSPACE_ROOT } = require('../shared');
const {
  extractJiraTicket,
  extractPhase,
  extractDescription,
  isActiveBet,
  scanAllBets
} = require('../workspace-helpers');

const STALE_THRESHOLD_DAYS = 7;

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
  const now = Date.now();

  const bets = await scanAllBets();
  const staleBets = [];

  for (const bet of bets) {
    // Skip active/completed bets
    if (!isActiveBet(bet.phase)) continue;

    const daysSinceUpdate = Math.floor((now - bet.statusMtime) / (24 * 60 * 60 * 1000));
    if (daysSinceUpdate < STALE_THRESHOLD_DAYS) continue;

    // Read evidence and decision log for warnings
    const evidenceContent = await fs.readFile(path.join(bet.betPath, 'evidence.md'), 'utf-8').catch(() => '');
    const decisionLogContent = await fs.readFile(path.join(bet.betPath, 'decision_log.md'), 'utf-8').catch(() => '');
    const warnings = findWarnings(bet.statusContent, evidenceContent, decisionLogContent);

    // Build update text
    const updateLines = [
      `## Status Update`,
      '',
      `**Phase:** ${bet.phase}`,
      bet.description ? `**Summary:** ${bet.description}` : '',
      '',
      `_Auto-generated update — status.md last modified ${daysSinceUpdate} days ago._`
    ].filter(Boolean);

    staleBets.push({
      type: bet.jiraTicket ? 'jira.comment' : 'notification',
      title: bet.jiraTicket
        ? `Post status update to ${bet.jiraTicket}`
        : `Review stale bet: ${bet.betName}`,
      description: `${bet.betName} (${bet.domain}) — status.md not updated in ${daysSinceUpdate} days`,
      source: 'trigger:stale_bets',
      user,
      payload: {
        jiraTicket: bet.jiraTicket,
        updateText: updateLines.join('\n'),
        betName: bet.betName,
        domain: bet.domain
      },
      context: {
        reason: `status.md not updated in ${daysSinceUpdate} days`,
        betPath: path.relative(WORKSPACE_ROOT, bet.betPath),
        lastUpdated: new Date(bet.statusMtime).toISOString(),
        phase: bet.phase,
        warnings
      }
    });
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
