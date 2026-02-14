// Chronicle routes — timeline of PM journey events
// Derives events from git history, computes milestones and craft stats

const path = require('path');
const fs = require('fs').promises;
const { exec } = require('child_process');
const { promisify } = require('util');
const execAsync = promisify(exec);
const {
  WORKSPACE_ROOT, SENT_MESSAGES_FILE, loadSentMessages
} = require('../lib/shared');
const { sanitizeError } = require('../middleware/security');

// Chronicle cache (60-second TTL)
let chronicleCache = null;
let chronicleCacheTime = 0;
const CHRONICLE_CACHE_TTL = 60000;

function invalidateChronicleCache() {
  chronicleCache = null;
  chronicleCacheTime = 0;
}

// Narrative templates — wry, direct, no AI
const NARRATIVES = {
  bet_scaffolded: (bet) => `A new bet enters the arena. You framed the problem and made your first hypothesis for "${bet}".`,
  first_evidence: (bet) => `The data speaks. You gathered your first signal for "${bet}".`,
  first_decision: (bet) => `You made the call. No committee, no delay. A decision logged for "${bet}".`,
  bet_killed: (bet, days) => `You killed "${bet}". Most PMs can't do this. You did it in ${days} days, before it cost more.`,
  bet_committed: (bet, days) => `"${bet}" earned its place. From hypothesis to commitment in ${days} days.`,
  pivot_logged: (bet) => `The evidence said turn. You turned. "${bet}" hypothesis revised.`,
  silence_detected: (bet, days) => `"${bet}" has gone quiet. ${days} days without activity. Intentional pause, or slow death?`,
  brief_published: (bet) => `You shipped the narrative. "${bet}" brief is live. That takes confidence.`,
  report_posted: (bet, ticket) => `Leadership heard from you. Not a status update — a signal. Posted to ${ticket}.`,
};

// Milestone definitions
const MILESTONE_DEFS = [
  { id: 'first_bet', title: 'First Bet', narrative: 'You started. Most ideas never get this far.', eventType: 'bet_scaffolded', threshold: 1 },
  { id: 'first_kill', title: 'First Kill', narrative: 'You killed something. That takes more courage than shipping.', eventType: 'bet_killed', threshold: 1 },
  { id: 'first_pivot', title: 'First Pivot', narrative: 'You changed direction based on evidence. That\'s the whole game.', eventType: 'pivot_logged', threshold: 1 },
  { id: 'first_brief', title: 'First Brief Published', narrative: 'You put your thinking out there. Now it can be challenged.', eventType: 'brief_published', threshold: 1 },
  { id: 'first_report', title: 'First Report Shipped', narrative: 'You communicated before you had all the answers. Good.', eventType: 'report_posted', threshold: 1 },
  { id: 'five_bets', title: '5 Bets Scaffolded', narrative: 'Five hypotheses framed. You\'re building a portfolio, not a backlog.', eventType: 'bet_scaffolded', threshold: 5 },
  { id: 'three_kills', title: '3 Bets Killed', narrative: 'Three ideas down. You\'re not afraid of cutting.', eventType: 'bet_killed', threshold: 3 },
  { id: 'ten_decisions', title: '10 Decisions Logged', narrative: 'Ten decisions on paper. That\'s ten fewer "I thought we agreed" conversations.', eventType: 'first_decision', threshold: 10 },
];

// Parse git log output into structured commits
function parseGitLog(output) {
  const commits = [];
  let current = null;

  for (const line of output.split('\n')) {
    if (line.startsWith('COMMIT:')) {
      if (current) commits.push(current);
      const parts = line.substring(7).split('|');
      current = {
        hash: parts[0],
        date: parts[1],
        author: parts[2],
        authorEmail: parts[3] || '',
        subject: parts[4] || '',
        files: []
      };
    } else if (current && line.trim()) {
      const match = line.trim().match(/^([AMDRC])\t(.+)$/);
      if (match) {
        current.files.push({ status: match[1], path: match[2] });
      }
    }
  }
  if (current) commits.push(current);
  return commits;
}

