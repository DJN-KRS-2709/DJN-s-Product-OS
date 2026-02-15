// Status Drift Trigger
// Compares workspace status.md phase against Groove Epic status
// and generates workspace.edit actions to fix mismatches (Groove is source of truth)

const path = require('path');
const { WORKSPACE_ROOT } = require('../shared');
const { scanAllBets, isActiveBet } = require('../workspace-helpers');

// Lazy-load queryGroove to avoid circular dependency
function getQueryGroove() {
  const { queryGroove } = require('../../routes/integrations');
  return queryGroove;
}

// Mapping from status.md phase → expected Groove status
const PHASE_TO_GROOVE = {
  'discovery':  'BACKLOG',
  'planning':   'BACKLOG',
  'backlog':    'BACKLOG',
  'in progress': 'IN_PROGRESS',
  'active':     'IN_PROGRESS',
  'execution':  'IN_PROGRESS',
  'complete':   'DONE',
  'done':       'DONE',
  'shipped':    'DONE',
  'killed':     'CANCELLED',
  'cancelled':  'CANCELLED'
};

// Reverse mapping: Groove status → preferred status.md phase label
const GROOVE_TO_PHASE = {
  'BACKLOG':     'Planning',
  'IN_PROGRESS': 'In Progress',
  'DONE':        'Complete',
  'CANCELLED':   'Cancelled'
};

function normalizePhase(phase) {
  return (phase || '').toLowerCase().trim();
}

function mapPhaseToGroove(phase) {
  return PHASE_TO_GROOVE[normalizePhase(phase)] || null;
}

// Run Groove queries with concurrency limit
async function queryWithConcurrency(items, queryFn, limit = 5) {
  const results = [];
  for (let i = 0; i < items.length; i += limit) {
    const batch = items.slice(i, i + limit);
    const batchResults = await Promise.allSettled(batch.map(queryFn));
    results.push(...batchResults);
  }
  return results;
}

async function run(queue, options = {}) {
  const user = options.user || null;

  // Scan bets, filter to those with Groove Epic IDs
  const allBets = await scanAllBets();
  const betsWithEpics = allBets.filter(b => b.grooveEpic);

  if (betsWithEpics.length === 0) return [];

  const queryGroove = getQueryGroove();

  // Query Groove for each epic's status
  const queryResults = await queryWithConcurrency(
    betsWithEpics,
    async (bet) => {
      const data = await queryGroove(`
        query GetEpic($id: String!) {
          epic(id: $id) {
            id
            title
            status
          }
        }
      `, { id: bet.grooveEpic });
      return { bet, epicData: data.data?.epic };
    },
    5
  );

  const driftActions = [];

  for (const result of queryResults) {
    if (result.status !== 'fulfilled' || !result.value.epicData) continue;

    const { bet, epicData } = result.value;
    const grooveStatus = epicData.status;
    const expectedGrooveStatus = mapPhaseToGroove(bet.phase);

    // If we can't map the phase, or statuses match, no drift
    if (!expectedGrooveStatus || grooveStatus === expectedGrooveStatus) continue;

    // Groove is source of truth — update status.md to match
    const newPhase = GROOVE_TO_PHASE[grooveStatus];
    if (!newPhase) continue;

    // Update the Phase/Status line in status.md
    const updatedContent = bet.statusContent.replace(
      /\*\*(Status|Phase):\*\*\s*.+/i,
      `**Phase:** ${newPhase}`
    );

    // Only create action if content actually changed
    if (updatedContent === bet.statusContent) continue;

    const filePath = path.relative(WORKSPACE_ROOT, bet.statusPath);

    driftActions.push({
      type: 'workspace.edit',
      title: `Update ${bet.betName} phase: ${bet.phase} → ${newPhase}`,
      description: `Groove Epic ${bet.grooveEpic} is ${grooveStatus}, but status.md says "${bet.phase}". Groove is source of truth.`,
      source: 'trigger:status_drift',
      user,
      payload: {
        filePath,
        content: updatedContent,
        betName: bet.betName,
        domain: bet.domain
      },
      context: {
        grooveEpicId: bet.grooveEpic,
        grooveStatus,
        statusMdPhase: bet.phase,
        expectedGrooveStatus
      }
    });
  }

  if (driftActions.length === 0) return [];

  const today = new Date().toISOString().split('T')[0];
  return await queue.enqueueBatch(driftActions, `Status Drift (${today})`);
}

module.exports = {
  name: 'status_drift',
  run
};
