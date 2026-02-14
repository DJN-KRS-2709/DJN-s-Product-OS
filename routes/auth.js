// Auth/OAuth and Calendar API routes
const express = require('express');
const crypto = require('crypto');
const { calendar } = require('@googleapis/calendar');
const {
  FRONTEND_URL, BACKEND_URL, GOOGLE_CLIENT_ID, REDIRECT_URI,
  SLACK_REDIRECT_URI, getConfig, cappedSet
} = require('../lib/shared');
const {
  loadGoogleClientSecret, initializeOAuthClient, getOAuth2Client,
  loadTokens, saveTokens, clearTokens, getAuthenticatedClient,
  loadSlackSecrets, getSlackSecrets, slackAuthMode,
  loadSlackTokens, saveSlackTokens, clearSlackTokens,
  loadJiraToken, saveJiraToken, deleteJiraToken,
  withTimeout
} = require('../lib/secrets');
const { requireAuth, sanitizeError } = require('../middleware/security');
const { rateLimiters } = require('../middleware/rateLimit');
const {
  createSession, getSession, destroySession,
  setPendingAuth, getPendingAuth, clearPendingAuth
} = require('../lib/sessions');

module.exports = function(app) {

  // ── Google OAuth routes ────────────────────────────────────────────

  app.get('/api/auth/google', async (req, res) => {
    const secrets = require('../lib/secrets');

    // Try to load secret if not already loaded - force retry on user action
    if (!secrets.googleClientSecret) {
      console.log('Google OAuth: Secret not loaded, attempting to load (force retry)...');
      await loadGoogleClientSecret(true); // Force retry bypasses cooldown
      if (secrets.googleClientSecret) {
        initializeOAuthClient();
        console.log('Google OAuth: Secret loaded successfully on retry');
      }
    }

    if (!secrets.googleClientSecret) {
      console.log('Google OAuth: Failed to load secret. Last error:', secrets.googleSecretLoadError);
      return res.status(500).json({
        error: 'Google OAuth not configured',
        details: secrets.googleSecretLoadError || 'Could not load client secret from any source',
        hint: 'Set GOOGLE_CLIENT_SECRET env var, add google-oauth-client-secret to Secret Manager, or create .google-oauth-secret file',
        secretManagerAvailable: secrets.secretManagerAvailable,
        secretManagerCooldownUntil: secrets.secretManagerCooldownUntil > Date.now()
          ? new Date(secrets.secretManagerCooldownUntil).toISOString()
          : null
      });
    }

    const username = req.user;
    if (!username) {
      return res.status(400).json({ error: 'Username required' });
    }

    const oauth2Client = getOAuth2Client();
    const authUrl = oauth2Client.generateAuthUrl({
      access_type: 'offline',
      scope: ['https://www.googleapis.com/auth/calendar'],
      prompt: 'consent',
      state: username // Pass username through OAuth flow
    });

    res.redirect(authUrl);
  });

  app.get('/api/auth/google/callback', async (req, res) => {
    const { code, error, state } = req.query;

    // Detect SSO flow: state is JSON with { sso: true }
    let ssoState = null;
    if (state) {
      try {
        const parsed = JSON.parse(state);
        if (parsed.sso) ssoState = parsed;
      } catch {
        // Not JSON — this is a Calendar OAuth flow (state = username)
      }
    }

    // ── SSO callback ──
    if (ssoState) {
      if (error) {
        return res.redirect(`${FRONTEND_URL}/?sso_error=${encodeURIComponent(error)}`);
      }
      if (!code) {
        return res.redirect(`${FRONTEND_URL}/?sso_error=missing_code`);
      }

      const { nonce, electron } = ssoState;

      try {
        const oauth2Client = getOAuth2Client();
        const { tokens } = await oauth2Client.getToken(code);

        // Fetch user info from Google
        const userInfoResponse = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
          headers: { Authorization: `Bearer ${tokens.access_token}` }
        });

        if (!userInfoResponse.ok) {
          throw new Error('Failed to fetch user info from Google');
        }

        const userInfo = await userInfoResponse.json();

        // Derive username from email (e.g., jamals@spotify.com -> jamals)
        const email = userInfo.email || '';
        const username = email.includes('@') ? email.split('@')[0] : email;

        const userData = {
          username,
          email,
          name: userInfo.name || username,
          picture: userInfo.picture || null
        };

        const sessionId = createSession(userData);

        if (electron) {
          // Store result for Electron polling
          setPendingAuth(nonce, {
            createdAt: Date.now(),
            completed: true,
            sessionId,
            user: userData
          });

          res.send(`
            <!DOCTYPE html>
            <html>
              <head>
                <title>Signed In!</title>
                <style>
                  body {
                    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
                    display: flex;
                    justify-content: center;
                    align-items: center;
                    height: 100vh;
                    margin: 0;
                    background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
                    color: white;
                  }
                  .container {
                    text-align: center;
                    padding: 40px;
                    background: rgba(255,255,255,0.1);
                    border-radius: 16px;
                    backdrop-filter: blur(10px);
                  }
                  h1 { margin: 0 0 16px 0; }
                  p { opacity: 0.9; }
                  .checkmark { font-size: 48px; margin-bottom: 16px; }
                </style>
              </head>
              <body>
                <div class="container">
                  <div class="checkmark">&#10003;</div>
                  <h1>Signed in to Product OS!</h1>
                  <p>You can close this tab and return to the app.</p>
                </div>
                <script>setTimeout(() => { window.close(); }, 3000);</script>
              </body>
            </html>
          `);
        } else {
          // Web: set session cookie and redirect
          res.cookie('pm_os_session', sessionId, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax',
            maxAge: 24 * 60 * 60 * 1000, // 24 hours
            path: '/'
          });
          res.redirect(`${FRONTEND_URL}/?sso_success=true`);
        }
      } catch (e) {
        console.error('SSO callback error:', e);
        res.redirect(`${FRONTEND_URL}/?sso_error=${encodeURIComponent(e.message)}`);
      }
      return;
    }

    // ── Calendar OAuth callback (existing flow) ──
    const username = state;

    if (error) {
      return res.redirect(`${FRONTEND_URL}/?auth_error=${encodeURIComponent(error)}`);
    }

    if (!code) {
      return res.redirect(`${FRONTEND_URL}/?auth_error=no_code`);
    }

    if (!username) {
      return res.redirect(`${FRONTEND_URL}/?auth_error=no_username`);
    }

    try {
      const oauth2Client = getOAuth2Client();
      const { tokens } = await oauth2Client.getToken(code);
      await saveTokens(username, tokens);
      oauth2Client.setCredentials(tokens);

      // Show a success page that can be closed (for external browser auth)
      res.send(`
        <!DOCTYPE html>
        <html>
          <head>
            <title>Connected!</title>
            <style>
              body {
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
                display: flex;
                justify-content: center;
                align-items: center;
                height: 100vh;
                margin: 0;
                background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
                color: white;
              }
              .container {
                text-align: center;
                padding: 40px;
                background: rgba(255,255,255,0.1);
                border-radius: 16px;
                backdrop-filter: blur(10px);
              }
              h1 { margin: 0 0 16px 0; }
              p { opacity: 0.9; }
              .checkmark { font-size: 48px; margin-bottom: 16px; }
            </style>
          </head>
          <body>
            <div class="container">
              <div class="checkmark">✓</div>
              <h1>Google Calendar Connected!</h1>
              <p>You can close this tab and return to PM OS.</p>
            </div>
            <script>
              // Try to close the tab after a delay
              setTimeout(() => { window.close(); }, 3000);
            </script>
          </body>
        </html>
      `);
    } catch (e) {
      console.error('OAuth callback error:', e);
      res.redirect(`${FRONTEND_URL}/?auth_error=${encodeURIComponent(e.message)}`);
    }
  });

  app.get('/api/auth/google/status', async (req, res) => {
    const username = req.user;
    if (!username) {
      return res.json({ authenticated: false });
    }
    const client = await getAuthenticatedClient(username);
    res.json({ authenticated: !!client });
  });

  app.post('/api/auth/google/logout', requireAuth, rateLimiters.fileOps, async (req, res) => {
    const username = req.user;
    if (!username) {
      return res.status(400).json({ error: 'Username required' });
    }
    await clearTokens(username);
    res.json({ success: true });
  });

  // ── Calendar API ───────────────────────────────────────────────────

  // Calendar response cache (reduces API calls during polling)
  const calendarTodayCache = new Map();
  const CALENDAR_CACHE_TTL = 60000; // 60 seconds

  app.get('/api/calendar/today', async (req, res) => {
    const username = req.user;
    if (!username) {
      return res.status(400).json({ error: 'Username required' });
    }

    // Check cache first
    const cached = calendarTodayCache.get(username);
    if (cached && Date.now() - cached.timestamp < CALENDAR_CACHE_TTL) {
      return res.json(cached.data);
    }

    const client = await getAuthenticatedClient(username);

    if (!client) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    try {
      const calendarApi = calendar({ version: 'v3', auth: client });

      // Get start and end of today in local timezone
      const now = new Date();
      const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);

      // Add timeout to prevent hanging
      const response = await withTimeout(
        calendarApi.events.list({
          calendarId: 'primary',
          timeMin: startOfDay.toISOString(),
          timeMax: endOfDay.toISOString(),
          singleEvents: true,
          orderBy: 'startTime'
        }),
        15000, // 15 second timeout
        null
      );

      if (!response) {
        return res.status(504).json({ error: 'Calendar API timeout' });
      }

      const events = (response.data.items || []).map(event => ({
        id: event.id,
        summary: event.summary,
        description: event.description,
        location: event.location,
        start: event.start.dateTime || event.start.date,
        end: event.end.dateTime || event.end.date,
        allDay: !event.start.dateTime,
        hangoutLink: event.hangoutLink,
        attendees: event.attendees ? event.attendees.map(a => ({
          email: a.email,
          displayName: a.displayName,
          responseStatus: a.responseStatus
        })) : []
      }));

      const responseData = { events };
      // Cache the response
      cappedSet(calendarTodayCache, username, { data: responseData, timestamp: Date.now() });

      res.json(responseData);
    } catch (e) {
      console.error('Calendar API error:', e);
      if (e.code === 401) {
        await clearTokens(username);
        return res.status(401).json({ error: 'Token expired' });
      }
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // Calendar week API
  app.get('/api/calendar/week', async (req, res) => {
    const username = req.user;
    if (!username) {
      return res.status(400).json({ error: 'Username required' });
    }

    const client = await getAuthenticatedClient(username);

    if (!client) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    try {
      const calendarApi = calendar({ version: 'v3', auth: client });

      const { start, end } = req.query;

      if (!start || !end) {
        return res.status(400).json({ error: 'start and end query parameters required' });
      }

      const response = await calendarApi.events.list({
        calendarId: 'primary',
        timeMin: start,
        timeMax: end,
        singleEvents: true,
        orderBy: 'startTime'
      });

      const events = (response.data.items || []).map(event => ({
        id: event.id,
        summary: event.summary,
        description: event.description,
        location: event.location,
        start: event.start.dateTime || event.start.date,
        end: event.end.dateTime || event.end.date,
        allDay: !event.start.dateTime,
        hangoutLink: event.hangoutLink,
        attendees: event.attendees ? event.attendees.map(a => ({
          email: a.email,
          displayName: a.displayName,
          responseStatus: a.responseStatus
        })) : []
      }));

      res.json({ events });
    } catch (e) {
      console.error('Calendar API error:', e);
      if (e.code === 401) {
        await clearTokens(username);
        return res.status(401).json({ error: 'Token expired' });
      }
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // Calendar freebusy API - query availability for multiple attendees
  app.post('/api/calendar/freebusy', requireAuth, rateLimiters.externalApi, express.json(), async (req, res) => {
    const username = req.user;
    if (!username) {
      return res.status(400).json({ error: 'Username required' });
    }

    const client = await getAuthenticatedClient(username);
    if (!client) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    const { attendees, timeMin, timeMax } = req.body;
    if (!attendees || !Array.isArray(attendees) || attendees.length === 0) {
      return res.status(400).json({ error: 'attendees array required' });
    }
    if (!timeMin || !timeMax) {
      return res.status(400).json({ error: 'timeMin and timeMax required' });
    }

    try {
      const calendarApi = calendar({ version: 'v3', auth: client });

      // Query freebusy for all attendees
      const response = await calendarApi.freebusy.query({
        requestBody: {
          timeMin,
          timeMax,
          items: attendees.map(email => ({ id: email }))
        }
      });

      // Transform response to a more usable format
      const calendars = response.data.calendars || {};
      const busyTimes = {};
      for (const [email, data] of Object.entries(calendars)) {
        busyTimes[email] = {
          busy: data.busy || [],
          errors: data.errors || []
        };
      }

      res.json({ busyTimes, timeMin, timeMax });
    } catch (e) {
      console.error('Calendar freebusy error:', e);
      if (e.code === 401) {
        await clearTokens(username);
        return res.status(401).json({ error: 'Token expired' });
      }
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // Calendar events in time range with meeting type classification
  app.post('/api/calendar/events-in-range', requireAuth, rateLimiters.externalApi, express.json(), async (req, res) => {
    const username = req.user;
    if (!username) {
      return res.status(400).json({ error: 'Username required' });
    }

    const client = await getAuthenticatedClient(username);
    if (!client) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    const { timeMin, timeMax } = req.body;
    if (!timeMin || !timeMax) {
      return res.status(400).json({ error: 'timeMin and timeMax required' });
    }

    try {
      const calendarApi = calendar({ version: 'v3', auth: client });

      const response = await calendarApi.events.list({
        calendarId: 'primary',
        timeMin,
        timeMax,
        singleEvents: true,
        orderBy: 'startTime'
      });

      // Classify each event
      const events = (response.data.items || []).map(event => {
        const attendeeCount = event.attendees ? event.attendees.length : 0;
        const isOrganizer = event.organizer?.self === true;
        const summary = (event.summary || '').toLowerCase();

        // Classify meeting type
        let meetingType = 'other';
        let reschedulable = false;

        if (attendeeCount === 2 && isOrganizer) {
          // 1:1 meeting (just organizer + 1 attendee)
          meetingType = '1:1';
          reschedulable = true;
        } else if (summary.includes('focus') || summary.includes('block') || summary.includes('no meetings')) {
          meetingType = 'focus-time';
          reschedulable = true;
        } else if (summary.includes('lunch') || summary.includes('break')) {
          meetingType = 'personal';
          reschedulable = true;
        } else if (attendeeCount > 5) {
          meetingType = 'large-meeting';
          reschedulable = false;
        } else if (!isOrganizer) {
          meetingType = 'invited';
          reschedulable = false;
        }

        return {
          id: event.id,
          summary: event.summary,
          start: event.start.dateTime || event.start.date,
          end: event.end.dateTime || event.end.date,
          allDay: !event.start.dateTime,
          attendeeCount,
          isOrganizer,
          meetingType,
          reschedulable,
          attendees: event.attendees ? event.attendees.map(a => ({
            email: a.email,
            displayName: a.displayName,
            responseStatus: a.responseStatus,
            self: a.self
          })) : []
        };
      });

      res.json({ events });
    } catch (e) {
      console.error('Calendar events-in-range error:', e);
      if (e.code === 401) {
        await clearTokens(username);
        return res.status(401).json({ error: 'Token expired' });
      }
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // Create calendar event
  app.post('/api/calendar/events', requireAuth, rateLimiters.externalApi, express.json(), async (req, res) => {
    const username = req.user;
    if (!username) {
      return res.status(400).json({ error: 'Username required' });
    }

    const client = await getAuthenticatedClient(username);
    if (!client) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    const { summary, description, start, end, attendees, conferenceData } = req.body;
    if (!summary || !start || !end) {
      return res.status(400).json({ error: 'summary, start, and end required' });
    }

    try {
      const calendarApi = calendar({ version: 'v3', auth: client });

      const eventData = {
        summary,
        description,
        start: { dateTime: start, timeZone: 'Europe/Stockholm' },
        end: { dateTime: end, timeZone: 'Europe/Stockholm' },
        attendees: attendees ? attendees.map(email => ({ email })) : []
      };

      // Add Google Meet if requested
      if (conferenceData) {
        eventData.conferenceData = {
          createRequest: {
            requestId: `meet-${Date.now()}`,
            conferenceSolutionKey: { type: 'hangoutsMeet' }
          }
        };
      }

      const response = await calendarApi.events.insert({
        calendarId: 'primary',
        requestBody: eventData,
        conferenceDataVersion: conferenceData ? 1 : 0,
        sendUpdates: 'all' // Send invitations to attendees
      });

      res.json({
        success: true,
        event: {
          id: response.data.id,
          htmlLink: response.data.htmlLink,
          hangoutLink: response.data.hangoutLink,
          summary: response.data.summary,
          start: response.data.start.dateTime,
          end: response.data.end.dateTime
        }
      });
    } catch (e) {
      console.error('Calendar create event error:', e);
      if (e.code === 401) {
        await clearTokens(username);
        return res.status(401).json({ error: 'Token expired' });
      }
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // Find available slots for multiple attendees
  app.post('/api/calendar/find-slots', requireAuth, rateLimiters.externalApi, express.json(), async (req, res) => {
    const username = req.user;
    if (!username) {
      return res.status(400).json({ error: 'Username required' });
    }

    const client = await getAuthenticatedClient(username);
    if (!client) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    const { attendees, durationMinutes, timeMin, timeMax, workingHoursOnly = true } = req.body;
    if (!attendees || !Array.isArray(attendees) || attendees.length === 0) {
      return res.status(400).json({ error: 'attendees array required' });
    }
    if (!durationMinutes || !timeMin || !timeMax) {
      return res.status(400).json({ error: 'durationMinutes, timeMin, and timeMax required' });
    }

    try {
      const calendarApi = calendar({ version: 'v3', auth: client });

      // Include the current user in the attendee list
      const allAttendees = [`${username}@spotify.com`, ...attendees.filter(e => e !== `${username}@spotify.com`)];

      // Query freebusy for all attendees
      const freebusyResponse = await calendarApi.freebusy.query({
        requestBody: {
          timeMin,
          timeMax,
          items: allAttendees.map(email => ({ id: email }))
        }
      });

      const calendars = freebusyResponse.data.calendars || {};

      // Merge all busy periods into a single sorted list
      const allBusyPeriods = [];
      for (const [email, data] of Object.entries(calendars)) {
        for (const period of (data.busy || [])) {
          allBusyPeriods.push({
            start: new Date(period.start),
            end: new Date(period.end),
            email
          });
        }
      }
      allBusyPeriods.sort((a, b) => a.start - b.start);

      // Find available slots
      const slots = [];
      const duration = durationMinutes * 60 * 1000; // Convert to ms
      let currentTime = new Date(timeMin);
      const endTime = new Date(timeMax);

      while (currentTime < endTime && slots.length < 10) {
        // Check if within working hours (9 AM - 6 PM)
        if (workingHoursOnly) {
          const hour = currentTime.getHours();
          if (hour < 9) {
            currentTime.setHours(9, 0, 0, 0);
            continue;
          }
          if (hour >= 18) {
            currentTime.setDate(currentTime.getDate() + 1);
            currentTime.setHours(9, 0, 0, 0);
            continue;
          }
          // Skip weekends
          const day = currentTime.getDay();
          if (day === 0) {
            currentTime.setDate(currentTime.getDate() + 1);
            currentTime.setHours(9, 0, 0, 0);
            continue;
          }
          if (day === 6) {
            currentTime.setDate(currentTime.getDate() + 2);
            currentTime.setHours(9, 0, 0, 0);
            continue;
          }
        }

        const slotEnd = new Date(currentTime.getTime() + duration);

        // Check if this slot overlaps with any busy period
        let conflict = null;
        for (const busy of allBusyPeriods) {
          if (currentTime < busy.end && slotEnd > busy.start) {
            conflict = busy;
            break;
          }
        }

        if (conflict) {
          // Move to the end of the conflicting period
          currentTime = new Date(conflict.end);
        } else {
          // Found an available slot
          slots.push({
            start: currentTime.toISOString(),
            end: slotEnd.toISOString()
          });
          // Move to next potential slot (30-minute increments)
          currentTime = new Date(currentTime.getTime() + 30 * 60 * 1000);
        }
      }

      res.json({
        slots,
        attendees: allAttendees,
        durationMinutes,
        searchRange: { timeMin, timeMax }
      });
    } catch (e) {
      console.error('Calendar find-slots error:', e);
      if (e.code === 401) {
        await clearTokens(username);
        return res.status(401).json({ error: 'Token expired' });
      }
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // ── Jira token management ─────────────────────────────────────────

  app.get('/api/jira/status', async (req, res) => {
    const username = req.user;
    if (!username) {
      return res.status(400).json({ error: 'Username required' });
    }

    const jiraData = await loadJiraToken(username);
    res.json({
      authenticated: !!jiraData,
      email: jiraData ? (jiraData.email || `${username}@spotify.com`) : null
    });
  });

  app.post('/api/jira/token', requireAuth, rateLimiters.externalApi, express.json(), async (req, res) => {
    const { user, email, token } = req.body;
    if (!user || !token) {
      return res.status(400).json({ error: 'User and token required' });
    }

    // Validate the token by making a test API call
    const jiraEmail = email ? email.trim() : `${user}@spotify.com`;
    const auth = Buffer.from(`${jiraEmail}:${token}`).toString('base64');

    try {
      const testResponse = await fetch(`${getConfig('jiraBaseUrl')}/rest/api/3/myself`, {
        headers: {
          'Authorization': `Basic ${auth}`,
          'Accept': 'application/json'
        }
      });

      if (!testResponse.ok) {
        if (testResponse.status === 401) {
          return res.status(400).json({
            error: 'Invalid API token',
            hint: 'The token was rejected by Jira. Make sure you created an API token (not your password) at https://id.atlassian.com/manage-profile/security/api-tokens'
          });
        } else if (testResponse.status === 403) {
          return res.status(400).json({
            error: 'Access denied',
            hint: 'Your account may not have access to this Jira instance. Contact your Jira administrator.'
          });
        } else {
          return res.status(400).json({
            error: `Jira returned status ${testResponse.status}`,
            hint: 'Could not verify the token. Please try again.'
          });
        }
      }

      const userData = await testResponse.json();

      // Token is valid, save it
      if (await saveJiraToken(user, token, jiraEmail)) {
        res.json({
          success: true,
          verified: true,
          accountId: userData.accountId,
          displayName: userData.displayName,
          emailAddress: userData.emailAddress
        });
      } else {
        res.status(500).json({ error: 'Failed to save token' });
      }
    } catch (e) {
      console.error('Jira token validation error:', e);
      res.status(500).json({
        error: 'Failed to validate token',
        hint: `Could not connect to Jira: ${e.message}`
      });
    }
  });

  app.post('/api/jira/logout', requireAuth, rateLimiters.fileOps, async (req, res) => {
    const username = req.user;
    if (!username) {
      return res.status(400).json({ error: 'Username required' });
    }

    await deleteJiraToken(username);
    res.json({ success: true });
  });

  // ── Slack OAuth routes ─────────────────────────────────────────────

  app.get('/api/auth/slack', async (req, res) => {
    let { slackClientId, slackClientSecret } = getSlackSecrets();

    // Force retry loading secrets if not available
    if (!slackClientId || !slackClientSecret) {
      console.log('Slack OAuth: Secrets not loaded, attempting force retry...');
      await loadSlackSecrets(true);
      ({ slackClientId, slackClientSecret } = getSlackSecrets());
    }

    if (!slackClientId || !slackClientSecret) {
      return res.status(500).json({
        error: 'Slack OAuth not configured',
        details: 'Could not load Slack client credentials from Secret Manager or local files',
        hint: 'Add SLACK_CLIENT_ID and SLACK_CLIENT_SECRET to Secret Manager, set environment variables, or create .slack-client-id and .slack-client-secret files'
      });
    }

    const username = req.user;
    if (!username) {
      return res.status(400).json({ error: 'Username required' });
    }

    const scopes = ['chat:write', 'channels:read', 'groups:read', 'users:read'];
    const authUrl = `https://slack.com/oauth/v2/authorize?client_id=${slackClientId}&user_scope=${scopes.join(',')}&redirect_uri=${encodeURIComponent(SLACK_REDIRECT_URI)}&state=${encodeURIComponent(username)}`;

    res.redirect(authUrl);
  });

  app.get('/api/auth/slack/callback', async (req, res) => {
    const { code, error, state: username } = req.query;

    if (error) {
      return res.redirect(`${FRONTEND_URL}/slack?auth_error=${encodeURIComponent(error)}`);
    }

    if (!code) {
      return res.redirect(`${FRONTEND_URL}/slack?auth_error=no_code`);
    }

    if (!username) {
      return res.redirect(`${FRONTEND_URL}/slack?auth_error=no_username`);
    }

    try {
      const { slackClientId, slackClientSecret } = getSlackSecrets();

      // Exchange code for access token
      const response = await fetch('https://slack.com/api/oauth.v2.access', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: new URLSearchParams({
          client_id: slackClientId,
          client_secret: slackClientSecret,
          code,
          redirect_uri: SLACK_REDIRECT_URI
        })
      });

      const data = await response.json();

      if (!data.ok) {
        throw new Error(data.error || 'Failed to get access token');
      }

      // Save user token (authed_user contains the user token)
      const tokens = {
        access_token: data.authed_user.access_token,
        user_id: data.authed_user.id,
        team_id: data.team.id,
        team_name: data.team.name
      };

      await saveSlackTokens(username, tokens);

      res.redirect(`${FRONTEND_URL}/slack`);
    } catch (e) {
      console.error('Slack OAuth callback error:', e);
      res.redirect(`${FRONTEND_URL}/slack?auth_error=${encodeURIComponent(e.message)}`);
    }
  });

  app.get('/api/auth/slack/status', async (req, res) => {
    try {
      const username = req.user;

      let { slackUserToken, slackClientId, slackClientSecret } = getSlackSecrets();

      // Force retry loading secrets if any are missing
      if (!slackUserToken || !slackClientId || !slackClientSecret) {
        await loadSlackSecrets(true);
        ({ slackUserToken, slackClientId, slackClientSecret } = getSlackSecrets());
      }

      const currentMode = slackAuthMode.get(username) || (slackUserToken ? 'token' : 'oauth');

      // Check what modes are available
      const tokenAvailable = !!slackUserToken;
      const oauthAvailable = !!(slackClientId && slackClientSecret);

      // Check if authenticated based on current mode
      let authenticated = false;
      let teamName = null;

      if (currentMode === 'disconnected') {
        // User explicitly disconnected
        authenticated = false;
      } else if (currentMode === 'token' && slackUserToken) {
        authenticated = true;
        teamName = 'Shared token';
      } else if (username) {
        const tokens = await loadSlackTokens(username);
        authenticated = !!tokens?.access_token;
        teamName = tokens?.team_name || null;
      }

      res.json({
        authenticated,
        teamName,
        mode: currentMode === 'disconnected' ? (slackUserToken ? 'token' : 'oauth') : currentMode,
        tokenAvailable,
        oauthAvailable
      });
    } catch (error) {
      console.error('Slack status check error:', error);
      res.json({
        authenticated: false,
        teamName: null,
        mode: 'oauth',
        tokenAvailable: false,
        oauthAvailable: false,
        error: error.message
      });
    }
  });

  // Switch Slack auth mode
  app.post('/api/auth/slack/mode', requireAuth, rateLimiters.fileOps, async (req, res) => {
    const username = req.user;
    const { mode } = req.body;

    if (!username) {
      return res.status(400).json({ error: 'Username required' });
    }

    if (mode !== 'token' && mode !== 'oauth') {
      return res.status(400).json({ error: 'Mode must be "token" or "oauth"' });
    }

    let { slackUserToken, slackClientId, slackClientSecret } = getSlackSecrets();

    // Force retry loading secrets if the requested mode isn't available
    if ((mode === 'token' && !slackUserToken) || (mode === 'oauth' && (!slackClientId || !slackClientSecret))) {
      await loadSlackSecrets(true);
      ({ slackUserToken, slackClientId, slackClientSecret } = getSlackSecrets());
    }

    // Validate mode is available
    if (mode === 'token' && !slackUserToken) {
      return res.status(400).json({ error: 'Token mode not available - no user token configured' });
    }

    if (mode === 'oauth' && (!slackClientId || !slackClientSecret)) {
      return res.status(400).json({ error: 'OAuth mode not available - client credentials not configured' });
    }

    cappedSet(slackAuthMode, username, mode);
    res.json({ success: true, mode });
  });

  app.post('/api/auth/slack/logout', requireAuth, rateLimiters.fileOps, async (req, res) => {
    const username = req.user;
    if (!username) {
      return res.status(400).json({ error: 'Username required' });
    }
    await clearSlackTokens(username);
    cappedSet(slackAuthMode, username, 'disconnected');
    res.json({ success: true });
  });

  // ── SSO (Google Sign-In) routes ──────────────────────────────────
  // Reuses the registered REDIRECT_URI (/api/auth/google/callback) to avoid
  // needing a new redirect URI in the GCP console. The callback distinguishes
  // SSO from Calendar flows via the state parameter (JSON = SSO, plain string = Calendar).

  app.get('/api/auth/sso/google', async (req, res) => {
    const secrets = require('../lib/secrets');

    // Load secret if not already loaded
    if (!secrets.googleClientSecret) {
      await loadGoogleClientSecret(true);
      if (secrets.googleClientSecret) {
        initializeOAuthClient();
      }
    }

    if (!secrets.googleClientSecret) {
      return res.status(500).json({
        error: 'Google SSO not configured',
        ssoAvailable: false
      });
    }

    const nonce = crypto.randomBytes(16).toString('hex');
    const isElectron = req.query.electron === 'true';

    const oauth2Client = getOAuth2Client();
    const authUrl = oauth2Client.generateAuthUrl({
      access_type: 'online',
      scope: ['openid', 'email', 'profile'],
      prompt: 'select_account',
      state: JSON.stringify({ sso: true, nonce, electron: isElectron })
    });

    // Store pending auth entry for polling
    if (isElectron) {
      setPendingAuth(nonce, { createdAt: Date.now(), completed: false });
    }

    res.json({ url: authUrl, nonce });
  });

  // Electron polling endpoint
  app.get('/api/auth/sso/poll/:nonce', (req, res) => {
    const { nonce } = req.params;
    const pending = getPendingAuth(nonce);

    if (!pending) {
      return res.json({ authenticated: false, error: 'Unknown nonce' });
    }

    if (!pending.completed) {
      return res.json({ authenticated: false });
    }

    // Auth completed - return session info and clean up
    const { sessionId, user } = pending;
    clearPendingAuth(nonce);

    res.json({ authenticated: true, sessionId, user });
  });

  // Session status check
  app.get('/api/auth/sso/status', (req, res) => {
    const sessionId = req.cookies?.pm_os_session || null;
    const session = getSession(sessionId);

    if (session) {
      return res.json({
        authenticated: true,
        user: {
          username: session.username,
          email: session.email,
          name: session.name,
          picture: session.picture
        }
      });
    }

    // Check if SSO is available (Google client secret loaded)
    const secrets = require('../lib/secrets');
    res.json({
      authenticated: false,
      ssoAvailable: !!secrets.googleClientSecret
    });
  });

  // Logout
  app.post('/api/auth/sso/logout', (req, res) => {
    const sessionId = req.cookies?.pm_os_session || null;
    if (sessionId) {
      destroySession(sessionId);
    }
    res.clearCookie('pm_os_session', { path: '/' });
    res.json({ success: true });
  });

};