// Match a PM OS username to a git author email
// "jamals" matches "jamals@spotify.com", "jamal.senouci@example.com", etc.
function matchesUser(authorEmail, authorName, username) {
  if (!username) return true;
  const lower = username.toLowerCase();
  // Match email prefix (most reliable)
  if (authorEmail && authorEmail.toLowerCase().split('@')[0] === lower) return true;
  // Match author name (case-insensitive contains)
  if (authorName && authorName.toLowerCase().includes(lower)) return true;
  return false;
}

// Standard bet files that identify a bet directory
const BET_FILES = new Set(['hypothesis.md', 'evidence.md', 'decision_log.md', 'status.md', 'prd.md', 'problem_frame.md', 'index.html']);

// Extract domain and bet from a file path.
// Handles both flat (domains/domain/bet/file.md) and nested (domains/domain/subdir/bet/file.md) structures.
// The bet directory is identified as the parent of a known bet file.
function parseBetPath(filePath) {
  const parts = filePath.split('/');
  if (parts.length < 3 || parts[0] !== 'domains') return null;

  const fileName = parts[parts.length - 1];

  // If the file is a known bet file, the bet dir is its parent
  if (BET_FILES.has(fileName) && parts.length >= 4) {
    const betDirIndex = parts.length - 2;
    return {
      domain: parts[1],
      bet: parts[betDirIndex],
      file: fileName,
      betPath: parts.slice(0, betDirIndex + 1).join('/')
    };
  }

  // For other files, try flat structure (domains/domain/bet/...)
  if (parts.length >= 4) {
    return {
      domain: parts[1],
      bet: parts[2],
      file: parts.slice(3).join('/'),
      betPath: parts.slice(0, 3).join('/')
    };
  }

  return null;
}

// Derive events from parsed git commits
function deriveEvents(commits) {
  const events = [];
  // Track first occurrences per bet
  const firstSeen = {}; // bet key -> { hypothesis, evidence, decision }

  // Process commits oldest-first for correct "first" detection
  const sorted = [...commits].sort((a, b) => new Date(a.date) - new Date(b.date));

  for (const commit of sorted) {
    for (const file of commit.files) {
      const parsed = parseBetPath(file.path);
      if (!parsed) continue;

      const betKey = `${parsed.domain}/${parsed.bet}`;
      if (!firstSeen[betKey]) {
        firstSeen[betKey] = {};
      }

      const fileName = parsed.file;

      // bet_scaffolded: hypothesis.md added
      if (fileName === 'hypothesis.md' && file.status === 'A') {
        firstSeen[betKey].scaffoldedAt = commit.date;
        events.push({
          id: `bet_scaffolded-${betKey}-${commit.date}`,
          type: 'bet_scaffolded',
          timestamp: commit.date,
          domain: parsed.domain,
          bet: parsed.bet,
          betPath: parsed.betPath,
          author: commit.author,
          authorEmail: commit.authorEmail,
          narrative: NARRATIVES.bet_scaffolded(parsed.bet)
        });
      }

      // first_evidence: evidence.md first modified after creation
      if (fileName === 'evidence.md') {
        if (file.status === 'A') {
          firstSeen[betKey].evidenceAdded = true;
        } else if (file.status === 'M' && !firstSeen[betKey].evidenceLogged) {
          firstSeen[betKey].evidenceLogged = true;
          events.push({
            id: `first_evidence-${betKey}-${commit.date}`,
            type: 'first_evidence',
            timestamp: commit.date,
            domain: parsed.domain,
            bet: parsed.bet,
            betPath: parsed.betPath,
            author: commit.author,
            narrative: NARRATIVES.first_evidence(parsed.bet)
          });
        }
      }

      // first_decision: decision_log.md first modified after creation
      if (fileName === 'decision_log.md') {
        if (file.status === 'A') {
          firstSeen[betKey].decisionAdded = true;
        } else if (file.status === 'M' && !firstSeen[betKey].decisionLogged) {
          firstSeen[betKey].decisionLogged = true;
          events.push({
            id: `first_decision-${betKey}-${commit.date}`,
            type: 'first_decision',
            timestamp: commit.date,
            domain: parsed.domain,
            bet: parsed.bet,
            betPath: parsed.betPath,
            author: commit.author,
            narrative: NARRATIVES.first_decision(parsed.bet)
          });
        }
      }

      // pivot_logged: hypothesis.md modified (not the initial add)
      if (fileName === 'hypothesis.md' && file.status === 'M') {
        events.push({
          id: `pivot_logged-${betKey}-${commit.date}`,
          type: 'pivot_logged',
          timestamp: commit.date,
          domain: parsed.domain,
          bet: parsed.bet,
          betPath: parsed.betPath,
          author: commit.author,
          authorEmail: commit.authorEmail,
          narrative: NARRATIVES.pivot_logged(parsed.bet)
        });
      }

      // brief_published: index.html added in bet directory
      if (fileName === 'index.html' && file.status === 'A') {
        events.push({
          id: `brief_published-${betKey}-${commit.date}`,
          type: 'brief_published',
          timestamp: commit.date,
          domain: parsed.domain,
          bet: parsed.bet,
          betPath: parsed.betPath,
          author: commit.author,
          authorEmail: commit.authorEmail,
          narrative: NARRATIVES.brief_published(parsed.bet)
        });
      }
    }
  }

  return { events, firstSeen };
}

