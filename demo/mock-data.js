// Mock Data for PM OS Demo
// This file contains comprehensive test data to illustrate how PM OS works

const MOCK_DATA = {
  // Domains
  domains: [
    {
      name: 'financial-platform',
      path: '/domains/financial-platform',
      goals: [
        { id: 'fp-g1', title: 'Reduce reconciliation time by 50%', description: 'Automate manual reconciliation processes' },
        { id: 'fp-g2', title: 'Real-time financial visibility', description: 'Enable real-time revenue and cost tracking' },
        { id: 'fp-g3', title: 'Self-serve operations', description: 'Allow finance teams to handle adjustments without engineering' }
      ],
      activeBets: ['self-serve-cost-allocation', 'automated-reconciliation', 'booking-automation-v2']
    },
    {
      name: 'monetization',
      path: '/domains/monetization',
      goals: [
        { id: 'm-g1', title: 'Revenue attribution accuracy', description: 'Improve attribution to within 1% accuracy' },
        { id: 'm-g2', title: 'Launch velocity', description: 'Reduce time to launch new pricing from 8 weeks to 2 weeks' }
      ],
      activeBets: ['revenue-dashboard', 'pricing-configurator']
    },
    {
      name: 'compliance',
      path: '/domains/compliance',
      goals: [
        { id: 'c-g1', title: 'SOX compliance automation', description: 'Automate 80% of SOX controls' },
        { id: 'c-g2', title: 'Audit readiness', description: 'Reduce audit prep time from 2 weeks to 2 days' }
      ],
      activeBets: ['sox-automation', 'audit-trail-v2']
    }
  ],

  // Active Bets
  bets: [
    {
      name: 'Self-Serve Cost Allocation',
      slug: 'self-serve-cost-allocation',
      domain: 'financial-platform',
      path: '/domains/financial-platform/01_active_bets/self-serve-cost-allocation',
      priority: 1,
      owner: 'jamals',
      phase: 'Discovery',
      goalId: 'fp-g3',
      goalTitle: 'Self-serve operations',
      jiraTicket: 'FTI-142',
      grooveEpic: 'EPIC-2847',
      grooveDoD: 'DOD-891',
      files: {
        hypothesis: `# Hypothesis: Self-Serve Cost Allocation

## Core Hypothesis
Finance teams can allocate costs to business units without engineering support if we provide a guided, rule-based configuration interface.

## Assumptions
1. 80% of cost allocation rules follow predictable patterns
2. Finance users are comfortable with spreadsheet-like interfaces
3. Current manual process takes 2-3 days per allocation cycle

## Expected Outcomes
- Reduce cost allocation cycle time from 3 days to 4 hours
- Eliminate 90% of engineering tickets for allocation changes
- Improve allocation accuracy through validation rules

## Disproof Conditions
- If users cannot define valid allocation rules without training
- If edge cases exceed 30% of total allocations
- If error rates increase compared to manual process`,

        problem_frame: `# Problem Frame: Self-Serve Cost Allocation

## Current State
- Finance teams submit tickets for every cost allocation change
- Average turnaround: 3-5 business days
- Engineering manually updates allocation configs
- No visibility into allocation logic for finance

## Desired State
- Finance defines allocation rules through UI
- Immediate preview of allocation results
- Audit trail of all changes
- Zero engineering involvement for standard cases

## Constraints
- Must integrate with existing Netsuite data feeds
- Cannot modify core allocation engine
- Must maintain SOX compliance for audit trail
- Launch target: Q1 2026

## Open Questions
- How do we handle retroactive allocation changes?
- What's the approval workflow for high-value allocations?
- How do we migrate existing allocation rules?`,

        prd: `# PRD: Self-Serve Cost Allocation

## Problem
Finance teams cannot modify cost allocation rules without engineering support, creating a 3-5 day delay for routine changes and consuming 15% of FinE engineering capacity.

## Why Now
- Finance headcount freeze requires efficiency gains
- New business units launching Q2 need rapid allocation setup
- Audit findings highlighted lack of change documentation

## Goals
1. Enable finance to create/modify allocation rules without code
2. Reduce allocation change turnaround from 5 days to 4 hours
3. Provide audit trail for all allocation changes

## Non-Goals
- Replacing the core allocation engine
- Supporting real-time allocations
- Handling cross-entity allocations (future phase)

## Success Metrics
| Metric | Current | Target |
|--------|---------|--------|
| Change turnaround | 5 days | 4 hours |
| Engineering tickets/month | 45 | <5 |
| Allocation errors | 2.1% | <1% |

## Constraints
- Must use existing authentication (Okta)
- Must maintain SOX compliance
- Cannot exceed $50k additional infrastructure cost

## Risks
- Finance adoption may be slow without training
- Edge cases may still require engineering
- Netsuite rate limits may affect preview functionality

## Open Questions
1. Should we support multi-level approval workflows?
2. How do we handle allocation rule conflicts?
3. What's the rollback strategy for bad allocations?`,

        evidence: `# Evidence: Self-Serve Cost Allocation

## Supporting Evidence

### User Research (Jan 2026)
- Interviewed 8 finance managers across regions
- 100% expressed frustration with current turnaround time
- 6/8 said they would use a self-serve tool "immediately"

### Ticket Analysis
- 45 allocation-related tickets/month average
- 78% are routine changes (amount updates, new cost centers)
- Average resolution time: 4.2 business days

### Competitive Analysis
- Anaplan offers self-serve allocation (but $500k+ license)
- Workday has basic allocation UI
- No competitors offer Netsuite-native solution

## Contradicting Evidence

### Technical Concerns
- Engineering estimates 20% of allocations require custom logic
- Current allocation engine lacks validation APIs
- Performance concerns with large allocation previews

### User Skill Gaps
- 3/8 interviewees struggled with conditional logic concepts
- Finance team has no formal training on allocation methodology

## Open Questions
- Will power users create overly complex rules?
- How do we measure "allocation accuracy" objectively?`,

        status: `# Status: Self-Serve Cost Allocation

**Phase:** Discovery
**Owner:** @jamals
**Started:** 2026-01-15
**Target Launch:** Q1 2026

## Current Status
We've completed initial user research and are now designing the rule builder interface. Key insight: users want to see allocation results before committing.

## Milestones
- [x] User research complete (8 interviews)
- [x] Ticket analysis complete
- [x] Technical feasibility assessed
- [ ] UI mockups approved
- [ ] Prototype with finance pilot group
- [ ] Security review
- [ ] Launch to all finance users

## Blockers
None currently

## Recent Learnings
- Users prefer visual rule builders over text-based configs
- Preview functionality is "must have" not "nice to have"
- Need clear error messages for invalid allocation rules

## Links
**Groove DoD:** DOD-891
**Groove Epic:** EPIC-2847
**Jira Epic:** FTI-142
**Parent Initiative:** INIT-816`,

        decision_log: `# Decision Log: Self-Serve Cost Allocation

## 2026-01-28: Rule Builder Approach
**Decision:** Use visual node-based rule builder instead of spreadsheet-like interface
**Context:** User research showed preference for visual representation of allocation logic
**Alternatives Considered:**
1. Spreadsheet formula interface (rejected: too technical)
2. Natural language input (rejected: too ambiguous)
3. Visual node builder (selected)
**Rationale:** Visual builder provides clarity while handling complexity
**Owner:** @jamals

## 2026-01-20: Scope Definition
**Decision:** Exclude cross-entity allocations from v1
**Context:** Cross-entity allocations require tax review and add 6 weeks to timeline
**Rationale:** 85% of use cases are single-entity; deliver value faster
**Owner:** @jamals`,

        success_metrics: `# Success Metrics: Self-Serve Cost Allocation

## Primary Metrics

### Allocation Turnaround Time
- **Definition:** Time from allocation request to completion
- **Current Baseline:** 5 business days
- **Target:** 4 hours
- **Measurement:** Jira ticket timestamps

### Engineering Ticket Volume
- **Definition:** Monthly allocation-related engineering tickets
- **Current Baseline:** 45/month
- **Target:** <5/month
- **Measurement:** Jira query for 'allocation' label

## Secondary Metrics

### Allocation Error Rate
- **Definition:** % of allocations requiring correction
- **Current Baseline:** 2.1%
- **Target:** <1%
- **Measurement:** Finance reconciliation reports

### User Adoption
- **Definition:** % of eligible users who complete at least one allocation
- **Target:** 80% within 3 months of launch
- **Measurement:** Product analytics

## Leading Indicators
- Time spent in rule builder (engagement)
- Preview usage rate (confidence indicator)
- Help documentation views (complexity indicator)`
      }
    },
    {
      name: 'Real-Time Revenue Dashboard',
      slug: 'revenue-dashboard',
      domain: 'monetization',
      path: '/domains/monetization/01_active_bets/revenue-dashboard',
      priority: 2,
      owner: 'alexk',
      phase: 'Implementation',
      goalId: 'm-g1',
      goalTitle: 'Revenue attribution accuracy',
      jiraTicket: 'FTI-156',
      grooveEpic: 'EPIC-2901',
      files: {
        hypothesis: `# Hypothesis: Real-Time Revenue Dashboard

## Core Hypothesis
Product teams will make better monetization decisions if they can see revenue impact within hours instead of weeks.

## Assumptions
1. Current T+14 revenue visibility creates delayed decision-making
2. Product teams trust real-time estimates with clear confidence intervals
3. Revenue attribution can be computed incrementally

## Expected Outcomes
- Reduce decision cycle from 2 weeks to 2 days
- Improve A/B test velocity by 3x
- Catch revenue anomalies within 4 hours

## Disproof Conditions
- If real-time estimates deviate >10% from final reconciled numbers
- If product teams distrust the data and continue waiting for T+14
- If infrastructure costs exceed $200k/year`,

        problem_frame: `# Problem Frame: Real-Time Revenue Dashboard

## Current State
- Revenue data available at T+14 (14 days after transaction)
- Product teams wait 2+ weeks to assess experiment impact
- Revenue anomalies discovered during monthly close

## Desired State
- Estimated revenue visible within 4 hours
- Confidence intervals clearly communicated
- Automated anomaly detection and alerting

## Constraints
- Must integrate with existing data warehouse
- Cannot modify transaction processing pipeline
- Estimates must converge to final numbers within tolerance`,

        status: `# Status: Real-Time Revenue Dashboard

**Phase:** Implementation
**Owner:** @alexk
**Started:** 2025-11-01
**Target Launch:** Q1 2026

## Current Status
Core pipeline is built. Working on UI components and anomaly detection.

## Milestones
- [x] Data pipeline architecture approved
- [x] Streaming ingestion implemented
- [x] Estimation model validated (within 5% of final)
- [ ] Dashboard UI complete
- [ ] Anomaly detection tuned
- [ ] Rollout to pilot teams

## Links
**Groove Epic:** EPIC-2901
**Jira Epic:** FTI-156`
      }
    },
    {
      name: 'Automated Reconciliation',
      slug: 'automated-reconciliation',
      domain: 'financial-platform',
      path: '/domains/financial-platform/01_active_bets/automated-reconciliation',
      priority: 3,
      owner: 'sarahc',
      phase: 'Testing',
      goalId: 'fp-g1',
      goalTitle: 'Reduce reconciliation time by 50%',
      jiraTicket: 'FTI-134',
      grooveEpic: 'EPIC-2756',
      files: {
        hypothesis: `# Hypothesis: Automated Reconciliation

## Core Hypothesis
80% of reconciliation discrepancies follow predictable patterns that can be auto-resolved.

## Expected Outcomes
- Reduce manual reconciliation effort by 75%
- Improve month-end close cycle by 3 days
- Eliminate 95% of false positive discrepancies`,

        status: `# Status: Automated Reconciliation

**Phase:** Testing
**Owner:** @sarahc
**Started:** 2025-09-15

## Current Status
Auto-resolution rules deployed in staging. Running parallel with manual process.

## Milestones
- [x] Pattern analysis complete
- [x] Auto-resolution rules defined
- [x] Staging deployment
- [ ] Parallel run validation
- [ ] Production rollout

## Links
**Groove Epic:** EPIC-2756
**Jira Epic:** FTI-134`
      }
    },
    {
      name: 'Pricing Configurator',
      slug: 'pricing-configurator',
      domain: 'monetization',
      path: '/domains/monetization/01_active_bets/pricing-configurator',
      priority: 4,
      owner: 'jamals',
      phase: 'Discovery',
      goalId: 'm-g2',
      goalTitle: 'Launch velocity',
      files: {
        hypothesis: `# Hypothesis: Pricing Configurator

## Core Hypothesis
A unified pricing configuration system can reduce new pricing launch time from 8 weeks to 2 weeks.

## Expected Outcomes
- 75% reduction in pricing launch time
- Self-serve pricing changes for simple modifications
- Unified pricing logic across all products`,

        status: `# Status: Pricing Configurator

**Phase:** Discovery
**Owner:** @jamals
**Started:** 2026-01-20

## Current Status
Conducting stakeholder interviews to understand current pain points.`
      }
    },
    {
      name: 'SOX Automation',
      slug: 'sox-automation',
      domain: 'compliance',
      path: '/domains/compliance/01_active_bets/sox-automation',
      priority: 5,
      owner: 'jordanl',
      phase: 'Implementation',
      goalId: 'c-g1',
      goalTitle: 'SOX compliance automation',
      jiraTicket: 'FTI-167',
      files: {
        hypothesis: `# Hypothesis: SOX Automation

## Core Hypothesis
Automated control testing can replace 80% of manual SOX evidence collection.`,

        status: `# Status: SOX Automation

**Phase:** Implementation
**Owner:** @jordanl

## Current Status
Control automation framework in development.`
      }
    }
  ],

  // Tasks
  tasks: {
    inProgress: [
      {
        id: 't1',
        title: 'Design rule builder UI mockups',
        domain: 'financial-platform',
        owner: 'jamals',
        context: 'Self-Serve Cost Allocation',
        subtasks: [
          { done: true, text: 'Review competitor UIs' },
          { done: true, text: 'Create wireframes' },
          { done: false, text: 'Get feedback from design team' },
          { done: false, text: 'Iterate on feedback' }
        ]
      },
      {
        id: 't2',
        title: 'Build anomaly detection pipeline',
        domain: 'monetization',
        owner: 'alexk',
        context: 'Revenue Dashboard',
        subtasks: [
          { done: true, text: 'Define anomaly thresholds' },
          { done: false, text: 'Implement detection logic' },
          { done: false, text: 'Set up alerting' }
        ]
      }
    ],
    upNext: [
      {
        id: 't3',
        title: 'Write technical spec for allocation engine integration',
        domain: 'financial-platform',
        owner: 'jamals',
        context: 'Self-Serve Cost Allocation',
        subtasks: []
      },
      {
        id: 't4',
        title: 'Schedule pilot user training session',
        domain: 'financial-platform',
        owner: 'sarahc',
        context: 'Automated Reconciliation',
        subtasks: []
      },
      {
        id: 't5',
        title: 'Review pricing data model',
        domain: 'monetization',
        owner: 'jamals',
        context: 'Pricing Configurator',
        subtasks: []
      }
    ],
    blocked: [
      {
        id: 't6',
        title: 'Integrate with Netsuite API',
        domain: 'financial-platform',
        owner: 'jamals',
        context: 'Self-Serve Cost Allocation',
        blocker: 'Waiting for API credentials from IT',
        subtasks: []
      }
    ],
    done: [
      {
        id: 't7',
        title: 'Complete user research interviews',
        domain: 'financial-platform',
        owner: 'jamals',
        context: 'Self-Serve Cost Allocation',
        outcome: 'Interviewed 8 finance managers. Key insight: preview functionality is must-have.',
        subtasks: [
          { done: true, text: 'Schedule interviews' },
          { done: true, text: 'Conduct interviews' },
          { done: true, text: 'Synthesize findings' }
        ]
      },
      {
        id: 't8',
        title: 'Validate estimation model accuracy',
        domain: 'monetization',
        owner: 'alexk',
        context: 'Revenue Dashboard',
        outcome: 'Model achieves 95% accuracy within 4 hours, meeting target.',
        subtasks: []
      }
    ]
  },

  // Calendar Events - generated relative to current week so they always show
  calendarEvents: (() => {
    const today = new Date()
    const dayOfWeek = today.getDay() // 0=Sun, 1=Mon, ...
    const monday = new Date(today)
    monday.setDate(today.getDate() - (dayOfWeek === 0 ? 6 : dayOfWeek - 1))

    const makeDate = (dayOffset, hour, minute) => {
      const d = new Date(monday)
      d.setDate(monday.getDate() + dayOffset)
      d.setHours(hour, minute, 0, 0)
      return d.toISOString().replace('Z', '')
    }

    // dayOffset: 0=Mon, 1=Tue, 2=Wed, 3=Thu, 4=Fri
    // Use today's dayOffset so at least some meetings appear on the current day
    const todayOffset = dayOfWeek === 0 ? 6 : dayOfWeek - 1

    return [
      {
        id: 'e1',
        summary: 'Self-Serve Allocation Design Review',
        start: makeDate(todayOffset, 10, 0),
        end: makeDate(todayOffset, 11, 0),
        location: 'Room 4.12',
        hangoutLink: 'https://spotify.zoom.us/j/987654321',
        attendees: [
          { email: 'jamals@spotify.com', displayName: 'Jamal S', responseStatus: 'accepted' },
          { email: 'design@spotify.com', displayName: 'Design Team', responseStatus: 'accepted' }
        ]
      },
      {
        id: 'e2',
        summary: 'FinE Weekly Sync',
        start: makeDate(todayOffset, 14, 0),
        end: makeDate(todayOffset, 15, 0),
        location: 'Zoom',
        hangoutLink: 'https://spotify.zoom.us/j/123456789',
        attendees: [
          { email: 'jamals@spotify.com', displayName: 'Jamal S', responseStatus: 'accepted' },
          { email: 'alexk@spotify.com', displayName: 'Alex K', responseStatus: 'accepted' },
          { email: 'sarahc@spotify.com', displayName: 'Sarah C', responseStatus: 'tentative' }
        ]
      },
      {
        id: 'e3',
        summary: 'Revenue Dashboard Demo',
        start: makeDate(todayOffset, 16, 0),
        end: makeDate(todayOffset, 17, 0),
        location: 'Room 3.08',
        hangoutLink: 'https://spotify.zoom.us/j/555666777',
        attendees: []
      },
      {
        id: 'e4',
        summary: '1:1 with Manager',
        start: makeDate(todayOffset < 4 ? todayOffset + 1 : 0, 11, 0),
        end: makeDate(todayOffset < 4 ? todayOffset + 1 : 0, 11, 30),
        location: 'Room 2.01',
        hangoutLink: 'https://spotify.zoom.us/j/111222333',
        attendees: [
          { email: 'jamals@spotify.com', displayName: 'Jamal S', responseStatus: 'accepted' },
          { email: 'manager@spotify.com', displayName: 'Manager', responseStatus: 'accepted' }
        ]
      },
      {
        id: 'e5',
        summary: 'Product Review',
        start: makeDate(todayOffset < 3 ? todayOffset + 2 : 1, 10, 0),
        end: makeDate(todayOffset < 3 ? todayOffset + 2 : 1, 12, 0),
        location: 'Main Conference Room',
        hangoutLink: 'https://spotify.zoom.us/j/444555666',
        attendees: [
          { email: 'jamals@spotify.com', displayName: 'Jamal S', responseStatus: 'accepted' },
          { email: 'product-team@spotify.com', displayName: 'Product Team', responseStatus: 'accepted' }
        ]
      },
      {
        id: 'e6',
        summary: 'SOX Compliance Training',
        start: makeDate(todayOffset < 2 ? todayOffset + 3 : 2, 14, 0),
        end: makeDate(todayOffset < 2 ? todayOffset + 3 : 2, 16, 0),
        location: 'Training Center',
        attendees: []
      },
      {
        id: 'e7',
        summary: 'Pricing Strategy Workshop',
        start: makeDate(0, 9, 30),
        end: makeDate(0, 10, 30),
        location: 'Room 5.01',
        hangoutLink: 'https://spotify.zoom.us/j/888999000',
        attendees: [
          { email: 'jamals@spotify.com', displayName: 'Jamal S', responseStatus: 'accepted' },
          { email: 'pricing@spotify.com', displayName: 'Pricing Team', responseStatus: 'accepted' }
        ]
      },
      {
        id: 'e8',
        summary: 'Finance Ops Standup',
        start: makeDate(2, 9, 0),
        end: makeDate(2, 9, 15),
        location: 'Zoom',
        hangoutLink: 'https://spotify.zoom.us/j/333444555',
        attendees: [
          { email: 'jamals@spotify.com', displayName: 'Jamal S', responseStatus: 'accepted' },
          { email: 'finance-ops@spotify.com', displayName: 'Finance Ops', responseStatus: 'accepted' }
        ]
      },
      {
        id: 'e9',
        summary: 'Reconciliation Hub Sprint Planning',
        start: makeDate(3, 13, 0),
        end: makeDate(3, 14, 0),
        location: 'Room 3.02',
        hangoutLink: 'https://spotify.zoom.us/j/777888999',
        attendees: [
          { email: 'jamals@spotify.com', displayName: 'Jamal S', responseStatus: 'accepted' },
          { email: 'sarahc@spotify.com', displayName: 'Sarah C', responseStatus: 'accepted' }
        ]
      },
      {
        id: 'e10',
        summary: 'All-Hands: FinE Alliance Update',
        start: makeDate(4, 15, 0),
        end: makeDate(4, 16, 0),
        location: 'Town Square',
        hangoutLink: 'https://spotify.zoom.us/j/000111222',
        attendees: [
          { email: 'jamals@spotify.com', displayName: 'Jamal S', responseStatus: 'accepted' }
        ]
      }
    ]
  })(),

  // Slack Messages
  slackMessages: [
    {
      id: 'msg1',
      type: 'dm',
      channelId: 'D123456',
      channelName: 'Direct Message',
      text: 'Hey! Quick question about the cost allocation project - do you have bandwidth this week for a 30-min sync? I want to understand the technical constraints better before we finalize the designs.',
      userId: 'U001',
      userName: 'Sarah Chen',
      timestamp: Date.now() - 1000 * 60 * 30, // 30 mins ago
      unread: true
    },
    {
      id: 'msg2',
      type: 'mention',
      channelId: 'C789012',
      channelName: '#fine-engineering',
      text: '@jamals The revenue dashboard pipeline is throwing some errors in staging. Can you take a look when you get a chance? Logs are in Datadog.',
      userId: 'U002',
      userName: 'Alex Kim',
      timestamp: Date.now() - 1000 * 60 * 60 * 2, // 2 hours ago
      unread: true
    },
    {
      id: 'msg3',
      type: 'dm',
      channelId: 'D789012',
      channelName: 'Direct Message',
      text: 'Just finished the reconciliation parallel run analysis. Results look promising - auto-resolution matched manual decisions 94% of the time. Want to review the edge cases together?',
      userId: 'U003',
      userName: 'Jordan Lee',
      timestamp: Date.now() - 1000 * 60 * 60 * 5, // 5 hours ago
      unread: true
    },
    {
      id: 'msg4',
      type: 'mention',
      channelId: 'C456789',
      channelName: '#product-launches',
      text: '@jamals FYI - the pricing team is asking about timeline for the configurator. They want to know if it will be ready for the Q2 launches.',
      userId: 'U004',
      userName: 'Maya Patel',
      timestamp: Date.now() - 1000 * 60 * 60 * 24, // yesterday
      unread: false
    },
    {
      id: 'msg5',
      type: 'dm',
      channelId: 'D345678',
      channelName: 'Direct Message',
      text: 'Thanks for the help with the audit trail requirements! The auditors approved our approach. We\'re clear for the SOX automation work to proceed.',
      userId: 'U005',
      userName: 'Chris Wong',
      timestamp: Date.now() - 1000 * 60 * 60 * 48, // 2 days ago
      unread: false
    }
  ],

  // Slack Channels
  slackChannels: [
    { id: 'C001', name: 'fine-engineering', isPrivate: false, memberCount: 45 },
    { id: 'C002', name: 'fine-product', isPrivate: false, memberCount: 23 },
    { id: 'C003', name: 'product-launches', isPrivate: false, memberCount: 156 },
    { id: 'C004', name: 'finance-ops', isPrivate: true, memberCount: 12 },
    { id: 'C005', name: 'monetization', isPrivate: false, memberCount: 67 }
  ],

  // Metrics
  metrics: [
    {
      name: 'monthly_recurring_revenue',
      description: 'Total monthly recurring revenue across all subscription tiers',
      semanticModelName: 'revenue_model',
      dimensions: [
        { name: 'subscription_tier', description: 'Premium, Family, Duo, etc.', type: 'string' },
        { name: 'region', description: 'Geographic region', type: 'string' },
        { name: 'payment_method', description: 'Credit card, PayPal, etc.', type: 'string' }
      ],
      timeDimension: 'transaction_date',
      sampleData: [
        { month: 'Sep 2025', value: 1250000000 },
        { month: 'Oct 2025', value: 1285000000 },
        { month: 'Nov 2025', value: 1312000000 },
        { month: 'Dec 2025', value: 1356000000 },
        { month: 'Jan 2026', value: 1389000000 }
      ]
    },
    {
      name: 'cost_per_stream',
      description: 'Average cost per stream including royalties and infrastructure',
      semanticModelName: 'cost_model',
      dimensions: [
        { name: 'content_type', description: 'Music, Podcast, Audiobook', type: 'string' },
        { name: 'market', description: 'Geographic market', type: 'string' }
      ],
      timeDimension: 'report_date',
      sampleData: [
        { month: 'Sep 2025', value: 0.0034 },
        { month: 'Oct 2025', value: 0.0033 },
        { month: 'Nov 2025', value: 0.0032 },
        { month: 'Dec 2025', value: 0.0031 },
        { month: 'Jan 2026', value: 0.0030 }
      ]
    },
    {
      name: 'reconciliation_discrepancy_rate',
      description: 'Percentage of transactions with reconciliation discrepancies',
      semanticModelName: 'reconciliation_model',
      dimensions: [
        { name: 'discrepancy_type', description: 'Amount, Currency, Missing', type: 'string' },
        { name: 'source_system', description: 'Payment processor source', type: 'string' }
      ],
      timeDimension: 'reconciliation_date',
      sampleData: [
        { month: 'Sep 2025', value: 2.4 },
        { month: 'Oct 2025', value: 2.1 },
        { month: 'Nov 2025', value: 1.8 },
        { month: 'Dec 2025', value: 1.5 },
        { month: 'Jan 2026', value: 1.2 }
      ]
    },
    {
      name: 'allocation_processing_time',
      description: 'Average time to complete cost allocation cycle in hours',
      semanticModelName: 'operations_model',
      dimensions: [
        { name: 'allocation_type', description: 'Direct, Shared, Overhead', type: 'string' },
        { name: 'business_unit', description: 'Target business unit', type: 'string' }
      ],
      timeDimension: 'allocation_date',
      sampleData: [
        { month: 'Sep 2025', value: 72 },
        { month: 'Oct 2025', value: 68 },
        { month: 'Nov 2025', value: 64 },
        { month: 'Dec 2025', value: 60 },
        { month: 'Jan 2026', value: 56 }
      ]
    },
    {
      name: 'revenue_recognition_latency',
      description: 'Days from transaction to revenue recognition in financials',
      semanticModelName: 'revenue_model',
      dimensions: [
        { name: 'revenue_stream', description: 'Subscription, Advertising, Other', type: 'string' },
        { name: 'entity', description: 'Legal entity', type: 'string' }
      ],
      timeDimension: 'recognition_date',
      sampleData: [
        { month: 'Sep 2025', value: 14 },
        { month: 'Oct 2025', value: 12 },
        { month: 'Nov 2025', value: 10 },
        { month: 'Dec 2025', value: 8 },
        { month: 'Jan 2026', value: 6 }
      ]
    }
  ],

  // Activity Feed
  activity: [
    { icon: '📝', text: 'Updated hypothesis for Self-Serve Cost Allocation', time: '10 minutes ago' },
    { icon: '✅', text: 'Completed user research interviews (8/8)', time: '2 hours ago' },
    { icon: '💬', text: 'New message from Sarah Chen', time: '30 minutes ago' },
    { icon: '📊', text: 'Revenue Dashboard estimation model validated', time: 'Yesterday' },
    { icon: '🎯', text: 'Added new goal to financial-platform domain', time: 'Yesterday' },
    { icon: '📅', text: 'Scheduled design review for Feb 7', time: '2 days ago' }
  ],

  // Integration Status
  integrations: {
    googleCalendar: { authenticated: true, email: 'demo@example.com' },
    slack: { authenticated: true, teamName: 'Spotify', mode: 'oauth' },
    jira: { authenticated: true, email: 'demo@spotify.com' },
    groove: { authenticated: true }
  },

  // Strategy Documents
  strategy: [
    { name: 'FinE Alliance Strategy v4', path: '/00_strategy/alliance-strategy-v4.md' },
    { name: 'Platform Vision 2026', path: '/00_strategy/platform-vision-2026.md' },
    { name: 'AI Compatibility Roadmap', path: '/00_strategy/ai-compatibility.md' }
  ]
};

// Export for use in other files
if (typeof module !== 'undefined' && module.exports) {
  module.exports = MOCK_DATA;
}
