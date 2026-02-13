---
description: "Find available slot and book a meeting"
argument-hint: "\"Meeting Title\" with attendee1@spotify.com, attendee2@spotify.com [30min|60min] [this week|next week]"
allowed-tools: ["Bash(curl:*)", "WebFetch(localhost:*)"]
---

# Meeting Booker Skill

Find the next available slot based on everyone's availability and book a meeting.

## Overview

This skill helps schedule meetings by:
1. Querying calendar availability for all attendees
2. Finding available time slots
3. If no slots are available, suggesting which meetings can be rescheduled
4. Booking the meeting once a slot is confirmed

## Configuration

- **API Base URL:** `http://localhost:31415`
- **Current User:** Derived from system user (`whoami`)
- **Default Duration:** 30 minutes
- **Working Hours:** 9:00 - 18:00 Europe/Stockholm
- **Default Search Window:** Next 5 business days

## Instructions

### Step 0: Resolve Current User

Derive the current user from the system:

```bash
USER=$(whoami)
```

Use `$USER` for all API calls (query param `?user=$USER`).

### Step 1: Parse Meeting Request

Parse the user's request to extract:
- **Title**: Meeting title (required)
- **Attendees**: List of email addresses (required, @spotify.com assumed if not specified)
- **Duration**: Meeting length (default: 30 minutes)
- **Time Window**: When to search (default: next 5 business days)

Examples:
- `/book "Design Review" with anna@spotify.com, bob@spotify.com`
- `/book "1:1 with Maria" with maria@spotify.com 30min this week`
- `/book "Team Planning" with team@spotify.com 60min next week`

If any required information is missing, ask the user.

### Step 2: Find Available Slots

Use the find-slots API to query availability:

```bash
curl -s -X POST "http://localhost:31415/api/calendar/find-slots?user=$USER" \
  -H "Content-Type: application/json" \
  -d '{
    "attendees": ["attendee1@spotify.com", "attendee2@spotify.com"],
    "durationMinutes": 30,
    "timeMin": "2024-01-15T00:00:00Z",
    "timeMax": "2024-01-22T23:59:59Z",
    "workingHoursOnly": true
  }'
```

The response will include:
```json
{
  "slots": [
    {"start": "2024-01-15T10:00:00Z", "end": "2024-01-15T10:30:00Z"},
    {"start": "2024-01-15T14:00:00Z", "end": "2024-01-15T14:30:00Z"}
  ],
  "attendees": ["$USER@spotify.com", "attendee1@spotify.com"],
  "durationMinutes": 30
}
```

### Step 3: Present Options to User

If slots are found, present the top 3-5 options in a clear format:

```
I found X available slots for "Meeting Title" with [attendees]:

1. Monday, Jan 15 at 10:00 AM (30 min)
2. Monday, Jan 15 at 2:00 PM (30 min)
3. Tuesday, Jan 16 at 9:00 AM (30 min)

Which slot works best? (Enter 1-5, or describe a different time preference)
```

### Step 4: Handle No Availability

If no slots are available within the time window, analyze the user's calendar for reschedulable meetings:

```bash
curl -s -X POST "http://localhost:31415/api/calendar/events-in-range?user=$USER" \
  -H "Content-Type: application/json" \
  -d '{
    "timeMin": "2024-01-15T00:00:00Z",
    "timeMax": "2024-01-22T23:59:59Z"
  }'
```

The response includes meeting classifications:
```json
{
  "events": [
    {
      "id": "abc123",
      "summary": "1:1 with John",
      "start": "2024-01-15T10:00:00Z",
      "end": "2024-01-15T10:30:00Z",
      "meetingType": "1:1",
      "reschedulable": true,
      "isOrganizer": true
    }
  ]
}
```

**Reschedulable meeting types:**
- `1:1` - One-on-one meetings you organized
- `focus-time` - Focus blocks, no-meeting time
- `personal` - Lunch, breaks

**Non-reschedulable meeting types:**
- `large-meeting` - Meetings with 5+ attendees
- `invited` - Meetings you didn't organize

Present reschedulable options to the user:

```
No available slots found for all attendees in the next 5 days.

However, you have some meetings that could potentially be moved:

1. **1:1 with John** (Mon 10:00 AM) - 1:1 meeting, you organized
   Moving this would free up: Mon 10:00 AM - 10:30 AM

2. **Focus Time** (Tue 2:00 PM) - Focus block
   Moving this would free up: Tue 2:00 PM - 3:00 PM

Would you like me to:
- Move one of these meetings to book "[Title]"?
- Expand the search window?
- Try booking over a specific meeting?
```