// Parse status.md diffs for phase transitions (killed/committed)
function parseStatusDiffs(output) {
  const events = [];
  let currentCommit = null;

  for (const line of output.split('\n')) {
    if (line.startsWith('COMMIT:')) {
      const parts = line.substring(7).split('|');
      currentCommit = {
        hash: parts[0],
        date: parts[1],
        author: parts[2],
        authorEmail: parts[3] || '',
        subject: parts[4] || ''
      };
    } else if (line.startsWith('diff --git')) {
      // Extract file path from diff header
      const match = line.match(/b\/(.+)$/);
      if (match) currentCommit._currentFile = match[1];
    } else if (currentCommit && currentCommit._currentFile && line.startsWith('+')) {
      const addedLine = line.substring(1).toLowerCase();
      const parsed = parseBetPath(currentCommit._currentFile);
      if (!parsed) continue;

      const betKey = `${parsed.domain}/${parsed.bet}`;

      if (addedLine.includes('killed') && (addedLine.includes('phase') || addedLine.includes('status'))) {
        events.push({
          id: `bet_killed-${betKey}-${currentCommit.date}`,
          type: 'bet_killed',
          timestamp: currentCommit.date,
          domain: parsed.domain,
          bet: parsed.bet,
          betPath: parsed.betPath,
          author: currentCommit.author,
          authorEmail: currentCommit.authorEmail,
          _scaffoldedAt: null // filled in later
        });
      }

      if (addedLine.includes('committed') && (addedLine.includes('phase') || addedLine.includes('status'))) {
        events.push({
          id: `bet_committed-${betKey}-${currentCommit.date}`,
          type: 'bet_committed',
          timestamp: currentCommit.date,
          domain: parsed.domain,
          bet: parsed.bet,
          betPath: parsed.betPath,
          author: currentCommit.author,
          authorEmail: currentCommit.authorEmail,
          _scaffoldedAt: null // filled in later
        });
      }
    }
  }

  return events;
}

