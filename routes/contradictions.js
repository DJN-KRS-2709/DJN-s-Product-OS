// Contradiction Detection routes
// LLM-powered scanning of workspace artifacts for contradictions,
// assumption drift, and narrative inconsistencies

const path = require('path');
const fs = require('fs').promises;
const crypto = require('crypto');
const matter = require('gray-matter');
const {
  WORKSPACE_ROOT, OPENAI_BASE_URL, PM_OS_DIR, ensurePmOsDir
} = require('../lib/shared');
const { getOpenAiApiKey } = require('../lib/secrets');
const { sanitizeError } = require('../middleware/security');
const { rateLimiters } = require('../middleware/rateLimit');

const CONTRADICTIONS_FILE = path.join(PM_OS_DIR, 'contradictions.json');

const CONTRADICTION_TYPES = [
  'hard_contradiction',
  'assumption_drift',
  'silent_reversal',
  'metric_inconsistency',
  'stale_commitment',
  'narrative_conflict'
];

const BET_FILES = ['hypothesis.md', 'evidence.md', 'decision_log.md', 'prd.md', 'status.md', 'problem_frame.md'];
const MAX_FILE_CHARS = 3000;

// In-memory scan guard
let scanInProgress = false;

// --- Storage helpers ---

async function loadContradictions() {
  try {
    const content = await fs.readFile(CONTRADICTIONS_FILE, 'utf-8');
    return JSON.parse(content);
  } catch (e) {
    return { contradictions: [], scans: [], lastScanAt: null };
  }
}