### Step 5: Book the Meeting

Once the user confirms a slot, create the event:

```bash
curl -s -X POST "http://localhost:31415/api/calendar/events?user=$USER" \
  -H "Content-Type: application/json" \
  -d '{
    "summary": "Meeting Title",
    "description": "Booked via Meeting Booker skill",
    "start": "2024-01-15T10:00:00+01:00",
    "end": "2024-01-15T10:30:00+01:00",
    "attendees": ["attendee1@spotify.com", "attendee2@spotify.com"],
    "conferenceData": true
  }'
```

### Step 6: Confirm Booking

Report success to the user:

```
Meeting booked successfully!

**"Meeting Title"**
- When: Monday, January 15 at 10:00 AM - 10:30 AM
- Attendees: anna@spotify.com, bob@spotify.com
- Google Meet: [link]
- Calendar: [link to event]

Invitations have been sent to all attendees.
```

## Time Calculations

When calculating time windows:

**"this week"**: From now until end of Friday
**"next week"**: Monday to Friday of next week
**"tomorrow"**: Tomorrow 9 AM to 6 PM
**"next few days"**: Next 3 business days

Use Europe/Stockholm timezone (+01:00 in winter, +02:00 in summer).

## Error Handling

**Not authenticated:**
```
You need to connect your Google Calendar first.
Go to http://localhost:31415/api/auth/google/login?user=$USER to authenticate.
```

**Invalid attendee email:**
```
Could not find availability for [email].
Make sure the email is correct and they have shared their calendar.
```

**API error:**
```
There was an error accessing the calendar API: [error message]
Please try again or check your calendar connection.
```

## Example Usage

```
# Basic meeting
/book "Design Review" with anna@spotify.com

# Specific duration
/book "Sprint Planning" with team@spotify.com 60min

# Time window specified
/book "Quick sync" with bob@spotify.com 15min tomorrow

# Multiple attendees
/book "Project Kickoff" with anna@spotify.com, bob@spotify.com, carol@spotify.com 45min next week
```

## Interactive Flow Example

**User:** `/book "Quarterly Planning" with finance-team@spotify.com 60min`

**Assistant:**
> Searching for a 60-minute slot with finance-team@spotify.com in the next 5 business days...
>
> I found 3 available slots for "Quarterly Planning":
>
> 1. Wednesday, Feb 5 at 2:00 PM - 3:00 PM
> 2. Thursday, Feb 6 at 10:00 AM - 11:00 AM
> 3. Friday, Feb 7 at 3:00 PM - 4:00 PM
>
> Which slot works best?

**User:** Option 2 looks good

**Assistant:**
> Booking "Quarterly Planning" for Thursday, Feb 6 at 10:00 AM...
>
> Meeting booked successfully!
>
> **Quarterly Planning**
> - When: Thursday, February 6 at 10:00 AM - 11:00 AM
> - Attendees: finance-team@spotify.com
> - Google Meet: https://meet.google.com/abc-xyz-123
>
> Invitations have been sent.

## Conflict Resolution Example

**User:** `/book "Urgent Sync" with ceo@spotify.com 30min tomorrow`

**Assistant:**
> Searching for a 30-minute slot with ceo@spotify.com tomorrow...
>
> No available slots found - both calendars are fully booked tomorrow.
>
> Looking at your calendar, these meetings could potentially be moved:
>
> 1. **1:1 with Sarah** (Tomorrow 10:00 AM)
>    - 1:1 meeting you organized
>    - Moving this frees up: 10:00 AM - 10:30 AM
>
> 2. **Focus Time** (Tomorrow 2:00 PM - 3:00 PM)
>    - Focus block
>    - Moving this frees up: 2:00 PM - 2:30 PM
>
> Would you like me to:
> - Book over one of these?
> - Check a different day?
> - Expand the search to this week?

**User:** Let's move the focus time

**Assistant:**
> I'll book "Urgent Sync" at 2:00 PM tomorrow in place of your focus time.
>
> Note: I'm not moving your focus block - I'm booking over it. You may want to
> reschedule your focus time to another slot.
>
> Proceed with booking? (yes/no)