// Detect silence: active bets with no recent commits
async function detectSilence() {
  if (!WORKSPACE_ROOT) return [];

  const events = [];
  const domainsPath = path.join(WORKSPACE_ROOT, 'domains');

  try {
    await fs.access(domainsPath);
  } catch {
    return [];
  }

  const domains = await fs.readdir(domainsPath);

  for (const domain of domains) {
    const domainPath = path.join(domainsPath, domain);
    try {
      const stat = await fs.stat(domainPath);
      if (!stat.isDirectory()) continue;
    } catch { continue; }

    const bets = await fs.readdir(domainPath);
    for (const bet of bets) {
      const betPath = path.join(domainPath, bet);
      try {
        const stat = await fs.stat(betPath);
        if (!stat.isDirectory()) continue;
      } catch { continue; }

      // Check if status.md indicates killed — skip those
      try {
        const statusContent = await fs.readFile(path.join(betPath, 'status.md'), 'utf-8');
        if (statusContent.toLowerCase().includes('killed') || statusContent.toLowerCase().includes('cancelled')) {
          continue;
        }
      } catch { /* no status.md, consider it active */ }

      // Get last commit date for this bet
      try {
        const { stdout } = await execAsync(
          `git log -1 --format="%aI" -- "${path.relative(WORKSPACE_ROOT, betPath)}"`,
          { cwd: WORKSPACE_ROOT }
        );
        const lastDate = stdout.trim();
        if (!lastDate) continue;

        const daysSince = Math.floor((Date.now() - new Date(lastDate).getTime()) / (1000 * 60 * 60 * 24));
        if (daysSince > 14) {
          events.push({
            id: `silence_detected-${domain}/${bet}-${lastDate}`,
            type: 'silence_detected',
            timestamp: new Date().toISOString(),
            domain,
            bet,
            betPath: `domains/${domain}/${bet}`,
            author: null,
            narrative: NARRATIVES.silence_detected(bet, daysSince)
          });
        }
      } catch { /* git log failed, skip */ }
    }
  }

  return events;
}

// Build report_posted events from sent messages
async function getReportEvents() {
  try {
    const data = await loadSentMessages();
    if (!data.messages || !Array.isArray(data.messages)) return [];

    return data.messages
      .filter(m => m.type === 'jira_comment' || m.type === 'report')
      .map(m => ({
        id: `report_posted-${m.ticket || 'unknown'}-${m.timestamp || m.sentAt}`,
        type: 'report_posted',
        timestamp: m.timestamp || m.sentAt,
        domain: m.domain || null,
        bet: m.bet || null,
        betPath: m.betPath || null,
        author: m.user || null,
        narrative: NARRATIVES.report_posted(m.bet || 'a bet', m.ticket || 'Jira')
      }));
  } catch {
    return [];
  }
}

// Compute milestones from events
function computeMilestones(events) {
  const typeCounts = {};
  const typeFirstDates = {};

  for (const event of events) {
    typeCounts[event.type] = (typeCounts[event.type] || 0) + 1;
    if (!typeFirstDates[event.type] || new Date(event.timestamp) < new Date(typeFirstDates[event.type])) {
      typeFirstDates[event.type] = event.timestamp;
    }
  }

  return MILESTONE_DEFS.map(def => {
    const count = typeCounts[def.eventType] || 0;
    const unlocked = count >= def.threshold;
    return {
      id: def.id,
      title: def.title,
      narrative: def.narrative,
      unlocked,
      unlockedAt: unlocked ? typeFirstDates[def.eventType] : null,
      progress: { current: Math.min(count, def.threshold), target: def.threshold }
    };
  });
}

