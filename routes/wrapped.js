const { exec } = require('child_process');
const path = require('path');
const fs = require('fs').promises;
const {
  WORKSPACE_ROOT,
  loadSentMessages,
  ANALYTICS_EVENTS_FILE
} = require('../lib/shared');

// Run a git command in the workspace and return stdout
function gitLog(args) {
  return new Promise((resolve, reject) => {
    if (!WORKSPACE_ROOT) return resolve('');
    exec(`git log ${args}`, { cwd: WORKSPACE_ROOT, maxBuffer: 10 * 1024 * 1024 }, (err, stdout) => {
      if (err) return resolve(''); // git errors are non-fatal
      resolve(stdout.trim());
    });
  });
}

// Get changed file paths for commits touching a specific file pattern
function gitFileChanges(from, to, pathPattern) {
  return new Promise((resolve) => {
    if (!WORKSPACE_ROOT) return resolve([]);
    // --name-only with empty format gives just file paths per commit
    exec(
      `git log --after="${from}" --before="${to}T23:59:59" --name-only --format="" -- "${pathPattern}"`,
      { cwd: WORKSPACE_ROOT, maxBuffer: 10 * 1024 * 1024 },
      (err, stdout) => {
        if (err) return resolve([]);
        const files = stdout.trim().split('\n').filter(Boolean);
        resolve(files);
      }
    );
  });
}

// Parse git log output with pipe-delimited format
function parseGitLog(output) {
  if (!output) return [];
  return output.split('\n').filter(Boolean).map(line => {
    const [hash, date, ...subjectParts] = line.split('|');
    return { hash, date, subject: subjectParts.join('|') };
  });
}

