---
description: "Create Groove Initiative and DoD from a Jira FTI ticket"
argument-hint: "<FTI-XXX> [--parent INIT-XXX] [--dry-run]"
allowed-tools: ["Bash(curl:*)", "Bash(gcloud:*)", "Bash(source:*)"]
---

# Groove Linking Skill

Create a Groove Initiative and Definition of Done (DoD) from a Jira FTI ticket.

## Configuration

- **Groove API Endpoint:** `https://work-graph-internal.spotify.net/graphql`
- **Service Account:** `fine-project@fine-pm-em-staff.iam.gserviceaccount.com`
- **Default Parent Initiative:** `INIT-816` (FinE Enhancements)
- **Jira Instance:** `spotify.atlassian.net`
- **Jira Project:** `FTI`

## Instructions

### 1. Validate Input

- Parse the FTI ticket number from the argument (e.g., `FTI-123`)
- If no ticket provided, prompt the user for one
- Parse optional flags:
  - `--parent INIT-XXX` - Override parent initiative (default: INIT-816)
  - `--dry-run` - Preview what would be created without actually creating

### 2. Load Jira Credentials

Load credentials from the workspace environment:

```bash
source /Users/jamals/workspace/ui/.env.local
```

Required variables:
- `JIRA_EMAIL` - Jira account email
- `JIRA_API_TOKEN` - Jira API token

If credentials are missing, inform the user and exit.

### 3. Fetch Jira Ticket Details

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

### 4. Generate Groove Token

Get an access token via service account impersonation:

```bash
TOKEN=$(gcloud auth print-access-token \
  --impersonate-service-account=fine-project@fine-pm-em-staff.iam.gserviceaccount.com)
```

### 5. Create Groove Initiative

If `--dry-run`, skip this step and show what would be created.

```bash
curl -s -X POST https://work-graph-internal.spotify.net/graphql \
  -H "spotify-service-identity: $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "query": "mutation CreateInitiative($input: CreateInitiativeInput!) { createInitiative(input: $input) { initiative { id title } } }",
    "variables": {
      "input": {
        "title": "[TICKET_SUMMARY]",
        "description": "[TICKET_DESCRIPTION]\n\nJira: https://spotify.atlassian.net/browse/FTI-XXX",
        "status": "DRAFT"
      }
    }
  }'
```

Extract the created `initiative.id` from the response.

### 6. Create Groove DoD

Create a Definition of Done linked to the Initiative (or parent initiative if specified):

```bash
curl -s -X POST https://work-graph-internal.spotify.net/graphql \
  -H "spotify-service-identity: $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "query": "mutation CreateDefinitionOfDone($input: CreateDefinitionOfDoneInput!) { createDefinitionOfDone(input: $input) { definitionOfDone { id title } } }",
    "variables": {
      "input": {
        "title": "[TICKET_SUMMARY]: MVP",
        "description": "Definition of Done for [TICKET_SUMMARY]\n\nJira: https://spotify.atlassian.net/browse/FTI-XXX",
        "initiativeId": "[INITIATIVE_ID or PARENT_INITIATIVE]"
      }
    }
  }'
```

Extract the created `definitionOfDone.id` from the response.

### 7. Update Jira Ticket with Groove Links

Add a comment to the Jira ticket with the Groove links:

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
            }
          ]
        }
      ]
    }
  }' \
  "https://spotify.atlassian.net/rest/api/3/issue/FTI-XXX/comment"
```

### 8. Output Summary

Display a summary of what was created:

```
## Groove Items Created

**Jira Ticket:** FTI-XXX
**Title:** [Ticket Summary]

**Groove Initiative:** [INIT-ID]
- URL: https://groove.spotify.net/initiative/[INIT-ID]

**Groove DoD:** [DOD-ID]
- URL: https://groove.spotify.net/definition-of-done/[DOD-ID]
- Parent Initiative: [INIT-816 or custom]

Jira ticket has been updated with Groove links.
```

## Arguments

- `<FTI-XXX>` - Required. The Jira ticket number (e.g., `FTI-123`)
- `--parent INIT-XXX` - Optional. Override the parent initiative (default: INIT-816)
- `--dry-run` - Optional. Preview what would be created without making changes

## Example Usage

```
/link-groove FTI-123                      # Create Initiative and DoD for FTI-123
/link-groove FTI-456 --parent INIT-999    # Use custom parent initiative
/link-groove FTI-789 --dry-run            # Preview without creating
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