// Compute craft stats
function computeStats(events, firstSeen) {
  // Learning velocity: avg days from scaffold to first_evidence
  const evidenceDays = [];
  for (const event of events) {
    if (event.type === 'first_evidence') {
      const betKey = `${event.domain}/${event.bet}`;
      const scaffolded = firstSeen[betKey]?.scaffoldedAt;
      if (scaffolded) {
        const days = (new Date(event.timestamp) - new Date(scaffolded)) / (1000 * 60 * 60 * 24);
        evidenceDays.push(days);
      }
    }
  }
  const learningVelocity = {
    averageDays: evidenceDays.length > 0 ? Math.round((evidenceDays.reduce((a, b) => a + b, 0) / evidenceDays.length) * 10) / 10 : null,
    count: evidenceDays.length
  };

  // Decisiveness: avg days from scaffold to kill/commit
  const decisionDays = [];
  for (const event of events) {
    if (event.type === 'bet_killed' || event.type === 'bet_committed') {
      const betKey = `${event.domain}/${event.bet}`;
      const scaffolded = firstSeen[betKey]?.scaffoldedAt;
      if (scaffolded) {
        const days = (new Date(event.timestamp) - new Date(scaffolded)) / (1000 * 60 * 60 * 24);
        decisionDays.push(days);
      }
    }
  }
  const decisiveness = {
    averageDays: decisionDays.length > 0 ? Math.round((decisionDays.reduce((a, b) => a + b, 0) / decisionDays.length) * 10) / 10 : null,
    resolved: decisionDays.length
  };

  // Intellectual honesty: killed vs committed
  const killed = events.filter(e => e.type === 'bet_killed').length;
  const committed = events.filter(e => e.type === 'bet_committed').length;
  const intellectualHonesty = {
    killed,
    committed,
    ratio: (killed + committed) > 0 ? Math.round((killed / (killed + committed)) * 100) / 100 : 0
  };

  // Consistency: longest/current streak of consecutive ISO weeks with activity
  const weekSet = new Set();
  for (const event of events) {
    if (event.type === 'silence_detected') continue;
    const d = new Date(event.timestamp);
    // ISO week: get Thursday of the week, then derive week number
    const jan1 = new Date(d.getFullYear(), 0, 1);
    const dayOfYear = Math.floor((d - jan1) / (1000 * 60 * 60 * 24));
    const weekNum = Math.ceil((dayOfYear + jan1.getDay() + 1) / 7);
    weekSet.add(`${d.getFullYear()}-W${weekNum}`);
  }

  const sortedWeeks = [...weekSet].sort();
  let longestStreak = 0;
  let currentStreak = 0;
  let streak = 1;

  for (let i = 1; i < sortedWeeks.length; i++) {
    const [prevYear, prevWeek] = sortedWeeks[i - 1].split('-W').map(Number);
    const [curYear, curWeek] = sortedWeeks[i].split('-W').map(Number);

    const isConsecutive = (curYear === prevYear && curWeek === prevWeek + 1) ||
      (curYear === prevYear + 1 && prevWeek >= 52 && curWeek === 1);

    if (isConsecutive) {
      streak++;
    } else {
      longestStreak = Math.max(longestStreak, streak);
      streak = 1;
    }
  }
  longestStreak = Math.max(longestStreak, streak);
  currentStreak = streak; // last run is the current streak

  if (sortedWeeks.length === 0) {
    longestStreak = 0;
    currentStreak = 0;
  }

  const consistency = {
    longestStreakWeeks: longestStreak,
    currentStreakWeeks: currentStreak
  };

  // Communication discipline: bets with briefs vs total bets
  const betsWithBriefs = new Set(events.filter(e => e.type === 'brief_published').map(e => `${e.domain}/${e.bet}`));
  const totalBets = new Set(events.filter(e => e.type === 'bet_scaffolded').map(e => `${e.domain}/${e.bet}`));
  const communicationDiscipline = {
    withBriefs: betsWithBriefs.size,
    total: totalBets.size,
    ratio: totalBets.size > 0 ? Math.round((betsWithBriefs.size / totalBets.size) * 100) / 100 : 0
  };

  return {
    learningVelocity,
    decisiveness,
    intellectualHonesty,
    consistency,
    communicationDiscipline
  };
}

