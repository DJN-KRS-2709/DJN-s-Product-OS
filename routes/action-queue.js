// Action Queue routes - REST API + SSE wiring for supervised actions

const queue = require('../lib/action-queue');
const { executeAction } = require('../lib/action-adapters');
const triggers = require('../lib/triggers');

module.exports = function setupActionQueueRoutes(app, { broadcast }) {

  // Wire queue events to SSE
  queue.on('created', (action) => {
    broadcast('action:created', action);
  });

  queue.on('batch-created', (actions) => {
    broadcast('action:batch-created', actions);
  });

  queue.on('updated', (action) => {
    broadcast('action:updated', action);
  });

  queue.on('expired', (actions) => {
    broadcast('action:expired', actions);
  });

  // Start expiry sweep
  queue.startSweep();

  // ============================================
  // GET /api/actions — list actions
  // ============================================
  app.get('/api/actions', async (req, res) => {
    try {
      const { status, user, limit } = req.query;
      const parsedLimit = limit ? parseInt(limit, 10) : 50;

      if (status === 'pending') {
        const actions = await queue.getPending(user);
        return res.json(actions);
      }

      const actions = await queue.getAll(user, parsedLimit);

      if (status) {
        return res.json(actions.filter(a => a.status === status));
      }

      res.json(actions);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ============================================
  // GET /api/actions/count — pending count (for badge)
  // ============================================
  app.get('/api/actions/count', async (req, res) => {
    try {
      const count = await queue.getCount(req.query.user);
      res.json({ count });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ============================================
  // GET /api/actions/stats — approval rate, patterns
  // ============================================
  app.get('/api/actions/stats', async (req, res) => {
    try {
      const stats = await queue.getStats(req.query.user);
      res.json(stats);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ============================================
  // GET /api/actions/:id — single action detail
  // ============================================
  app.get('/api/actions/:id', async (req, res) => {
    try {
      const action = await queue.getById(req.params.id);
      if (!action) {
        return res.status(404).json({ error: 'Action not found' });
      }
      res.json(action);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ============================================
  // POST /api/actions/:id/approve — approve + execute
  // ============================================
  app.post('/api/actions/:id/approve', async (req, res) => {
    try {
      const { editedPayload } = req.body || {};
      const action = await queue.approve(req.params.id, editedPayload);

      if (!action) {
        return res.status(404).json({ error: 'Action not found' });
      }

      if (action.status !== 'approved') {
        return res.json({ action, skipped: true, reason: `Action is ${action.status}` });
      }

      // Execute the approved action
      const result = await executeAction(action);
      const executed = await queue.markExecuted(action.id, result);

      res.json({ action: executed, result });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ============================================
  // POST /api/actions/:id/dismiss — dismiss
  // ============================================
  app.post('/api/actions/:id/dismiss', async (req, res) => {
    try {
      const action = await queue.dismiss(req.params.id);
      if (!action) {
        return res.status(404).json({ error: 'Action not found' });
      }
      res.json({ action });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ============================================
  // POST /api/actions/group/:groupId/approve — batch approve
  // ============================================
  app.post('/api/actions/group/:groupId/approve', async (req, res) => {
    try {
      const actions = await queue.approveGroup(req.params.groupId);

      // Execute all approved actions
      const results = [];
      for (const action of actions) {
        const result = await executeAction(action);
        await queue.markExecuted(action.id, result);
        results.push({ actionId: action.id, ...result });
      }

      res.json({ count: actions.length, results });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ============================================
  // POST /api/actions/group/:groupId/dismiss — batch dismiss
  // ============================================
  app.post('/api/actions/group/:groupId/dismiss', async (req, res) => {
    try {
      const actions = await queue.dismissGroup(req.params.groupId);
      res.json({ count: actions.length });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ============================================
  // POST /api/actions/trigger/:name — manually invoke trigger
  // ============================================
  app.post('/api/actions/trigger/:name', async (req, res) => {
    try {
      const triggerName = req.params.name;
      const trigger = triggers[triggerName];

      if (!trigger) {
        return res.status(404).json({
          error: `Unknown trigger: ${triggerName}`,
          available: Object.keys(triggers)
        });
      }

      const user = req.query.user || req.headers['x-pm-user'];
      const options = { ...req.query, ...(req.body || {}), user };
      const actions = await trigger.run(queue, options);

      res.json({
        trigger: triggerName,
        created: actions.length,
        actions
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
};