async function saveContradictions(data) {
  await ensurePmOsDir();
  await fs.writeFile(CONTRADICTIONS_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

function contentHash(text) {
  return crypto.createHash('md5').update(text.toLowerCase().trim()).digest('hex');
}

// --- Workspace reading helpers ---

async function getAllBets() {
  if (!WORKSPACE_ROOT) return [];

  const domainsPath = path.join(WORKSPACE_ROOT, 'domains');
  let domains;
  try {
    domains = await fs.readdir(domainsPath);
  } catch {
    return [];
  }

  const bets = [];
  for (const domain of domains) {
    const domainPath = path.join(domainsPath, domain);
    try {
      const stat = await fs.stat(domainPath);
      if (!stat.isDirectory()) continue;
    } catch {
      continue;
    }

    // Bets are subdirectories directly under the domain
    let entries;
    try {
      entries = await fs.readdir(domainPath);
    } catch {
      continue;
    }

    for (const entry of entries) {
      const entryPath = path.join(domainPath, entry);
      try {
        const stat = await fs.stat(entryPath);
        if (!stat.isDirectory()) continue;

        // Check if this looks like a bet (has at least one standard file)
        const files = await fs.readdir(entryPath);
        const hasBetFiles = BET_FILES.some(f => files.includes(f));
        if (!hasBetFiles) continue;

        // Read bet files
        const betFiles = {};
        for (const fileName of BET_FILES) {
          try {
            const content = await fs.readFile(path.join(entryPath, fileName), 'utf-8');
            betFiles[fileName] = content.slice(0, MAX_FILE_CHARS);
          } catch {
            // File doesn't exist for this bet
          }
        }

        if (Object.keys(betFiles).length > 0) {
          // Extract owner from status.md
          let owner = null;
          if (betFiles['status.md']) {
            try {
              const parsed = matter(betFiles['status.md']);
              owner = parsed.data.owner ?? betFiles['status.md'].match(/\*\*Owner:\*\*\s*(\S+)/)?.[1] ?? null;
            } catch {
              owner = betFiles['status.md'].match(/\*\*Owner:\*\*\s*(\S+)/)?.[1] ?? null;
            }
          }

          bets.push({
            domain,
            bet: entry,
            files: betFiles,
            path: `domains/${domain}/${entry}`,
            owner
          });
        }
      } catch {
        continue;
      }
    }
  }

  return bets;
}

// --- LLM scan logic ---

function buildBetPrompt(bet) {
  let prompt = `Analyze the following product bet artifacts for internal contradictions, assumption drift, and narrative inconsistencies.\n\n`;
  prompt += `**Domain:** ${bet.domain}\n**Bet:** ${bet.bet}\n\n`;

  for (const [fileName, content] of Object.entries(bet.files)) {
    prompt += `### ${fileName}\n\`\`\`\n${content}\n\`\`\`\n\n`;
  }

  prompt += `Look for these types of issues WITHIN this bet's own documents:
1. **hard_contradiction** - Two statements that directly conflict
2. **assumption_drift** - An assumption stated in one file that is contradicted or outdated in another
3. **silent_reversal** - A decision or direction that appears reversed without acknowledgement
4. **metric_inconsistency** - Success metrics that don't align across documents
5. **stale_commitment** - Commitments or timelines that appear outdated
6. **narrative_conflict** - The overall story told across documents is incoherent

For each issue found, respond with a JSON array. Each item must have:
- "type": one of the types above
- "severity": "high", "medium", or "low"
- "sourceA": { "file": "filename.md", "excerpt": "relevant quote (max 200 chars)" }
- "sourceB": { "file": "filename.md", "excerpt": "relevant quote (max 200 chars)" }
- "explanation": factual, non-accusatory description of the contradiction (max 300 chars)
- "suggestedAction": what to do about it (max 200 chars)

Be factual and matter-of-fact. Do NOT flag stylistic differences or minor wording variations.
Only flag genuine contradictions, drift, or inconsistencies that could mislead decision-making.

If no issues are found, return an empty array: []

Respond with ONLY a valid JSON array, no other text.`;

  return prompt;
}

function buildCrossBetPrompt(bets) {
  let prompt = `Analyze the following product bets for CROSS-BET contradictions. Look for inconsistencies BETWEEN different bets (not within a single bet).\n\n`;

  for (const bet of bets) {
    prompt += `## ${bet.domain} / ${bet.bet}\n`;
    // Include only hypothesis and status for cross-bet analysis to save tokens
    if (bet.files['hypothesis.md']) {
      prompt += `### hypothesis.md\n\`\`\`\n${bet.files['hypothesis.md'].slice(0, 1500)}\n\`\`\`\n`;
    }
    if (bet.files['status.md']) {
      prompt += `### status.md\n\`\`\`\n${bet.files['status.md'].slice(0, 1000)}\n\`\`\`\n`;
    }
    if (bet.files['prd.md']) {
      prompt += `### prd.md\n\`\`\`\n${bet.files['prd.md'].slice(0, 1000)}\n\`\`\`\n`;
    }
    prompt += '\n';
  }

  prompt += `Look for these issues BETWEEN different bets:
1. **hard_contradiction** - Two bets making conflicting claims or assumptions
2. **assumption_drift** - Shared assumptions that diverged between bets
3. **metric_inconsistency** - Bets measuring success in contradictory ways
4. **narrative_conflict** - Bets telling incompatible stories about the same domain

For each issue, respond with a JSON array. Each item must have:
- "type": one of the types above
- "severity": "high", "medium", or "low"
- "sourceA": { "file": "bet-name/filename.md", "excerpt": "relevant quote (max 200 chars)" }
- "sourceB": { "file": "bet-name/filename.md", "excerpt": "relevant quote (max 200 chars)" }
- "explanation": factual, non-accusatory description (max 300 chars)
- "suggestedAction": what to do about it (max 200 chars)
- "crossBet": true

Be factual. Only flag genuine cross-bet contradictions, not minor differences in scope.
If no issues are found, return an empty array: []

Respond with ONLY a valid JSON array, no other text.`;

  return prompt;
}

async function callLLM(systemPrompt, userPrompt, apiKey) {
  const response = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: 'gpt-4o',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ],
      temperature: 0.2,
      max_tokens: 4000
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`OpenAI API error (${response.status}): ${errorText}`);
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content?.trim();
  if (!content) return [];

  // Parse JSON from response, handling potential markdown wrapping
  let jsonStr = content;
  const jsonMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (jsonMatch) {
    jsonStr = jsonMatch[1].trim();
  }

  try {
    const parsed = JSON.parse(jsonStr);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    console.error('Failed to parse LLM response as JSON:', jsonStr.slice(0, 200));
    return [];
  }
}