async function buildChronicle() {
  if (!WORKSPACE_ROOT) {
    return { events: [], milestones: [], stats: {}, meta: { generatedAt: new Date().toISOString(), cached: false, betCount: 0, error: 'No workspace configured' } };
  }

  // Run git commands in parallel
  const [mainLogResult, statusDiffResult, silenceEvents, reportEvents] = await Promise.all([
    execAsync(
      'git log --all --name-status --format="COMMIT:%H|%aI|%an|%ae|%s" -- "domains/"',
      { cwd: WORKSPACE_ROOT, maxBuffer: 10 * 1024 * 1024 }
    ).catch(() => ({ stdout: '' })),
    execAsync(
      'git log --all -p --format="COMMIT:%H|%aI|%an|%ae|%s" -- "domains/*/*/status.md"',
      { cwd: WORKSPACE_ROOT, maxBuffer: 10 * 1024 * 1024 }
    ).catch(() => ({ stdout: '' })),
    detectSilence(),
    getReportEvents()
  ]);

  // Parse main git log
  const commits = parseGitLog(mainLogResult.stdout);
  const { events: gitEvents, firstSeen } = deriveEvents(commits);

  // Parse status diffs for kill/commit events
  const statusEvents = parseStatusDiffs(statusDiffResult.stdout);

  // Enrich status events with scaffold dates and narratives
  for (const event of statusEvents) {
    const betKey = `${event.domain}/${event.bet}`;
    const scaffoldedAt = firstSeen[betKey]?.scaffoldedAt;
    let days = null;
    if (scaffoldedAt) {
      days = Math.floor((new Date(event.timestamp) - new Date(scaffoldedAt)) / (1000 * 60 * 60 * 24));
    }
    if (event.type === 'bet_killed') {
      event.narrative = NARRATIVES.bet_killed(event.bet, days || '?');
    } else if (event.type === 'bet_committed') {
      event.narrative = NARRATIVES.bet_committed(event.bet, days || '?');
    }
  }

  // Combine all events and sort reverse-chronologically
  const allEvents = [...gitEvents, ...statusEvents, ...silenceEvents, ...reportEvents];

  // Deduplicate by id (take first occurrence)
  const seen = new Set();
  const deduplicated = [];
  for (const event of allEvents) {
    if (!seen.has(event.id)) {
      seen.add(event.id);
      deduplicated.push(event);
    }
  }

  deduplicated.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

  const milestones = computeMilestones(deduplicated);
  const stats = computeStats(deduplicated, firstSeen);
  const betCount = new Set(deduplicated.filter(e => e.type === 'bet_scaffolded').map(e => `${e.domain}/${e.bet}`)).size;

  return {
    events: deduplicated,
    milestones,
    stats,
    _firstSeen: firstSeen,
    meta: {
      generatedAt: new Date().toISOString(),
      cached: false,
      betCount
    }
  };
}

module.exports = function(app, { broadcast, getServerState }) {

  // GET /api/chronicle — full timeline with milestones and stats
  // ?user=jamals — filter to events by this user (matched against git email prefix)
  app.get('/api/chronicle', async (req, res) => {
    try {
      // Check cache (cache stores unfiltered data)
      if (!chronicleCache || (Date.now() - chronicleCacheTime) >= CHRONICLE_CACHE_TTL) {
        chronicleCache = await buildChronicle();
        chronicleCacheTime = Date.now();
      }

      const user = req.query.user || req.headers['x-pm-user'];

      // Collect unique authors for the response
      const authorSet = new Map();
      for (const event of chronicleCache.events) {
        if (event.authorEmail) {
          const prefix = event.authorEmail.split('@')[0].toLowerCase();
          if (!authorSet.has(prefix)) {
            authorSet.set(prefix, { username: prefix, name: event.author, email: event.authorEmail });
          }
        }
      }

      // Filter events by user if specified
      let events = chronicleCache.events;
      if (user) {
        events = events.filter(e =>
          matchesUser(e.authorEmail, e.author, user) ||
          // Always include silence_detected (they have no author)
          e.type === 'silence_detected'
        );
      }

      // Recompute milestones and stats for filtered events
      const milestones = computeMilestones(events);
      const stats = computeStats(events, chronicleCache._firstSeen || {});
      const betCount = new Set(events.filter(e => e.type === 'bet_scaffolded').map(e => `${e.domain}/${e.bet}`)).size;

      res.json({
        events,
        milestones,
        stats,
        authors: [...authorSet.values()],
        meta: {
          generatedAt: chronicleCache.meta.generatedAt,
          cached: true,
          betCount,
          filteredBy: user || null,
          totalEvents: chronicleCache.events.length
        }
      });
    } catch (err) {
      console.error('Chronicle error:', err);
      res.status(500).json({ error: sanitizeError(err) });
    }
  });

  return { invalidateChronicleCache };
};
