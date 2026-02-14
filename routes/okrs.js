// OKR and Bets Configuration routes
// Extracted from server.js

const path = require('path');
const fs = require('fs').promises;
const {
  WORKSPACE_ROOT, PM_OS_DIR,
  scheduleCommitAndPush
} = require('../lib/shared');
const { requireAuth, sanitizeError } = require('../middleware/security');
const { rateLimiters } = require('../middleware/rateLimit');

module.exports = function(app) {

  // ============================================
  // OKRs Persistence API (workspace-backed)
  // ============================================

  const OKRS_FILE = WORKSPACE_ROOT ? path.join(WORKSPACE_ROOT, 'okrs.json') : null;

  console.log(`OKRs file path: ${OKRS_FILE}`);

  // Load OKRs from workspace
  async function loadOKRs() {
    if (!OKRS_FILE) {
      console.warn('OKRS_FILE path not configured');
      return [];
    }

    try {
      const content = await fs.readFile(OKRS_FILE, 'utf-8');
      const okrs = JSON.parse(content);

      // Migrate old data: ensure all KRs have new fields
      return okrs.map(okr => ({
        ...okr,
        keyResults: (okr.keyResults || []).map(kr => ({
          ...kr,
          linkedBets: kr.linkedBets || [],
          proxyMetrics: kr.proxyMetrics || [],
          updatedAt: kr.updatedAt || okr.startDate || new Date().toISOString(),
          updatedBy: kr.updatedBy || okr.ownerEmail || 'unknown'
        }))
      }));
    } catch (err) {
      if (err.code === 'ENOENT') {
        // File doesn't exist yet, return empty array
        return [];
      }
      console.error('Error loading OKRs:', err.message);
      return [];
    }
  }

  // Save OKRs to workspace
  async function saveOKRs(okrs) {
    if (!OKRS_FILE) {
      console.warn('OKRS_FILE path not configured, skipping save');
      return;
    }

    try {
      console.log(`Saving ${okrs.length} OKRs to ${OKRS_FILE}`);
      await fs.writeFile(OKRS_FILE, JSON.stringify(okrs, null, 2), 'utf-8');
      console.log(`✅ Saved ${okrs.length} OKRs successfully`);
      scheduleCommitAndPush(); // Auto-commit to workspace repo
    } catch (err) {
      console.error('Error saving OKRs:', err.message);
    }
  }

  // Get all OKRs
  app.get('/api/okrs', async (req, res) => {
    try {
      const okrs = await loadOKRs();
      res.json({ okrs });
    } catch (err) {
      console.error('Error fetching OKRs:', err.message);
      res.status(500).json({ error: sanitizeError(err) });
    }
  });

  // Create new OKR
  app.post('/api/okrs', requireAuth, rateLimiters.fileOps, async (req, res) => {
    try {
      const { title, description, period, owner, ownerEmail, domain, status } = req.body;

      if (!title) {
        return res.status(400).json({ error: 'Title is required' });
      }

      const okrs = await loadOKRs();
      const newOKR = {
        id: `okr-${Date.now()}`,
        title,
        description: description || '',
        period: period || 'Q1 2026',
        owner: owner || 'unassigned',
        ownerEmail: ownerEmail || '',
        domain: domain || '',
        status: status || 'active',
        progress: 0,
        confidence: 'on-track',
        startDate: new Date().toISOString().split('T')[0],
        dueDate: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
        linkedBets: [],
        keyResults: []
      };

      okrs.push(newOKR);
      await saveOKRs(okrs);

      res.status(201).json(newOKR);
    } catch (err) {
      console.error('Error creating OKR:', err.message);
      res.status(500).json({ error: sanitizeError(err) });
    }
  });

  // Get single OKR
  app.get('/api/okrs/:okrId', async (req, res) => {
    try {
      const okrs = await loadOKRs();
      const okr = okrs.find(o => o.id === req.params.okrId);

      if (!okr) {
        return res.status(404).json({ error: 'OKR not found' });
      }

      res.json(okr);
    } catch (err) {
      console.error('Error fetching OKR:', err.message);
      res.status(500).json({ error: sanitizeError(err) });
    }
  });

  // Update OKR
  app.put('/api/okrs/:okrId', requireAuth, rateLimiters.fileOps, async (req, res) => {
    try {
      const okrs = await loadOKRs();
      const index = okrs.findIndex(o => o.id === req.params.okrId);

      if (index === -1) {
        return res.status(404).json({ error: 'OKR not found' });
      }

      okrs[index] = { ...okrs[index], ...req.body, id: req.params.okrId };
      await saveOKRs(okrs);

      res.json(okrs[index]);
    } catch (err) {
      console.error('Error updating OKR:', err.message);
      res.status(500).json({ error: sanitizeError(err) });
    }
  });

  // Delete OKR
  app.delete('/api/okrs/:okrId', requireAuth, rateLimiters.fileOps, async (req, res) => {
    try {
      const okrs = await loadOKRs();
      const filtered = okrs.filter(o => o.id !== req.params.okrId);

      if (filtered.length === okrs.length) {
        return res.status(404).json({ error: 'OKR not found' });
      }

      await saveOKRs(filtered);
      res.json({ success: true });
    } catch (err) {
      console.error('Error deleting OKR:', err.message);
      res.status(500).json({ error: sanitizeError(err) });
    }
  });

  // Add or update key result
  app.patch('/api/okrs/:okrId/keyResults', requireAuth, rateLimiters.fileOps, async (req, res) => {
    try {
      const { keyResult } = req.body;

      if (!keyResult) {
        return res.status(400).json({ error: 'Key result is required' });
      }

      // Title is required only for new KRs
      if (!keyResult.id && !keyResult.title) {
        return res.status(400).json({ error: 'Key result title is required' });
      }

      const user = req.user || 'unknown';
      const okrs = await loadOKRs();
      const okr = okrs.find(o => o.id === req.params.okrId);

      if (!okr) {
        return res.status(404).json({ error: 'OKR not found' });
      }

      if (keyResult.id) {
        // Update existing key result
        const krIndex = okr.keyResults.findIndex(kr => kr.id === keyResult.id);
        if (krIndex === -1) {
          return res.status(404).json({ error: 'Key result not found' });
        }

        const existingKR = okr.keyResults[krIndex];

        // Check if current value changed
        const currentChanged = keyResult.current !== undefined &&
                              keyResult.current !== existingKR.current;

        // Update KR with new fields
        const updatedKR = {
          ...existingKR,
          ...keyResult,
          linkedBets: keyResult.linkedBets !== undefined ? keyResult.linkedBets : (existingKR.linkedBets || []),
          proxyMetrics: keyResult.proxyMetrics !== undefined ? keyResult.proxyMetrics : (existingKR.proxyMetrics || []),
          updatedAt: new Date().toISOString(),
          updatedBy: user
        };

        // Append to history if current value changed
        if (currentChanged) {
          const now = new Date();
          const currentWeek = `W${Math.ceil(now.getDate() / 7)}`;
          updatedKR.history = [
            ...(existingKR.history || []),
            { week: currentWeek, value: updatedKR.current }
          ];
        }

        // Recalculate progress
        if (updatedKR.target && updatedKR.target > 0) {
          updatedKR.progress = Math.min(100, (updatedKR.current / updatedKR.target) * 100);
        } else {
          updatedKR.progress = 0;
        }

        okr.keyResults[krIndex] = updatedKR;
      } else {
        // Add new key result
        const newKR = {
          id: `kr-${req.params.okrId}-${okr.keyResults.length + 1}`,
          ...keyResult,
          linkedBets: keyResult.linkedBets || [],
          proxyMetrics: keyResult.proxyMetrics || [],
          updatedAt: new Date().toISOString(),
          updatedBy: user,
          history: keyResult.history || [{ week: 'W1', value: keyResult.current || 0 }]
        };
        okr.keyResults.push(newKR);
      }

      // Recalculate OKR overall progress
      if (okr.keyResults.length > 0) {
        okr.progress = Math.round(
          okr.keyResults.reduce((sum, kr) => sum + (kr.progress || 0), 0) / okr.keyResults.length
        );
      }

      await saveOKRs(okrs);
      res.json({ okr });
    } catch (err) {
      console.error('Error updating key result:', err.message);
      res.status(500).json({ error: sanitizeError(err) });
    }
  });

  // Delete key result
  app.delete('/api/okrs/:okrId/keyResults/:krId', requireAuth, rateLimiters.fileOps, async (req, res) => {
    try {
      const { okrId, krId } = req.params;

      const okrs = await loadOKRs();
      const okr = okrs.find(o => o.id === okrId);

      if (!okr) {
        return res.status(404).json({ error: 'OKR not found' });
      }

      const krIndex = okr.keyResults.findIndex(kr => kr.id === krId);
      if (krIndex === -1) {
        return res.status(404).json({ error: 'Key result not found' });
      }

      // Remove the KR
      okr.keyResults.splice(krIndex, 1);

      // Recalculate OKR overall progress
      if (okr.keyResults.length > 0) {
        okr.progress = Math.round(
          okr.keyResults.reduce((sum, kr) => sum + (kr.progress || 0), 0) / okr.keyResults.length
        );
      } else {
        okr.progress = 0;
      }

      await saveOKRs(okrs);
      res.json({ okr });
    } catch (err) {
      console.error('Error deleting key result:', err.message);
      res.status(500).json({ error: sanitizeError(err) });
    }
  });

  // ============================================
  // Bets Configuration API (bet proxy metrics)
  // ============================================

  const BETS_CONFIG_FILE = path.join(PM_OS_DIR, 'bets_config.json');

  // Load bets configuration
  async function loadBetsConfig() {
    try {
      const content = await fs.readFile(BETS_CONFIG_FILE, 'utf-8');
      const config = JSON.parse(content);
      return config.bets || {};
    } catch (err) {
      if (err.code === 'ENOENT') {
        // File doesn't exist, return empty config
        return {};
      }
      console.error('Error loading bets config:', err.message);
      return {};
    }
  }

  // Save bets configuration
  async function saveBetsConfig(betsConfig) {
    try {
      const config = { bets: betsConfig };
      await fs.writeFile(BETS_CONFIG_FILE, JSON.stringify(config, null, 2), 'utf-8');
      console.log('✅ Saved bets configuration successfully');
    } catch (err) {
      console.error('Error saving bets config:', err.message);
    }
  }

  // GET /api/bets/config - Get all bets configuration
  app.get('/api/bets/config', async (req, res) => {
    try {
      const betsConfig = await loadBetsConfig();
      res.json({ bets: betsConfig });
    } catch (err) {
      console.error('Error fetching bets config:', err.message);
      res.status(500).json({ error: sanitizeError(err) });
    }
  });

  // PATCH /api/bets/:betName/config - Update bet configuration (proxy metrics)
  app.patch('/api/bets/:betName/config', requireAuth, rateLimiters.fileOps, async (req, res) => {
    try {
      const { betName } = req.params;
      const { proxyMetrics } = req.body;

      if (!betName) {
        return res.status(400).json({ error: 'Bet name is required' });
      }

      const betsConfig = await loadBetsConfig();

      // Ensure bet config exists
      if (!betsConfig[betName]) {
        betsConfig[betName] = {};
      }

      // Update proxy metrics
      if (proxyMetrics !== undefined) {
        // Filter out null/invalid entries
        betsConfig[betName].proxyMetrics = (proxyMetrics || []).filter(pm =>
          pm && pm.metricId && typeof pm.conversionFactor === 'number'
        );
      }

      await saveBetsConfig(betsConfig);

      res.json({
        betName,
        config: betsConfig[betName]
      });
    } catch (err) {
      console.error('Error updating bet config:', err.message);
      res.status(500).json({ error: sanitizeError(err) });
    }
  });

  // GET /api/bet-metrics - Get metrics for all bets (mapped by bet path)
  app.get('/api/bet-metrics', async (req, res) => {
    try {
      const betsConfig = await loadBetsConfig();

      // Create a reverse mapping from bet name to bet path
      const betNameToPath = {};
      try {
        const domainsPath = path.join(WORKSPACE_ROOT, 'domains');
        const domains = await fs.readdir(domainsPath);

        for (const domain of domains) {
          const domainPath = path.join(domainsPath, domain);
          const stat = await fs.stat(domainPath);
          if (!stat.isDirectory()) continue;

          const items = await fs.readdir(domainPath);
          for (const itemDir of items) {
            if (itemDir.startsWith('.') || itemDir.startsWith('_')) continue;
            const itemPath = path.join(domainPath, itemDir);
            const stat = await fs.stat(itemPath);
            if (!stat.isDirectory()) continue;

            try {
              const statusPath = path.join(itemPath, 'status.md');
              await fs.access(statusPath);
              // This is a bet, map it (match the format from /api/bets which uses /domains/...)
              const betPath = `/domains/${domain}/${itemDir}`;
              betNameToPath[itemDir] = betPath;
            } catch {}
          }
        }
      } catch (err) {
        console.error('Error building bet name to path mapping:', err);
      }

      // Build result mapping bet paths to their metrics
      const result = {};
      for (const [betName, config] of Object.entries(betsConfig)) {
        const betPath = betNameToPath[betName];
        if (betPath && config.proxyMetrics && Array.isArray(config.proxyMetrics)) {
          result[betPath] = config.proxyMetrics;
        }
      }

      res.json(result);
    } catch (err) {
      console.error('Error fetching bet metrics:', err.message);
      res.status(500).json({ error: sanitizeError(err) });
    }
  });

};