const SYSTEM_PROMPT = `You are a product management analyst. Your job is to detect contradictions, assumption drift, and narrative inconsistencies in product artifacts. Be factual and non-accusatory. Only flag genuine issues that could mislead decision-making. Respond with valid JSON only.`;

const TYPE_LABELS = {
  hard_contradiction: 'Hard Contradiction',
  assumption_drift: 'Assumption Drift',
  silent_reversal: 'Silent Reversal',
  metric_inconsistency: 'Metric Inconsistency',
  stale_commitment: 'Stale Commitment',
  narrative_conflict: 'Narrative Conflict'
};

module.exports = function(app, { broadcast, actionQueue }) {

  // --- GET /api/contradictions ---
  // Returns contradictions with optional filters + computed stats
  app.get('/api/contradictions', async (req, res) => {
    try {
      const data = await loadContradictions();
      const { status, domain, type, bet } = req.query;

      let filtered = data.contradictions;

      if (status) {
        filtered = filtered.filter(c => c.status === status);
      }
      if (domain) {
        filtered = filtered.filter(c => c.domain === domain);
      }
      if (type) {
        filtered = filtered.filter(c => c.type === type);
      }
      if (bet) {
        filtered = filtered.filter(c => c.bet === bet);
      }

      // Compute stats
      const allActive = data.contradictions.filter(c => c.status === 'active');
      const stats = {
        total: allActive.length,
        bySeverity: {
          high: allActive.filter(c => c.severity === 'high').length,
          medium: allActive.filter(c => c.severity === 'medium').length,
          low: allActive.filter(c => c.severity === 'low').length
        },
        byType: {}
      };
      for (const t of CONTRADICTION_TYPES) {
        const count = allActive.filter(c => c.type === t).length;
        if (count > 0) stats.byType[t] = count;
      }

      res.json({
        contradictions: filtered,
        stats,
        lastScanAt: data.lastScanAt,
        scans: data.scans.slice(-10),
        scanInProgress
      });
    } catch (error) {
      res.status(500).json({ error: sanitizeError(error) });
    }
  });

  // --- GET /api/contradictions/stats ---
  // Lightweight stats-only endpoint for sidebar badge
  app.get('/api/contradictions/stats', async (req, res) => {
    try {
      const data = await loadContradictions();
      const active = data.contradictions.filter(c => c.status === 'active');

      res.json({
        activeCount: active.length,
        highCount: active.filter(c => c.severity === 'high').length,
        lastScanAt: data.lastScanAt,
        scanInProgress
      });
    } catch (error) {
      res.status(500).json({ error: sanitizeError(error) });
    }
  });

  // --- POST /api/contradictions/scan ---
  // Triggers async LLM scan of workspace artifacts
  app.post('/api/contradictions/scan', rateLimiters.aiGeneration, async (req, res) => {
    try {
      if (scanInProgress) {
        return res.status(409).json({ error: 'Scan already in progress' });
      }

      const openaiApiKey = getOpenAiApiKey();
      if (!openaiApiKey) {
        return res.status(503).json({
          error: 'AI features not available',
          details: 'OpenAI API key not configured'
        });
      }

      if (!WORKSPACE_ROOT) {
        return res.status(400).json({ error: 'No workspace configured' });
      }

      scanInProgress = true;
      const scanId = crypto.randomUUID();

      // Return immediately
      res.json({ scanId, message: 'Scan started' });

      // Run scan asynchronously
      runScan(scanId, openaiApiKey).catch(err => {
        console.error('Scan failed:', err);
        scanInProgress = false;
        broadcast('scanError', { scanId, error: err.message });
      });

    } catch (error) {
      scanInProgress = false;
      res.status(500).json({ error: sanitizeError(error) });
    }
  });

  async function runScan(scanId, apiKey) {
    const scanStart = new Date().toISOString();
    let totalFound = 0;

    try {
      const bets = await getAllBets();
      const data = await loadContradictions();

      // Build set of existing content hashes for dedup
      const existingHashes = new Set(
        data.contradictions
          .filter(c => c.status === 'active' || c.status === 'snoozed')
          .map(c => c.contentHash)
          .filter(Boolean)
      );

      broadcast('scanProgress', { scanId, phase: 'reading', betsFound: bets.length });

      // Scan each bet individually
      for (let i = 0; i < bets.length; i++) {
        const bet = bets[i];
        broadcast('scanProgress', {
          scanId,
          phase: 'analyzing',
          current: i + 1,
          total: bets.length,
          bet: `${bet.domain}/${bet.bet}`
        });

        try {
          const prompt = buildBetPrompt(bet);
          const results = await callLLM(SYSTEM_PROMPT, prompt, apiKey);

          for (const item of results) {
            if (!CONTRADICTION_TYPES.includes(item.type)) continue;

            const hashInput = `${bet.domain}|${bet.bet}|${item.type}|${item.explanation}`;
            const hash = contentHash(hashInput);

            if (existingHashes.has(hash)) continue;
            existingHashes.add(hash);

            const contradiction = {
              id: crypto.randomUUID(),
              type: item.type,
              severity: ['high', 'medium', 'low'].includes(item.severity) ? item.severity : 'medium',
              status: 'active',
              domain: bet.domain,
              bet: bet.bet,
              owner: bet.owner,
              sourceA: {
                file: `${bet.path}/${item.sourceA?.file || ''}`,
                excerpt: (item.sourceA?.excerpt || '').slice(0, 200)
              },
              sourceB: {
                file: `${bet.path}/${item.sourceB?.file || ''}`,
                excerpt: (item.sourceB?.excerpt || '').slice(0, 200)
              },
              explanation: (item.explanation || '').slice(0, 300),
              suggestedAction: (item.suggestedAction || '').slice(0, 200),
              contentHash: hash,
              detectedAt: new Date().toISOString(),
              scanId
            };

            data.contradictions.push(contradiction);
            totalFound++;

            broadcast('contradictionFound', {
              scanId,
              contradiction
            });
          }
        } catch (err) {
          console.error(`Scan error for ${bet.domain}/${bet.bet}:`, err.message);
        }
      }

      // Cross-bet analysis (only if we have 2+ bets)
      if (bets.length >= 2) {
        broadcast('scanProgress', {
          scanId,
          phase: 'cross-bet',
          total: bets.length
        });

        try {
          const prompt = buildCrossBetPrompt(bets);
          const results = await callLLM(SYSTEM_PROMPT, prompt, apiKey);

          for (const item of results) {
            if (!CONTRADICTION_TYPES.includes(item.type)) continue;

            const hashInput = `cross|${item.type}|${item.explanation}`;
            const hash = contentHash(hashInput);

            if (existingHashes.has(hash)) continue;
            existingHashes.add(hash);

            const contradiction = {
              id: crypto.randomUUID(),
              type: item.type,
              severity: ['high', 'medium', 'low'].includes(item.severity) ? item.severity : 'medium',
              status: 'active',
              domain: 'cross-bet',
              bet: null,
              sourceA: {
                file: item.sourceA?.file || '',
                excerpt: (item.sourceA?.excerpt || '').slice(0, 200)
              },
              sourceB: {
                file: item.sourceB?.file || '',
                excerpt: (item.sourceB?.excerpt || '').slice(0, 200)
              },
              explanation: (item.explanation || '').slice(0, 300),
              suggestedAction: (item.suggestedAction || '').slice(0, 200),
              crossBet: true,
              contentHash: hash,
              detectedAt: new Date().toISOString(),
              scanId
            };

            data.contradictions.push(contradiction);
            totalFound++;

            broadcast('contradictionFound', {
              scanId,
              contradiction
            });
          }
        } catch (err) {
          console.error('Cross-bet scan error:', err.message);
        }
      }

      // Record scan
      const scan = {
        id: scanId,
        startedAt: scanStart,
        completedAt: new Date().toISOString(),
        betsScanned: bets.length,
        contradictionsFound: totalFound,
        trigger: 'manual'
      };
      data.scans.push(scan);
      data.lastScanAt = scan.completedAt;

      // Keep only last 50 scans
      if (data.scans.length > 50) {
        data.scans = data.scans.slice(-50);
      }

      await saveContradictions(data);

      // Enqueue new contradictions into the inbox (action queue)
      if (actionQueue && totalFound > 0) {
        const newContradictions = data.contradictions.filter(c => c.scanId === scanId);
        const inboxActions = newContradictions.map(c => ({
          type: 'notification',
          title: `${TYPE_LABELS[c.type] || c.type}: ${c.crossBet ? 'Cross-bet' : `${c.domain}/${c.bet}`}`,
          description: c.explanation,
          source: 'trigger:contradiction_scan',
          user: c.owner || null,
          priority: c.severity === 'high' ? 'high' : 'normal',
          payload: {
            contradictionId: c.id,
            content: `**${TYPE_LABELS[c.type]}** (${c.severity})\n\n${c.explanation}\n\n**Source A** (${c.sourceA?.file?.split('/').pop()}):\n> ${c.sourceA?.excerpt}\n\n**Source B** (${c.sourceB?.file?.split('/').pop()}):\n> ${c.sourceB?.excerpt}${c.suggestedAction ? `\n\n**Suggested:** ${c.suggestedAction}` : ''}`
          },
          context: {
            contradictionType: c.type,
            severity: c.severity,
            domain: c.domain,
            bet: c.bet,
            viewUrl: '/contradictions'
          }
        }));

        try {
          const today = new Date().toISOString().split('T')[0];
          await actionQueue.enqueueBatch(inboxActions, `Contradiction Scan (${today})`);
        } catch (err) {
          console.error('Failed to enqueue contradictions to inbox:', err.message);
        }
      }

      broadcast('scanComplete', {
        scanId,
        betsScanned: bets.length,
        contradictionsFound: totalFound,
        completedAt: scan.completedAt
      });

    } finally {
      scanInProgress = false;
    }
  }

  // --- PATCH /api/contradictions/:id ---
  // Update status: resolve, dismiss, snooze
  app.patch('/api/contradictions/:id', async (req, res) => {
    try {
      const { id } = req.params;
      const { action, note, days } = req.body;

      if (!['resolve', 'dismiss', 'snooze'].includes(action)) {
        return res.status(400).json({ error: 'Invalid action. Must be resolve, dismiss, or snooze.' });
      }

      const data = await loadContradictions();
      const contradiction = data.contradictions.find(c => c.id === id);

      if (!contradiction) {
        return res.status(404).json({ error: 'Contradiction not found' });
      }

      switch (action) {
        case 'resolve':
          contradiction.status = 'resolved';
          contradiction.resolvedAt = new Date().toISOString();
          contradiction.resolutionNote = note || '';
          break;
        case 'dismiss':
          contradiction.status = 'dismissed';
          contradiction.dismissedAt = new Date().toISOString();
          break;
        case 'snooze':
          contradiction.status = 'snoozed';
          contradiction.snoozedUntil = new Date(Date.now() + (days || 7) * 86400000).toISOString();
          break;
      }

      await saveContradictions(data);

      // Unsnooze check: reactivate snoozed items past their date
      const now = new Date();
      for (const c of data.contradictions) {
        if (c.status === 'snoozed' && c.snoozedUntil && new Date(c.snoozedUntil) <= now) {
          c.status = 'active';
          delete c.snoozedUntil;
        }
      }
      await saveContradictions(data);

      broadcast('contradictionUpdate', { id, action });

      res.json({ success: true, contradiction });
    } catch (error) {
      res.status(500).json({ error: sanitizeError(error) });
    }
  });
};