// Count commits per day for heatmap / trends
function commitsPerDay(commits) {
  const counts = {};
  for (const c of commits) {
    const day = c.date ? c.date.slice(0, 10) : null;
    if (day) counts[day] = (counts[day] || 0) + 1;
  }
  return Object.entries(counts)
    .map(([date, count]) => ({ date, count }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

// Count commits per ISO week for bar chart
function commitsPerWeek(commits) {
  const counts = {};
  for (const c of commits) {
    if (!c.date) continue;
    const d = new Date(c.date);
    // Get ISO week start (Monday)
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1);
    const monday = new Date(d);
    monday.setDate(diff);
    const weekKey = monday.toISOString().slice(0, 10);
    counts[weekKey] = (counts[weekKey] || 0) + 1;
  }
  return Object.entries(counts)
    .map(([week, count]) => ({ week, count }))
    .sort((a, b) => a.week.localeCompare(b.week));
}

// Scan domains directory to get current bet structure
async function scanBetStructure() {
  if (!WORKSPACE_ROOT) return { domains: 0, bets: 0, betNames: [] };
  const domainsDir = path.join(WORKSPACE_ROOT, 'domains');
  try {
    const domains = await fs.readdir(domainsDir);
    let bets = 0;
    const betNames = [];
    for (const domain of domains) {
      const domainPath = path.join(domainsDir, domain);
      const stat = await fs.stat(domainPath);
      if (!stat.isDirectory()) continue;
      const entries = await fs.readdir(domainPath);
      for (const entry of entries) {
        const entryPath = path.join(domainPath, entry);
        const entryStat = await fs.stat(entryPath);
        if (!entryStat.isDirectory()) continue;
        // Check if it has bet files (status.md or hypothesis.md)
        try {
          await fs.access(path.join(entryPath, 'status.md'));
          bets++;
          betNames.push(`${domain}/${entry}`);
        } catch {
          try {
            await fs.access(path.join(entryPath, 'hypothesis.md'));
            bets++;
            betNames.push(`${domain}/${entry}`);
          } catch {
            // Not a bet directory
          }
        }
      }
    }
    return { domains: domains.filter(d => !d.startsWith('.')).length, bets, betNames };
  } catch {
    return { domains: 0, bets: 0, betNames: [] };
  }
}

// Load analytics events from local JSON
async function loadAnalyticsEvents(from, to) {
  try {
    const content = await fs.readFile(ANALYTICS_EVENTS_FILE, 'utf-8');
    const data = JSON.parse(content);
    const fromTs = new Date(from).getTime();
    const toTs = new Date(to + 'T23:59:59').getTime();
    const events = (data.events || []).filter(e => e.timestamp >= fromTs && e.timestamp <= toTs);

    const pageViews = events.filter(e => e.type === 'page_view').length;
    const sessions = events.filter(e => e.type === 'session' && e.action === 'start').length;
    const activeDays = new Set(events.map(e => e.date)).size;

    // Top pages
    const pageCounts = {};
    events.filter(e => e.type === 'page_view').forEach(e => {
      const page = e.target || 'unknown';
      pageCounts[page] = (pageCounts[page] || 0) + 1;
    });
    const topPages = Object.entries(pageCounts)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 5)
      .map(([page, count]) => ({ page, count }));

    return { pageViews, sessions, activeDays, topPages };
  } catch {
    return { pageViews: 0, sessions: 0, activeDays: 0, topPages: [] };
  }
}

// Load sent messages in the period
async function loadMessages(from, to) {
  try {
    const data = await loadSentMessages();
    const fromTs = new Date(from).getTime();
    const toTs = new Date(to + 'T23:59:59').getTime();
    const messages = (data.messages || []).filter(m => {
      const ts = new Date(m.timestamp || m.sentAt || 0).getTime();
      return ts >= fromTs && ts <= toTs;
    });

    // Count by type
    const byType = {};
    messages.forEach(m => {
      const type = m.type || 'unknown';
      byType[type] = (byType[type] || 0) + 1;
    });

    return { total: messages.length, byType };
  } catch {
    return { total: 0, byType: {} };
  }
}

// Generate deterministic pattern insights from aggregated data
function generatePatterns(data) {
  const patterns = [];
  const { commits, betsScaffolded, betsKilled, fileEdits, messages, analytics } = data;

  // Kill rate
  if (betsScaffolded > 0) {
    const killRate = betsKilled / betsScaffolded;
    if (killRate >= 0.3) {
      patterns.push({
        text: `You killed ${betsKilled} out of ${betsScaffolded} bets scaffolded — a ${Math.round(killRate * 100)}% filter rate. Strong discipline in separating signal from noise.`,
        tone: 'green'
      });
    } else if (betsKilled === 0) {
      patterns.push({
        text: `You scaffolded ${betsScaffolded} bets and kept them all alive. Full conviction across the board.`,
        tone: 'green'
      });
    }
  }

  // Active days
  if (commits.length > 0) {
    const commitDays = new Set(commits.map(c => c.date?.slice(0, 10)).filter(Boolean));
    const from = new Date(commits[commits.length - 1].date);
    const to = new Date(commits[0].date);
    let workdays = 0;
    const d = new Date(from);
    while (d <= to) {
      const day = d.getDay();
      if (day !== 0 && day !== 6) workdays++;
      d.setDate(d.getDate() + 1);
    }
    const activePct = workdays > 0 ? Math.round((commitDays.size / workdays) * 100) : 0;
    if (activePct >= 80) {
      patterns.push({
        text: `Active on ${commitDays.size} out of ${workdays} workdays — ${activePct}% coverage. Consistent momentum.`,
        tone: 'green'
      });
    } else if (activePct >= 50) {
      patterns.push({
        text: `Active on ${commitDays.size} out of ${workdays} workdays. The quiet days are great for deep thinking.`,
        tone: 'green'
      });
    }
  }

  // Communication
  const totalCommits = commits.length;
  const totalMessages = messages.total;
  if (totalCommits > 0 && totalMessages === 0) {
    patterns.push({
      text: `${totalCommits} commits shipped. You've been heads-down building — your next update will have a lot to share.`,
      tone: 'green'
    });
  } else if (totalCommits > 0 && totalMessages > 0) {
    const ratio = (totalMessages / totalCommits).toFixed(1);
    patterns.push({
      text: `${totalMessages} updates sent across ${totalCommits} commits — a ${ratio}:1 comms-to-commit ratio. Building and sharing in tandem.`,
      tone: 'green'
    });
  }

  // Evidence-to-decision ratio
  const evidenceEdits = fileEdits.evidence || 0;
  const decisionEdits = fileEdits.decision_log || 0;
  if (evidenceEdits > 0 && decisionEdits > 0) {
    const ratio = (evidenceEdits / decisionEdits).toFixed(1);
    patterns.push({
      text: `${evidenceEdits} evidence updates backing ${decisionEdits} decisions — a ${ratio}:1 evidence-to-decision ratio. Data-driven choices.`,
      tone: 'green'
    });
  } else if (decisionEdits > 0 && evidenceEdits === 0) {
    patterns.push({
      text: `${decisionEdits} decisions logged. Adding evidence alongside them will make each one even stronger.`,
      tone: 'green'
    });
  }

  // Busiest day
  const daily = commitsPerDay(commits);
  if (daily.length > 1) {
    const busiest = daily.reduce((a, b) => a.count > b.count ? a : b);
    patterns.push({
      text: `Peak output day: ${busiest.date} with ${busiest.count} commits. That's when things clicked.`,
      tone: 'green'
    });
  }

  return patterns;
}

// Detect highlight superlatives from git data
function detectHighlights(data) {
  const highlights = [];
  const { commits, betsScaffolded, betsKilled, fileEdits } = data;

  // Busiest day
  const daily = commitsPerDay(commits);
  if (daily.length > 0) {
    const busiest = daily.reduce((a, b) => a.count > b.count ? a : b);
    highlights.push({
      icon: 'Flame',
      label: 'Busiest Day',
      value: busiest.date,
      detail: `${busiest.count} commits`
    });
  }

  // Most-edited hypothesis
  if (fileEdits.hypothesisByBet) {
    const entries = Object.entries(fileEdits.hypothesisByBet);
    if (entries.length > 0) {
      const [bet, count] = entries.sort(([, a], [, b]) => b - a)[0];
      highlights.push({
        icon: 'FlaskConical',
        label: 'Most-Revised Hypothesis',
        value: bet.split('/').pop(),
        detail: `${count} edits`
      });
    }
  }

  // Longest active streak
  if (daily.length > 1) {
    let maxStreak = 1, currentStreak = 1, streakStart = daily[0].date;
    let bestStart = daily[0].date, bestEnd = daily[0].date;
    for (let i = 1; i < daily.length; i++) {
      const prev = new Date(daily[i - 1].date);
      const curr = new Date(daily[i].date);
      const diffDays = (curr - prev) / (1000 * 60 * 60 * 24);
      if (diffDays <= 1) {
        currentStreak++;
      } else {
        if (currentStreak > maxStreak) {
          maxStreak = currentStreak;
          bestStart = streakStart;
          bestEnd = daily[i - 1].date;
        }
        currentStreak = 1;
        streakStart = daily[i].date;
      }
    }
    if (currentStreak > maxStreak) {
      maxStreak = currentStreak;
      bestStart = streakStart;
      bestEnd = daily[daily.length - 1].date;
    }
    if (maxStreak > 1) {
      highlights.push({
        icon: 'Zap',
        label: 'Longest Streak',
        value: `${maxStreak} days`,
        detail: `${bestStart} → ${bestEnd}`
      });
    }
  }

  // Total bets scaffolded
  if (betsScaffolded > 0) {
    highlights.push({
      icon: 'Lightbulb',
      label: 'Bets Scaffolded',
      value: String(betsScaffolded),
      detail: betsKilled > 0 ? `${betsKilled} killed` : 'none killed yet'
    });
  }

  // Most-edited file type
  const editEntries = Object.entries(fileEdits)
    .filter(([k, v]) => !k.endsWith('ByBet') && k !== 'total' && v > 0)
    .sort(([, a], [, b]) => b - a);
  if (editEntries.length > 0) {
    const [fileType, count] = editEntries[0];
    highlights.push({
      icon: 'FileEdit',
      label: 'Most-Edited File Type',
      value: fileType.replace(/_/g, ' ') + '.md',
      detail: `${count} edits`
    });
  }

  return highlights;
}

function registerRoutes(app) {

  app.get('/api/wrapped', async (req, res) => {
    try {
      const from = req.query.from || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const to = req.query.to || new Date().toISOString().slice(0, 10);

      // Aggregate data from all sources in parallel
      const [
        allCommitsRaw,
        betsScaffoldedRaw,
        betsKilledRaw,
        hypothesisEditsRaw,
        evidenceEditsRaw,
        decisionEditsRaw,
        prdEditsRaw,
        analyticsData,
        messagesData,
        betStructure
      ] = await Promise.all([
        // All commits in period
        gitLog(`--after="${from}" --before="${to}T23:59:59" --format="%H|%aI|%s" --no-merges`),
        // Bets scaffolded (status.md added)
        gitLog(`--after="${from}" --before="${to}T23:59:59" --diff-filter=A --format="%H|%aI|%s" -- "domains/*/*/status.md" "domains/*/*/*/status.md"`),
        // Bets killed (status.md deleted or content changed to killed)
        gitLog(`--after="${from}" --before="${to}T23:59:59" --format="%H|%aI|%s" --all -S "killed" -- "domains/*/*/status.md" "domains/*/*/*/status.md"`),
        // Hypothesis edits (commit count)
        gitLog(`--after="${from}" --before="${to}T23:59:59" --format="%H|%aI|%s" -- "domains/*/*/hypothesis.md" "domains/*/*/*/hypothesis.md"`),
        // Evidence edits
        gitLog(`--after="${from}" --before="${to}T23:59:59" --format="%H|%aI|%s" -- "domains/*/*/evidence.md" "domains/*/*/*/evidence.md"`),
        // Decision log edits
        gitLog(`--after="${from}" --before="${to}T23:59:59" --format="%H|%aI|%s" -- "domains/*/*/decision_log.md" "domains/*/*/*/decision_log.md"`),
        // PRD edits
        gitLog(`--after="${from}" --before="${to}T23:59:59" --format="%H|%aI|%s" -- "domains/*/*/prd.md" "domains/*/*/*/prd.md"`),
        // Analytics events
        loadAnalyticsEvents(from, to),
        // Sent messages
        loadMessages(from, to),
        // Current bet structure
        scanBetStructure()
      ]);

      const commits = parseGitLog(allCommitsRaw);
      const betsScaffolded = parseGitLog(betsScaffoldedRaw).length;
      const betsKilled = parseGitLog(betsKilledRaw).length;

      // Count file edits by type, and track hypothesis edits per bet
      const hypothesisCommits = parseGitLog(hypothesisEditsRaw);

      // Get actual file paths to determine which bets had hypothesis edits
      // Paths can be domains/X/bet/hypothesis.md or domains/X/01_active_bets/bet/hypothesis.md
      const [hypoFiles2, hypoFiles3] = await Promise.all([
        gitFileChanges(from, to, 'domains/*/*/hypothesis.md'),
        gitFileChanges(from, to, 'domains/*/*/*/hypothesis.md'),
      ]);
      const hypothesisByBet = {};
      for (const filePath of [...hypoFiles2, ...hypoFiles3]) {
        // Extract the bet folder name (the directory directly containing hypothesis.md)
        const parts = filePath.replace(/\/hypothesis\.md$/, '').split('/');
        const betName = parts[parts.length - 1];
        if (betName && betName !== 'domains') {
          hypothesisByBet[betName] = (hypothesisByBet[betName] || 0) + 1;
        }
      }

      const fileEdits = {
        hypothesis: hypothesisCommits.length,
        evidence: parseGitLog(evidenceEditsRaw).length,
        decision_log: parseGitLog(decisionEditsRaw).length,
        prd: parseGitLog(prdEditsRaw).length,
        total: hypothesisCommits.length + parseGitLog(evidenceEditsRaw).length +
               parseGitLog(decisionEditsRaw).length + parseGitLog(prdEditsRaw).length,
        hypothesisByBet
      };

      const aggregated = {
        commits,
        betsScaffolded,
        betsKilled,
        fileEdits,
        messages: messagesData,
        analytics: analyticsData
      };

      // Build response
      const numbers = {
        totalCommits: commits.length,
        betsScaffolded,
        betsKilled,
        fileEdits: fileEdits.total,
        hypothesisEdits: fileEdits.hypothesis,
        evidenceEdits: fileEdits.evidence,
        decisionEdits: fileEdits.decision_log,
        prdEdits: fileEdits.prd,
        messagesSent: messagesData.total,
        messagesByType: messagesData.byType,
        pageViews: analyticsData.pageViews,
        sessions: analyticsData.sessions,
        activeDays: analyticsData.activeDays,
        topPages: analyticsData.topPages,
        currentDomains: betStructure.domains,
        currentBets: betStructure.bets
      };

      const patterns = generatePatterns(aggregated);
      const highlights = detectHighlights(aggregated);

      const trends = {
        daily: commitsPerDay(commits),
        weekly: commitsPerWeek(commits)
      };

      res.json({
        period: { from, to },
        numbers,
        patterns,
        highlights,
        trends
      });
    } catch (e) {
      console.error('Error generating wrapped data:', e);
      res.status(500).json({ error: e.message });
    }
  });
}

module.exports = { registerRoutes };
