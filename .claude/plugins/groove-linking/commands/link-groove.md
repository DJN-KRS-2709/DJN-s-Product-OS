---
description: "Create Groove DoD and Epic from a Jira FTI ticket, or create a new Initiative"
argument-hint: "<FTI-XXX> | --new \"Title\" [--dry-run]"
allowed-tools: ["Bash(curl:*)", "Bash(gcloud:*)", "Bash(source:*)"]
---

# Groove Linking Skill

Two modes:
1. **Enhancement mode** (default): Create DoD + Epic from an existing FTI ticket under INIT-816
2. **New Initiative mode**: Create a new Initiative + DoD + Epic (no existing FTI needed)

The Epic automatically syncs to the FTI Jira project, creating a new FTI ticket.

## Configuration

- **Groove API Endpoint:** `https://work-graph-internal.spotify.net/graphql`
- **Service Account:** `fine-project@fine-pm-em-staff.iam.gserviceaccount.com`
- **Default Parent Initiative:** `INIT-816` (FinE Enhancements)
- **FinE Org:** `FinE - Product` (connected to FTI Jira project for Epic sync)
- **Owner Email:** Derived from current user (`whoami`), e.g. `$(whoami)@spotify.com`
- **Jira Instance:** `spotify.atlassian.net`
- **Jira Project:** `FTI` (auto-synced from Groove Epics)

## Instructions

### 1. Validate Input

Parse the arguments to determine mode:

**Enhancement Mode** (FTI ticket provided):
```
/link-groove FTI-123
/link-groove FTI-123 --parent INIT-999
```
- Creates DoD + Epic under INIT-816 (or specified parent)
- Uses ticket summary/description for Groove items
- Updates the original FTI ticket with Groove links

**New Initiative Mode** (`--new` flag):
```
/link-groove --new "My Initiative Title"
/link-groove --new "My Initiative Title" --dry-run
```
- Creates new Initiative → DoD → Epic
- Prompts for description if not provided
- Epic syncs to Jira, creating a NEW FTI ticket

**Optional flags:**
- `--parent INIT-XXX` - Override parent initiative (enhancement mode only)
- `--dry-run` - Preview what would be created without making changes

### 2. Load Jira Credentials (Enhancement Mode Only)

**Skip for New Initiative mode** — Jira credentials only needed to fetch existing ticket details.

Load credentials from the workspace environment:

```bash
source ~/workspace/ui/.env.local
```

Required variables:
- `JIRA_EMAIL` - Jira account email
- `JIRA_API_TOKEN` - Jira API token

If credentials are missing, inform the user and exit.

### 3. Fetch Jira Ticket Details (Enhancement Mode Only)

**Skip for New Initiative mode** — use the provided title and prompt for description.

Fetch the ticket from Jira REST API:

```bash
curl -s \
  -H "Authorization: Basic $(echo -n "$JIRA_EMAIL:$JIRA_API_TOKEN" | base64)" \
  -H "Content-Type: application/json" \
  "https://spotify.atlassian.net/rest/api/3/issue/FTI-XXX"
```

Extract from the response:
- `fields.summary` - Ticket title
- `fields.description` - Ticket description (convert ADF to plain text)
- `fields.issuetype.name` - Issue type (Story, Epic, etc.)

**For New Initiative mode:** Use the title from `--new "Title"` and prompt user for description.

### 4. Resolve Owner Email

Derive the owner email from the current system user:

```bash
OWNER_EMAIL="$(whoami)@spotify.com"
```

### 5. Generate Groove Token

Get an access token via service account impersonation:

```bash
TOKEN=$(gcloud auth print-access-token \
  --impersonate-service-account=fine-project@fine-pm-em-staff.iam.gserviceaccount.com)
```

### 6. Create Groove Initiative (New Initiative Mode Only)

**Skip this step for Enhancement mode** — enhancements use the existing INIT-816 parent.

Only create a new Initiative in New Initiative mode (`--new` flag):

If `--dry-run`, skip this step and show what would be created.

