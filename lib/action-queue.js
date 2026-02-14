// Action Queue - core queue manager for supervised actions
// Persists to .pm-os/action-queue.json and .pm-os/action-preferences.json

const EventEmitter = require('events');
const fs = require('fs').promises;
const path = require('path');
const { PM_OS_DIR, ensurePmOsDir } = require('./shared');

const QUEUE_FILE = path.join(PM_OS_DIR, 'action-queue.json');
const PREFERENCES_FILE = path.join(PM_OS_DIR, 'action-preferences.json');

const DEFAULT_TTL_MS = 48 * 60 * 60 * 1000; // 48 hours
const EXPIRY_SWEEP_INTERVAL = 60 * 1000; // 60 seconds
const MAX_HISTORY = 200;
const SUPPRESS_THRESHOLD = 3; // dismiss 3x to suppress

function generateId() {
  return 'aq_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function generateGroupId() {
  return 'grp_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

class ActionQueue extends EventEmitter {
  constructor() {
    super();
    this.actions = [];
    this.loaded = false;
    this._sweepTimer = null;
  }

  async _load() {
    if (this.loaded) return;
    try {
      await ensurePmOsDir();
      const content = await fs.readFile(QUEUE_FILE, 'utf-8');
      const data = JSON.parse(content);
      this.actions = Array.isArray(data) ? data : (data.actions || []);
    } catch {
      this.actions = [];
    }
    this.loaded = true;
  }

  async _save() {
    await ensurePmOsDir();
    await fs.writeFile(QUEUE_FILE, JSON.stringify(this.actions, null, 2), 'utf-8');
  }

  async _loadPreferences() {
    try {
      const content = await fs.readFile(PREFERENCES_FILE, 'utf-8');
      return JSON.parse(content);
    } catch {
      return { dismissals: {}, autoApprove: [], suppressions: {} };
    }
  }

  async _savePreferences(prefs) {
    await ensurePmOsDir();
    await fs.writeFile(PREFERENCES_FILE, JSON.stringify(prefs, null, 2), 'utf-8');
  }

  startSweep() {
    if (this._sweepTimer) return;
    this._sweepTimer = setInterval(() => this.cleanup(), EXPIRY_SWEEP_INTERVAL);
    // Don't keep process alive just for sweeps
    if (this._sweepTimer.unref) this._sweepTimer.unref();
  }

  stopSweep() {
    if (this._sweepTimer) {
      clearInterval(this._sweepTimer);
      this._sweepTimer = null;
    }
  }

  async enqueue(actionData) {
    await this._load();

    // Check suppression before creating
    if (await this.shouldSuppress(actionData.type, actionData.context)) {
      return null;
    }

    const now = Date.now();
    const action = {
      id: generateId(),
      type: actionData.type || 'notification',
      status: 'pending',
      title: actionData.title || '',
      description: actionData.description || '',
      source: actionData.source || '',
      groupId: actionData.groupId || null,
      groupLabel: actionData.groupLabel || null,
      payload: actionData.payload || {},
      editedPayload: null,
      user: actionData.user || null,
      priority: actionData.priority || 'normal',
      createdAt: now,
      updatedAt: now,
      expiresAt: actionData.expiresAt || (now + DEFAULT_TTL_MS),
      executedAt: null,
      executionResult: null,
      context: actionData.context || {}
    };

    this.actions.push(action);
    await this._save();
    this.emit('created', action);
    return action;
  }

  async enqueueBatch(actionsData, groupLabel) {
    await this._load();

    const groupId = generateGroupId();
    const created = [];

    for (const data of actionsData) {
      // Check suppression for each
      if (await this.shouldSuppress(data.type, data.context)) {
        continue;
      }

      const now = Date.now();
      const action = {
        id: generateId(),
        type: data.type || 'notification',
        status: 'pending',
        title: data.title || '',
        description: data.description || '',
        source: data.source || '',
        groupId,
        groupLabel: groupLabel || data.groupLabel || null,
        payload: data.payload || {},
        editedPayload: null,
        user: data.user || null,
        priority: data.priority || 'normal',
        createdAt: now,
        updatedAt: now,
        expiresAt: data.expiresAt || (now + DEFAULT_TTL_MS),
        executedAt: null,
        executionResult: null,
        context: data.context || {}
      };

      this.actions.push(action);
      created.push(action);
    }

    if (created.length > 0) {
      await this._save();
      this.emit('batch-created', created);
    }

    return created;
  }

  async approve(id, editedPayload) {
    await this._load();
    const action = this.actions.find(a => a.id === id);
    if (!action) return null;
    if (action.status !== 'pending') return action;

    action.status = 'approved';
    action.updatedAt = Date.now();
    if (editedPayload !== undefined && editedPayload !== null) {
      action.editedPayload = editedPayload;
    }

    await this._save();
    this.emit('updated', action);
    return action;
  }

  async dismiss(id) {
    await this._load();
    const action = this.actions.find(a => a.id === id);
    if (!action) return null;
    if (action.status !== 'pending') return action;

    action.status = 'dismissed';
    action.updatedAt = Date.now();

    await this._save();

    // Record dismissal in preferences
    await this._recordDismissal(action);

    this.emit('updated', action);
    return action;
  }

  async dismissGroup(groupId) {
    await this._load();
    const groupActions = this.actions.filter(a => a.groupId === groupId && a.status === 'pending');
    if (groupActions.length === 0) return [];

    const now = Date.now();
    for (const action of groupActions) {
      action.status = 'dismissed';
      action.updatedAt = now;
      await this._recordDismissal(action);
    }

    await this._save();
    for (const action of groupActions) {
      this.emit('updated', action);
    }
    return groupActions;
  }

  async approveGroup(groupId) {
    await this._load();
    const groupActions = this.actions.filter(a => a.groupId === groupId && a.status === 'pending');
    if (groupActions.length === 0) return [];

    const now = Date.now();
    for (const action of groupActions) {
      action.status = 'approved';
      action.updatedAt = now;
    }

    await this._save();
    for (const action of groupActions) {
      this.emit('updated', action);
    }
    return groupActions;
  }

  async markExecuted(id, result) {
    await this._load();
    const action = this.actions.find(a => a.id === id);
    if (!action) return null;

    const success = !result?.error;
    action.status = success ? 'executed' : 'failed';
    action.executedAt = Date.now();
    action.updatedAt = Date.now();
    action.executionResult = result || {};

    await this._save();
    this.emit('updated', action);
    return action;
  }

  async getPending(user) {
    await this._load();
    return this.actions.filter(a => {
      if (a.status !== 'pending') return false;
      if (user && a.user && a.user !== user) return false;
      return true;
    });
  }

  async getAll(user, limit = 50) {
    await this._load();
    let filtered = this.actions;
    if (user) {
      filtered = filtered.filter(a => !a.user || a.user === user);
    }
    // Return most recent first
    return filtered.slice(-limit).reverse();
  }

  async getCount(user) {
    const pending = await this.getPending(user);
    return pending.length;
  }

  async getById(id) {
    await this._load();
    return this.actions.find(a => a.id === id) || null;
  }

  async getStats(user) {
    await this._load();
    const now = Date.now();
    const oneDayAgo = now - 24 * 60 * 60 * 1000;

    let filtered = this.actions;
    if (user) {
      filtered = filtered.filter(a => !a.user || a.user === user);
    }

    const pending = filtered.filter(a => a.status === 'pending').length;
    const approvedToday = filtered.filter(a =>
      (a.status === 'approved' || a.status === 'executed') && a.updatedAt >= oneDayAgo
    ).length;
    const dismissedToday = filtered.filter(a =>
      a.status === 'dismissed' && a.updatedAt >= oneDayAgo
    ).length;
    const editedCount = filtered.filter(a =>
      a.editedPayload !== null && a.editedPayload !== undefined
    ).length;
    const total = filtered.filter(a =>
      a.status !== 'pending' && a.updatedAt >= oneDayAgo
    ).length;

    return {
      pending,
      approvedToday,
      dismissedToday,
      editedCount,
      approvalRate: total > 0 ? Math.round((approvedToday / total) * 100) : 0,
      editRate: approvedToday > 0 ? Math.round((editedCount / approvedToday) * 100) : 0
    };
  }

  async cleanup() {
    await this._load();
    const now = Date.now();
    const expired = [];

    for (const action of this.actions) {
      if (action.status === 'pending' && action.expiresAt && action.expiresAt <= now) {
        action.status = 'expired';
        action.updatedAt = now;
        expired.push(action);
      }
    }

    // Prune history beyond MAX_HISTORY
    const terminal = this.actions.filter(a =>
      a.status === 'executed' || a.status === 'failed' || a.status === 'dismissed' || a.status === 'expired'
    );
    if (terminal.length > MAX_HISTORY) {
      const toRemove = terminal.slice(0, terminal.length - MAX_HISTORY);
      const removeIds = new Set(toRemove.map(a => a.id));
      this.actions = this.actions.filter(a => !removeIds.has(a.id));
    }

    if (expired.length > 0) {
      await this._save();
      this.emit('expired', expired);
    }

    return expired;
  }

  async shouldSuppress(type, context) {
    const prefs = await this._loadPreferences();
    if (!prefs.suppressions) return false;

    // Check type-level suppression
    if (prefs.suppressions[type]) {
      const sup = prefs.suppressions[type];
      if (sup.until && sup.until > Date.now()) return true;
    }

    // Check type+bet combination suppression
    const betName = context?.betName;
    if (betName && prefs.suppressions[`${type}:${betName}`]) {
      const sup = prefs.suppressions[`${type}:${betName}`];
      if (sup.until && sup.until > Date.now()) return true;
    }

    return false;
  }

  async _recordDismissal(action) {
    const prefs = await this._loadPreferences();

    if (!prefs.dismissals) prefs.dismissals = {};
    if (!prefs.suppressions) prefs.suppressions = {};

    const typeRecord = prefs.dismissals[action.type] || { count: 0, lastDismissed: 0, byBet: {} };
    typeRecord.count++;
    typeRecord.lastDismissed = Date.now();

    const betName = action.payload?.betName || action.context?.betName;
    if (betName) {
      typeRecord.byBet[betName] = (typeRecord.byBet[betName] || 0) + 1;

      // Auto-suppress after SUPPRESS_THRESHOLD dismissals for same type+bet
      if (typeRecord.byBet[betName] >= SUPPRESS_THRESHOLD) {
        const suppressKey = `${action.type}:${betName}`;
        prefs.suppressions[suppressKey] = {
          until: Date.now() + (7 * 24 * 60 * 60 * 1000), // 1 week suppression
          reason: `dismissed ${typeRecord.byBet[betName]}x`
        };
      }
    }

    prefs.dismissals[action.type] = typeRecord;
    await this._savePreferences(prefs);
  }
}

// Singleton instance
const queue = new ActionQueue();

module.exports = queue;
module.exports.ActionQueue = ActionQueue;
module.exports.QUEUE_FILE = QUEUE_FILE;
module.exports.PREFERENCES_FILE = PREFERENCES_FILE;
