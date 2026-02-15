// Upcoming Meetings Trigger
// Fetches next 24h calendar events, matches against workspace bets,
// and generates notification actions with talking points

const { calendar } = require('@googleapis/calendar');
const { getAuthenticatedClient } = require('../secrets');
const { scanAllBets, isActiveBet } = require('../workspace-helpers');

// Words to skip when building keyword index
const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'will', 'are', 'was',
  'have', 'been', 'into', 'over', 'under', 'about', 'between', 'through',
  'update', 'review', 'sync', 'weekly', 'daily', 'standup', 'check', 'meeting'
]);

// Patterns to filter out non-relevant calendar events
const SKIP_EVENT_PATTERNS = [
  /focus\s*(time|block)/i,
  /lunch/i,
  /personal/i,
  /out\s*of\s*office/i,
  /OOO/i,
  /commute/i,
  /block(ed)?\s*(time|calendar)/i,
  /do not book/i,
  /DNB/i
];

function shouldSkipEvent(event) {
  // Skip all-day events
  if (event.start?.date && !event.start?.dateTime) return true;

  // Skip declined events
  const selfAttendee = (event.attendees || []).find(a => a.self);
  if (selfAttendee && selfAttendee.responseStatus === 'declined') return true;

  // Skip focus/personal blocks
  const summary = event.summary || '';
  return SKIP_EVENT_PATTERNS.some(pattern => pattern.test(summary));
}

// Tokenize a name into indexable words
function tokenize(name) {
  return name
    .split(/[-_\s/]+/)
    .map(w => w.toLowerCase().replace(/[^a-z0-9]/g, ''))
    .filter(w => w.length >= 4 && !STOPWORDS.has(w));
}

async function run(queue, options = {}) {
  const user = options.user;
  if (!user) return [];

  // Get authenticated Google Calendar client
  const authClient = await getAuthenticatedClient(user);
  if (!authClient) return [];

  const calendarApi = calendar({ version: 'v3', auth: authClient });

  // Fetch events for next 24 hours
  const now = new Date();
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  let events;
  try {
    const response = await calendarApi.events.list({
      calendarId: 'primary',
      timeMin: now.toISOString(),
      timeMax: tomorrow.toISOString(),
      singleEvents: true,
      orderBy: 'startTime',
      maxResults: 50
    });
    events = response.data.items || [];
  } catch (err) {
    console.error('Failed to fetch calendar events:', err.message);
    return [];
  }

  // Filter out irrelevant events
  events = events.filter(event => !shouldSkipEvent(event));
  if (events.length === 0) return [];

  // Scan workspace bets
  const bets = await scanAllBets();
  const activeBets = bets.filter(b => isActiveBet(b.phase));
  if (activeBets.length === 0) return [];

  // Build email index: ownerEmail → bet
  const emailIndex = new Map();
  for (const bet of activeBets) {
    if (bet.ownerEmail) {
      const email = bet.ownerEmail.toLowerCase();
      if (!emailIndex.has(email)) emailIndex.set(email, []);
      emailIndex.get(email).push(bet);
    }
  }

  // Build keyword index: word → bet
  const keywordIndex = new Map();
  for (const bet of activeBets) {
    const words = new Set([
      ...tokenize(bet.betName),
      ...tokenize(bet.domain)
    ]);
    for (const word of words) {
      if (!keywordIndex.has(word)) keywordIndex.set(word, []);
      keywordIndex.get(word).push(bet);
    }
  }

  // Match events to bets
  const actions = [];

  for (const event of events) {
    const matchedBets = new Map(); // betPath → bet (dedupe)

    // Match by attendee email
    const attendees = (event.attendees || [])
      .filter(a => !a.self && !a.resource)
      .map(a => a.email);

    for (const email of attendees) {
      const lowerEmail = email.toLowerCase();
      const matched = emailIndex.get(lowerEmail) || [];
      for (const bet of matched) {
        matchedBets.set(bet.betPath, bet);
      }
    }

    // Match by summary keywords
    const summaryWords = tokenize(event.summary || '');
    for (const word of summaryWords) {
      const matched = keywordIndex.get(word) || [];
      for (const bet of matched) {
        matchedBets.set(bet.betPath, bet);
      }
    }

    if (matchedBets.size === 0) continue;

    // Build talking points
    const betDetails = Array.from(matchedBets.values()).map(bet => {
      const lines = [`**${bet.betName}** (${bet.domain}) — ${bet.phase}`];

      if (bet.summaryPoints.length > 0) {
        lines.push(`  ${bet.summaryPoints[0]}`);
      }

      if (bet.blockers.length > 0) {
        lines.push(`  Blockers: ${bet.blockers.join('; ')}`);
      }

      if (bet.nextSteps.length > 0) {
        lines.push(`  Next: ${bet.nextSteps.slice(0, 2).join('; ')}`);
      }

      return lines.join('\n');
    });

    const startTime = event.start?.dateTime
      ? new Date(event.start.dateTime).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
      : 'All day';

    const text = [
      `## Meeting Prep: ${event.summary || 'Untitled'}`,
      `**Time:** ${startTime}`,
      `**Attendees:** ${attendees.slice(0, 5).map(e => e.split('@')[0]).join(', ')}${attendees.length > 5 ? ` +${attendees.length - 5}` : ''}`,
      '',
      '### Relevant Bets',
      ...betDetails
    ].join('\n');

    actions.push({
      type: 'notification',
      title: `Prep for: ${event.summary || 'Untitled'} (${startTime})`,
      description: `${matchedBets.size} relevant bet${matchedBets.size > 1 ? 's' : ''} found for this meeting`,
      source: 'trigger:upcoming_meetings',
      user,
      payload: {
        text,
        meetingSummary: event.summary || 'Untitled',
        meetingStart: event.start?.dateTime || event.start?.date,
        attendees,
        matchedBets: Array.from(matchedBets.values()).map(b => ({
          betName: b.betName,
          domain: b.domain,
          phase: b.phase
        }))
      },
      context: {
        eventId: event.id,
        matchCount: matchedBets.size,
        matchedBy: {
          email: attendees.filter(e => emailIndex.has(e.toLowerCase())).length > 0,
          keyword: summaryWords.some(w => keywordIndex.has(w))
        }
      }
    });
  }

  if (actions.length === 0) return [];

  const today = new Date().toISOString().split('T')[0];
  return await queue.enqueueBatch(actions, `Meeting Prep (${today})`);
}

module.exports = {
  name: 'upcoming_meetings',
  run
};
