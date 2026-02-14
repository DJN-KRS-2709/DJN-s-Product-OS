// Action Adapters - execute approved actions via external integrations
// Each adapter returns { success, result?, error?, link? }

const fs = require('fs').promises;
const {
  WORKSPACE_ROOT, safePath, getConfig,
  hashContent, loadSentMessages, saveSentMessages,
  scheduleCommitAndPush
} = require('./shared');
const {
  getSlackClient, loadJiraToken, getOpenAiApiKey
} = require('./secrets');

// Lazy-load queryGroove to avoid circular dependency
function getQueryGroove() {
  const { queryGroove } = require('../routes/integrations');
  return queryGroove;
}

// ============================================
// Adapter registry
// ============================================

const adapters = {};

function registerAdapter(type, handler) {
  adapters[type] = handler;
}

async function executeAction(action) {
  const type = action.type;
  const adapter = adapters[type];

  if (!adapter) {
    return { success: false, error: `No adapter registered for type: ${type}` };
  }

  // Use editedPayload if available, otherwise original payload
  const payload = action.editedPayload || action.payload;

  try {
    const result = await adapter(payload, action);
    // Track in sent-messages for audit trail
    await recordSentMessage(action, result);
    return result;
  } catch (err) {
    return { success: false, error: err.message };
  }
}

async function recordSentMessage(action, result) {
  if (!result.success) return;
  if (action.type === 'notification') return; // Don't track no-ops

  try {
    const data = await loadSentMessages();
    data.messages = data.messages || [];
    data.messages.push({
      id: Date.now().toString(36) + Math.random().toString(36).substr(2, 5),
      type: `action:${action.type}`,
      destination: result.link || action.payload?.jiraTicket || action.payload?.channel || 'workspace',
      contentHash: hashContent(JSON.stringify(action.editedPayload || action.payload)),
      contentPreview: action.title,
      betName: action.payload?.betName || action.context?.betName || null,
      domain: action.payload?.domain || action.context?.domain || null,
      user: action.user,
      timestamp: Date.now(),
      actionId: action.id
    });
    await saveSentMessages(data);
  } catch {
    // Non-critical, don't fail the action
  }
}

// ============================================
// notification — no-op, acknowledged by approving
// ============================================

registerAdapter('notification', async (payload, action) => {
  return { success: true, result: 'acknowledged' };
});

// ============================================
// workspace.edit — write file to workspace
// ============================================

registerAdapter('workspace.edit', async (payload, action) => {
  if (!WORKSPACE_ROOT) {
    return { success: false, error: 'No workspace configured' };
  }

  const { filePath, content } = payload;
  if (!filePath || content === undefined) {
    return { success: false, error: 'Missing filePath or content in payload' };
  }

  const fullPath = safePath(WORKSPACE_ROOT, filePath);
  await fs.writeFile(fullPath, content, 'utf-8');
  scheduleCommitAndPush();

  return {
    success: true,
    result: `Updated ${filePath}`,
    link: filePath
  };
});

// ============================================
// jira.comment — post comment to Jira ticket
// ============================================

registerAdapter('jira.comment', async (payload, action) => {
  const { jiraTicket, updateText } = payload;
  if (!jiraTicket || !updateText) {
    return { success: false, error: 'Missing jiraTicket or updateText' };
  }

  const user = action.user;
  const jiraData = await loadJiraToken(user);
  if (!jiraData) {
    return { success: false, error: 'Jira not configured. Add your API token in Settings.' };
  }

  const jiraEmail = jiraData.email || `${user}@spotify.com`;
  const auth = Buffer.from(`${jiraEmail}:${jiraData.token}`).toString('base64');
  const baseUrl = getConfig('jiraBaseUrl');

  const response = await fetch(`${baseUrl}/rest/api/2/issue/${jiraTicket}/comment`, {
    method: 'POST',
    headers: {
      'Authorization': `Basic ${auth}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ body: updateText })
  });

  if (!response.ok) {
    const errorText = await response.text();
    return { success: false, error: `Jira API error: ${response.status} - ${errorText}` };
  }

  const result = await response.json();
  return {
    success: true,
    result: `Comment posted to ${jiraTicket}`,
    link: `${baseUrl}/browse/${jiraTicket}`
  };
});

// ============================================
// slack.send — send message to Slack channel
// ============================================

registerAdapter('slack.send', async (payload, action) => {
  const { channel, text, blocks } = payload;
  if (!channel || !text) {
    return { success: false, error: 'Missing channel or text' };
  }

  const client = await getSlackClient(action.user);
  if (!client) {
    return { success: false, error: 'Not authenticated with Slack' };
  }

  const result = await client.chat.postMessage({
    channel,
    text,
    blocks: blocks || undefined,
    unfurl_links: false,
    unfurl_media: false
  });

  return {
    success: true,
    result: `Message sent to ${channel}`,
    link: `slack://channel?id=${result.channel}&message=${result.ts}`
  };
});

// ============================================
// slack.reply — reply in Slack thread
// ============================================

registerAdapter('slack.reply', async (payload, action) => {
  const { channel, text, threadTs } = payload;
  if (!channel || !text || !threadTs) {
    return { success: false, error: 'Missing channel, text, or threadTs' };
  }

  const client = await getSlackClient(action.user);
  if (!client) {
    return { success: false, error: 'Not authenticated with Slack' };
  }

  const result = await client.chat.postMessage({
    channel,
    text,
    thread_ts: threadTs,
    unfurl_links: false,
    unfurl_media: false
  });

  return {
    success: true,
    result: `Reply posted in thread`,
    link: `slack://channel?id=${result.channel}&message=${result.ts}`
  };
});

// ============================================
// groove.update — update Groove work item
// ============================================

registerAdapter('groove.update', async (payload, action) => {
  const { mutation, variables } = payload;
  if (!mutation || !variables) {
    return { success: false, error: 'Missing mutation or variables' };
  }

  try {
    const queryGroove = getQueryGroove();
    const result = await queryGroove(mutation, variables);
    return {
      success: true,
      result: 'Groove updated',
      data: result
    };
  } catch (err) {
    return { success: false, error: `Groove update failed: ${err.message}` };
  }
});

module.exports = {
  executeAction,
  adapters,
  registerAdapter
};
