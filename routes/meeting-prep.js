const path = require('path');
const fs = require('fs').promises;
const { WORKSPACE_ROOT } = require('../lib/shared');

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for',
  'of', 'with', 'by', 'from', 'is', 'are', 'was', 'were', 'be', 'been',
  'being', 'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would',
  'could', 'should', 'may', 'might', 'shall', 'can', 'this', 'that',
  'these', 'those', 'it', 'its', 'we', 'our', 'they', 'their', 'them',
  'not', 'no', 'up', 'out', 'about', 'so', 'if', 'then', 'than',
  'also', 'just', 'more', 'some', 'any', 'all', 'each', 'every',
  'into', 'over', 'after', 'before', 'between', 'under', 'above',
  'such', 'here', 'there', 'when', 'where', 'how', 'what', 'which',
  'who', 'whom', 'why', 'very', 'too', 'as', 'while', 'during'
]);

const INACTIVE_PHASES = new Set([
  'on hold', 'killed', 'idea capture', 'parking lot', 'ideation'
]);

function tokenize(text) {
  if (!text) return [];
  return text
    .toLowerCase()
    .replace(/[^\w\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter(w => w.length > 1 && !STOPWORDS.has(w));
}

function extractUsernames(attendeesStr) {
  if (!attendeesStr) return [];
  return attendeesStr.split(',')
    .map(a => a.trim())
    .filter(Boolean)
    .map(a => {
      const atIdx = a.indexOf('@');
      return atIdx > 0 ? a.substring(0, atIdx).toLowerCase() : a.toLowerCase();
    });
}

function wordOverlap(tokensA, tokensB) {
  const setB = new Set(tokensB);
  return tokensA.filter(t => setB.has(t)).length;
}

function scoreBet(bet, titleTokens, attendeeUsernames, descriptionTokens) {
  let score = 0;

  // Owner matches an attendee: +10
  if (bet.owner && attendeeUsernames.length > 0) {
    const ownerLower = bet.owner.toLowerCase();
    if (attendeeUsernames.some(u => ownerLower.includes(u) || u.includes(ownerLower))) {
      score += 10;
    }
  }

  // Bet name/domain token overlaps with title: +5 per word
  if (titleTokens.length > 0) {
    const betNameTokens = tokenize(bet.name + ' ' + bet.domain);
    score += wordOverlap(titleTokens, betNameTokens) * 5;
  }

  // Description overlaps bet summary/blockers/open questions: +1 per word, cap 5
  if (descriptionTokens.length > 0) {
    const betContentTokens = tokenize(
      [bet.summary, ...(bet.blockers || []), ...(bet.openQuestions || [])].filter(Boolean).join(' ')
    );
    score += Math.min(wordOverlap(descriptionTokens, betContentTokens), 5);
  }

  // Inactive phase: halve score
  if (bet.phase && INACTIVE_PHASES.has(bet.phase.toLowerCase())) {
    score = Math.floor(score / 2);
  }

  return score;
}

function parseTaskEntries(sectionContent) {
  if (!sectionContent) return [];
  const entries = [];
  const blocks = sectionContent.split(/\n### /).slice(1);
  if (blocks.length > 0) {
    // Structured ### Task Name format
    for (const block of blocks) {
      const lines = block.split('\n');
      const name = lines[0].trim();
      let domain = null;
      let owner = null;
      for (const line of lines) {
        const domainMatch = line.match(/\*\*Domain:\*\*\s*(.+)/);
        if (domainMatch) domain = domainMatch[1].trim();
        const ownerMatch = line.match(/\*\*Owner:\*\*\s*(\S+)/);
        if (ownerMatch) owner = ownerMatch[1].trim();
      }
      entries.push({ name, domain, owner });
    }
  } else {
    // Fallback: bullet list parsing
    sectionContent.split('\n')
      .filter(l => l.trim().match(/^[-*]/))
      .map(l => l.replace(/^[-*]\s*/, '').replace(/\[.\]\s*/, '').trim())
      .filter(Boolean)
      .forEach(name => entries.push({ name, domain: null, owner: null }));
  }
  return entries;
}

function scoreTask(task, titleTokens, attendeeUsernames) {
  let score = 0;

  // Owner matches an attendee: +10
  if (task.owner && attendeeUsernames.length > 0) {
    const ownerLower = task.owner.toLowerCase();
    if (attendeeUsernames.some(u => ownerLower.includes(u) || u.includes(ownerLower))) {
      score += 10;
    }
  }

  // Name/domain token overlap with title: +5 per word
  if (titleTokens.length > 0) {
    const taskTokens = tokenize(task.name + (task.domain ? ' ' + task.domain : ''));
    score += wordOverlap(titleTokens, taskTokens) * 5;
  }

  return score;
}

function registerRoutes(app) {
  // GET /api/meeting-prep/context - Aggregate workspace data for meeting preparation
  app.get('/api/meeting-prep/context', async (req, res) => {
    try {
      if (!WORKSPACE_ROOT) {
        return res.json({ bets: [], tasks: { inProgress: [], blocked: [] } });
      }

      const { title, attendees, description } = req.query;
      const titleTokens = tokenize(title);
      const attendeeUsernames = extractUsernames(attendees);
      const descriptionTokens = tokenize(description);
      const hasFilters = titleTokens.length > 0 || attendeeUsernames.length > 0 || descriptionTokens.length > 0;

      const domainsPath = path.join(WORKSPACE_ROOT, 'domains');

      // Check if domains directory exists
      try {
        await fs.access(domainsPath);
      } catch {
        return res.json({ bets: [], tasks: { inProgress: [], blocked: [] } });
      }

      const domains = await fs.readdir(domainsPath);

      // Process all domains in parallel
      const domainBetPromises = domains.map(async (domain) => {
        const domainPath = path.join(domainsPath, domain);
        try {
          const stat = await fs.stat(domainPath);
          if (!stat.isDirectory()) return [];

          const items = await fs.readdir(domainPath);

          const betPromises = items.map(async (betDir) => {
            const betPath = path.join(domainPath, betDir);
            try {
              const betStat = await fs.stat(betPath);
              if (!betStat.isDirectory()) return null;
              if (betDir.startsWith('.') || betDir.startsWith('_')) return null;

              // Must have status.md to be a bet
              const statusPath = path.join(betPath, 'status.md');
              try {
                await fs.access(statusPath);
              } catch {
                return null;
              }

              // Read bet files in parallel
              const [statusContent, prdContent, decisionContent] = await Promise.all([
                fs.readFile(statusPath, 'utf-8').catch(() => null),
                fs.readFile(path.join(betPath, 'prd.md'), 'utf-8').catch(() => null),
                fs.readFile(path.join(betPath, 'decision_log.md'), 'utf-8').catch(() => null)
              ]);

              if (!statusContent) return null;

              // Extract phase
              let phase = null;
              const phaseMatch = statusContent.match(/\*\*Phase:\*\*\s*(.+)/);
              if (phaseMatch) phase = phaseMatch[1].trim();

              // Extract owner
              let owner = null;
              const ownerMatch = statusContent.match(/\*\*Owner:\*\*\s*(\S+)/);
              if (ownerMatch) owner = ownerMatch[1].trim();

              // Extract summary from Current Status section
              let summary = null;
              const statusSectionMatch = statusContent.match(/## Current Status\s+([\s\S]*?)(?=\n##|$)/);
              if (statusSectionMatch) {
                const summaryMatch = statusSectionMatch[1].match(/\*\*Summary:\*\*\s*([\s\S]*?)(?=\n\n|\n\*\*|$)/);
                if (summaryMatch) {
                  summary = summaryMatch[1].split('\n')
                    .filter(l => l.trim().startsWith('-'))
                    .map(l => l.replace(/^-\s*/, '').trim())
                    .join('; ');
                  if (!summary) summary = summaryMatch[1].trim();
                }
              }

              // Extract blockers
              let blockers = [];
              const blockerMatch = statusContent.match(/## Blockers\s+([\s\S]*?)(?=\n##|$)/);
              if (blockerMatch) {
                const blockerSection = blockerMatch[1].trim();
                if (!blockerSection.includes('None currently') && !blockerSection.match(/^\s*\|\s*—\s*\|\s*—\s*\|/m)) {
                  const blockerRows = blockerSection.split('\n')
                    .filter(l => l.includes('|') && !l.includes('---') && !l.includes('Blocker'));
                  blockers = blockerRows
                    .filter(r => !r.match(/\|\s*—\s*\|/))
                    .map(row => {
                      const cols = row.split('|').filter(c => c.trim());
                      return cols.length >= 1 ? cols[0].trim() : null;
                    })
                    .filter(Boolean)
                    .slice(0, 5);
                }
              }

              // Extract open questions from prd.md
              let openQuestions = [];
              if (prdContent) {
                const oqMatch = prdContent.match(/## Open Questions\s+([\s\S]*?)(?=\n##|$)/);
                if (oqMatch) {
                  openQuestions = oqMatch[1].split('\n')
                    .filter(l => l.trim().match(/^[-*\d.]/))
                    .map(l => l.replace(/^[-*\d.]+\s*/, '').trim())
                    .filter(Boolean)
                    .slice(0, 5);
                }
              }

              // Extract recent decisions from decision_log.md (last 3 H2 entries)
              let recentDecisions = [];
              if (decisionContent) {
                const h2Sections = decisionContent.split(/\n## /).slice(1); // skip content before first H2
                recentDecisions = h2Sections
                  .slice(-3)
                  .map(section => {
                    const title = section.split('\n')[0].trim();
                    // Strip date patterns like "YYYY-MM-DD - " or "YYYY-MM-DD: "
                    return title.replace(/^\d{4}-\d{2}-\d{2}\s*[-:]\s*/, '').trim();
                  })
                  .filter(Boolean);
              }

              return {
                name: betDir,
                domain,
                phase,
                owner,
                summary,
                blockers,
                recentDecisions,
                openQuestions
              };
            } catch {
              return null;
            }
          });

          return (await Promise.all(betPromises)).filter(Boolean);
        } catch {
          return [];
        }
      });

      const allBets = (await Promise.all(domainBetPromises)).flat();

      // Score and filter bets
      let bets;
      if (hasFilters) {
        const scored = allBets
          .map(bet => ({ ...bet, _score: scoreBet(bet, titleTokens, attendeeUsernames, descriptionTokens) }))
          .filter(b => b._score > 0)
          .sort((a, b) => b._score - a._score)
          .slice(0, 5);
        // Remove internal score from response
        bets = scored.length > 0
          ? scored.map(({ _score, ...rest }) => rest)
          : allBets.slice(0, 5);
      } else {
        bets = allBets.slice(0, 5);
      }

      // Read tasks
      const tasks = { inProgress: [], blocked: [] };
      try {
        const tasksContent = await fs.readFile(path.join(WORKSPACE_ROOT, 'tasks.md'), 'utf-8');

        // Extract In Progress tasks
        const inProgressMatch = tasksContent.match(/## In Progress\s+([\s\S]*?)(?=\n##|$)/);
        const inProgressEntries = parseTaskEntries(inProgressMatch ? inProgressMatch[1] : null);

        // Extract Blocked tasks
        const blockedMatch = tasksContent.match(/## Blocked\s+([\s\S]*?)(?=\n##|$)/);
        const blockedEntries = parseTaskEntries(blockedMatch ? blockedMatch[1] : null);

        if (hasFilters) {
          // Score and filter in-progress tasks
          const scoredInProgress = inProgressEntries
            .map(t => ({ ...t, _score: scoreTask(t, titleTokens, attendeeUsernames) }))
            .filter(t => t._score > 0)
            .sort((a, b) => b._score - a._score)
            .slice(0, 5);
          tasks.inProgress = scoredInProgress.length > 0
            ? scoredInProgress.map(t => t.name)
            : inProgressEntries.slice(0, 5).map(t => t.name);

          // Score and filter blocked tasks
          const scoredBlocked = blockedEntries
            .map(t => ({ ...t, _score: scoreTask(t, titleTokens, attendeeUsernames) }))
            .filter(t => t._score > 0)
            .sort((a, b) => b._score - a._score)
            .slice(0, 5);
          tasks.blocked = scoredBlocked.length > 0
            ? scoredBlocked.map(t => t.name)
            : blockedEntries.slice(0, 5).map(t => t.name);
        } else {
          tasks.inProgress = inProgressEntries.slice(0, 5).map(t => t.name);
          tasks.blocked = blockedEntries.slice(0, 5).map(t => t.name);
        }
      } catch {
        // No tasks.md — that's fine
      }

      res.json({ bets, tasks });
    } catch (error) {
      console.error('Meeting prep context error:', error);
      res.status(500).json({ error: 'Failed to load meeting prep context' });
    }
  });
}

module.exports = registerRoutes;
