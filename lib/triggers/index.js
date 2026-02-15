// Trigger registry — maps trigger names to their modules

const staleBets = require('./stale-bets');
const upcomingMeetings = require('./upcoming-meetings');
const statusDrift = require('./status-drift');
const weeklyDigest = require('./weekly-digest');

const triggers = {
  [staleBets.name]: staleBets,
  [upcomingMeetings.name]: upcomingMeetings,
  [statusDrift.name]: statusDrift,
  [weeklyDigest.name]: weeklyDigest
};

module.exports = triggers;
