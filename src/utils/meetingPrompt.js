/**
 * Build an enriched meeting prep prompt with workspace context.
 *
 * @param {Object} meeting - Calendar meeting object (summary, start, attendees, description)
 * @param {Object|null} context - Workspace context from /api/meeting-prep/context
 * @returns {string} Formatted prompt for Claude
 */
export function buildMeetingPrompt(meeting, context) {
  const startTime = new Date(meeting.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const meetingDate = new Date(meeting.start).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })

  const attendeesList = meeting.attendees?.length > 0
    ? `\nAttendees: ${meeting.attendees.map(a => a.email || a.displayName || a).join(', ')}`
    : ''

  const description = meeting.description
    ? `\nDescription: ${meeting.description.substring(0, 500)}${meeting.description.length > 500 ? '...' : ''}`
    : ''

  let contextSection = ''

  if (context && (context.bets?.length > 0 || context.tasks?.inProgress?.length > 0 || context.tasks?.blocked?.length > 0)) {
    const parts = ['\n\n**Current Workspace Context:**']

    if (context.bets?.length > 0) {
      parts.push('\nActive Bets:')
      for (const bet of context.bets) {
        const betLine = [`- **${bet.name}**`]
        if (bet.domain) betLine.push(`(${bet.domain})`)
        if (bet.phase) betLine.push(`- Phase: ${bet.phase}`)
        parts.push(betLine.join(' '))
        if (bet.summary) parts.push(`  Summary: ${bet.summary}`)
        if (bet.blockers?.length > 0) parts.push(`  Blockers: ${bet.blockers.join('; ')}`)
        if (bet.openQuestions?.length > 0) parts.push(`  Open Questions: ${bet.openQuestions.join('; ')}`)
        if (bet.recentDecisions?.length > 0) parts.push(`  Recent Decisions: ${bet.recentDecisions.join('; ')}`)
      }
    }

    if (context.tasks?.inProgress?.length > 0) {
      parts.push('\nIn-Progress Tasks:')
      for (const task of context.tasks.inProgress) {
        parts.push(`- ${task}`)
      }
    }

    if (context.tasks?.blocked?.length > 0) {
      parts.push('\nBlocked Tasks:')
      for (const task of context.tasks.blocked) {
        parts.push(`- ${task}`)
      }
    }

    contextSection = parts.join('\n')
  }

  return `Help me prepare for this meeting:

**${meeting.summary || 'Meeting'}**
Date: ${meetingDate} at ${startTime}${attendeesList}${description}${contextSection}

Please help me:
1. Identify key topics to discuss based on the meeting title, attendees, and workspace context
2. Flag any blockers or open questions that are relevant to this meeting
3. Suggest 2-3 questions I should ask or be prepared to answer
4. Note any preparation I should do beforehand
5. Draft a brief opening or agenda if this is a meeting I'm leading

Consider my role as a PM in Financial Engineering at Spotify.`
}