```bash
curl -s -X POST https://work-graph-internal.spotify.net/graphql \
  -H "spotify-service-identity: $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "query": "mutation CreateInit($input: InitiativeCreate!) { createInitiative(initiative: $input) { id title } }",
    "variables": {
      "input": {
        "title": "[TITLE from --new flag]",
        "description": "[DESCRIPTION from user prompt]",
        "ownerEmail": "$OWNER_EMAIL",
        "orgId": "[FINE_PRODUCT_ORG_ID]",
        "priority": "P2",
        "status": "IN_PLANNING"
      }
    }
  }'
```

Extract the created `initiative.id` from the response.

**For Enhancement mode:** Use `INIT-816` as the parent initiative ID (skip this step).

### 7. Create Groove DoD

Create a Definition of Done linked to the Initiative:
- **For enhancements:** Link to `INIT-816`
- **For new initiatives:** Link to the Initiative created in step 5

```bash
curl -s -X POST https://work-graph-internal.spotify.net/graphql \
  -H "spotify-service-identity: $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "query": "mutation CreateDod($input: DefinitionOfDoneCreate!) { createDefinitionOfDone(definitionOfDone: $input) { id title } }",
    "variables": {
      "input": {
        "title": "[TICKET_SUMMARY]",
        "description": "Definition of Done for [TICKET_SUMMARY]\n\nJira: https://spotify.atlassian.net/browse/FTI-XXX",
        "ownerEmail": "$OWNER_EMAIL",
        "orgId": "[FINE_PRODUCT_ORG_ID]",
        "initiativeId": "[INIT-816 or NEW_INITIATIVE_ID]",
        "priority": "must",
        "status": "IN_PLANNING"
      }
    }
  }'
```

Extract the created DoD `id` from the response.

**Required fields:** `title`, `description`, `ownerEmail`, `orgId`, `initiativeId`

### 8. Create Groove Epic (Syncs to Jira)

Create an Epic under the DoD. This will automatically sync to the FTI Jira project:

```bash
curl -s -X POST https://work-graph-internal.spotify.net/graphql \
  -H "spotify-service-identity: $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "query": "mutation CreateEpic($input: EpicCreate!) { createEpic(epic: $input) { id title jiraIssueKey } }",
    "variables": {
      "input": {
        "title": "[TITLE]",
        "description": "[DESCRIPTION]",
        "definitionOfDoneId": "[DOD_ID from step 6]",
        "ownerEmail": "$OWNER_EMAIL",
        "orgId": "[FINE_PRODUCT_ORG_ID]",
        "status": "BACKLOG"
      }
    }
  }'
```

**For Enhancement mode:** Include "Original Jira: https://spotify.atlassian.net/browse/FTI-XXX" in description.

**For New Initiative mode:** Just use the title and description provided.

Extract from response:
- `epic.id` - The Groove Epic ID (e.g., `EPIC-1234`)
- `epic.jiraIssueKey` - The synced Jira key (e.g., `FTI-567`)

**Note:** The `jiraIssueKey` may take a few seconds to populate after sync.

### 9. Update Original Jira Ticket with Groove Links (Enhancement Mode Only)

**Skip for New Initiative mode** — there's no original ticket to update. The synced Epic creates a new FTI ticket.

Add a comment to the original Jira ticket with the Groove links:

