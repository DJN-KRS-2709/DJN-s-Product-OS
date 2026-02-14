// Trigger registry — maps trigger names to their modules

const staleBets = require('./stale-bets');

const triggers = {
  [staleBets.name]: staleBets
};

module.exports = triggers;