```bash
curl -s -X POST \
  -H "Authorization: Basic $(echo -n "$JIRA_EMAIL:$JIRA_API_TOKEN" | base64)" \
  -H "Content-Type: application/json" \
  -d '{
    "body": {
      "type": "doc",
      "version": 1,
      "content": [
        {
          "type": "paragraph",
          "content": [
            {"type": "text", "text": "Groove items created:"}
          ]
        },
        {
          "type": "bulletList",
          "content": [
            {
              "type": "listItem",
              "content": [
                {
                  "type": "paragraph",
                  "content": [
                    {"type": "text", "text": "Initiative: "},
                    {"type": "text", "text": "[INIT-ID]", "marks": [{"type": "link", "attrs": {"href": "https://groove.spotify.net/initiative/[INIT-ID]"}}]}
                  ]
                }
              ]
            },
            {
              "type": "listItem",
              "content": [
                {
                  "type": "paragraph",
                  "content": [
                    {"type": "text", "text": "DoD: "},
                    {"type": "text", "text": "[DOD-ID]", "marks": [{"type": "link", "attrs": {"href": "https://groove.spotify.net/definition-of-done/[DOD-ID]"}}]}
                  ]
                }
              ]
            },
            {
              "type": "listItem",
              "content": [
                {
                  "type": "paragraph",
                  "content": [
                    {"type": "text", "text": "Epic: "},
                    {"type": "text", "text": "[EPIC-ID]", "marks": [{"type": "link", "attrs": {"href": "https://groove.spotify.net/epic/[EPIC-ID]"}}]},
                    {"type": "text", "text": " (synced as "},
                    {"type": "text", "text": "[SYNCED-FTI-XXX]", "marks": [{"type": "link", "attrs": {"href": "https://spotify.atlassian.net/browse/[SYNCED-FTI-XXX]"}}]},
                    {"type": "text", "text": ")"}
                  ]
                }
              ]
            }
          ]
        }
      ]
    }
  }' \
  "https://spotify.atlassian.net/rest/api/3/issue/FTI-XXX/comment"
```

### 10. Output Summary

Display a summary of what was created:

**For enhancements (using INIT-816):**

```
## Groove Items Created

**Original Jira Ticket:** FTI-XXX
**Title:** [Ticket Summary]
**Type:** Enhancement (under existing initiative)

**Parent Initiative:** INIT-816
- URL: https://groove.spotify.net/initiative/INIT-816

**Groove DoD:** [DOD-ID]
- URL: https://groove.spotify.net/definition-of-done/[DOD-ID]

**Groove Epic:** [EPIC-ID]
- URL: https://groove.spotify.net/epic/[EPIC-ID]
- **Synced Jira Epic:** [FTI-YYY] (auto-created via Groove sync)

Original Jira ticket has been updated with Groove links.
```

**For new initiatives (--new flag):**

```
## Groove Items Created

**Title:** [Initiative Title]
**Type:** New Initiative (strategic bet)

**Groove Initiative:** [INIT-XXX]
- URL: https://groove.spotify.net/initiative/[INIT-XXX]

**Groove DoD:** [DOD-ID]
- URL: https://groove.spotify.net/definition-of-done/[DOD-ID]

**Groove Epic:** [EPIC-ID]
- URL: https://groove.spotify.net/epic/[EPIC-ID]
- **Synced Jira Epic:** [FTI-YYY] (auto-created via Groove sync)

No original Jira ticket — the Epic sync created FTI-YYY.
```

## Arguments

**Enhancement Mode:**
- `<FTI-XXX>` - The existing Jira ticket number (e.g., `FTI-123`)
- `--parent INIT-XXX` - Optional. Override parent initiative (default: INIT-816)

**New Initiative Mode:**
- `--new "Title"` - Create a new Initiative with the given title
- Will prompt for description interactively

**Common:**
- `--dry-run` - Preview what would be created without making changes

## Example Usage

```
# Enhancement mode: DoD + Epic under INIT-816, updates existing FTI ticket
/link-groove FTI-123
/link-groove FTI-456 --parent INIT-999

# New Initiative mode: creates Initiative → DoD → Epic (Epic syncs to create new FTI)
/link-groove --new "Saved Searches Platform"
/link-groove --new "Revenue Reconciliation v2" --dry-run
```

## Groove Terminology

| Groove Term | Jira Align Equivalent |
|-------------|----------------------|
| Initiative | Epic |
| DoD (Definition of Done) | Capability |
| Epic | Feature |

## Error Handling

- If Jira credentials are missing, show setup instructions
- If gcloud auth fails, prompt user to run `gcloud auth login`
- If Groove API returns an error, display the error message
- If the ticket doesn't exist, inform the user
