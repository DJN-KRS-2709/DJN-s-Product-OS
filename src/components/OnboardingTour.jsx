import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { X, ChevronRight, ChevronLeft, Rocket, LayoutDashboard, Terminal, Calendar, MessageSquare, BarChart3, FolderOpen, Sparkles, Send, CheckSquare, Target, Link, FileText, PenTool } from 'lucide-react'

const TOUR_STEPS = [
  {
    id: 'welcome',
    target: null,
    title: 'Welcome to PM OS',
    content: 'Your AI-native product management operating system. Claude is built in to help you work faster.',
    icon: Rocket,
    position: 'center',
    route: '/',
    terminalOpen: false
  },
  {
    id: 'terminal-nav',
    target: '[data-tour="terminal"]',
    title: 'Your AI PM Copilot',
    content: 'Claude lives in the terminal. Click here or press Ctrl+` to open it anytime.',
    icon: Terminal,
    position: 'right',
    route: '/',
    terminalOpen: false
  },
  {
    id: 'terminal-panel',
    target: '[data-tour="terminal-panel"]',
    fallbackTarget: '[data-tour="terminal"]',
    title: 'The Terminal',
    content: 'This is where you chat with Claude. Ask questions, draft PRDs, analyze data, or get PM advice.',
    icon: Terminal,
    position: 'left',
    route: '/',
    terminalOpen: true
  },
  {
    id: 'terminal-maximize',
    target: '[data-tour="terminal-maximize"]',
    fallbackTarget: '[data-tour="terminal-actions"]',
    title: 'Maximize & Minimize',
    content: 'Click here to maximize the terminal for focused work. Press Esc or click again to restore.',
    icon: Terminal,
    position: 'left',
    route: '/',
    terminalOpen: true
  },
  {
    id: 'dashboard',
    target: '[data-tour="dashboard"]',
    title: 'Dashboard',
    content: 'Your home base. See active bets, upcoming meetings, and quick stats at a glance.',
    icon: LayoutDashboard,
    position: 'right',
    route: '/',
    terminalOpen: false
  },
  {
    id: 'meeting-prepare',
    target: '[data-tour="meeting-prepare"]',
    fallbackTarget: '[data-tour="calendar-widget"]',
    title: 'AI Meeting Prep',
    content: 'Click "Prepare" on any meeting to have Claude brief you with talking points, questions, and context.',
    icon: Sparkles,
    position: 'left',
    route: '/',
    terminalOpen: true,
    action: 'click-prepare'
  },
  {
    id: 'domains',
    target: '[data-tour="domains"]',
    title: 'Domains & Bets',
    content: 'Your product domains and active bets. Each bet is a timeboxed experiment with hypothesis, PRD, and evidence.',
    icon: FolderOpen,
    position: 'right',
    route: '/',
    terminalOpen: false
  },
  {
    id: 'domains-ai',
    target: '[data-tour="domains"]',
    title: 'Just Tell Claude',
    content: 'Have a new idea? Just tell Claude: "I\'m thinking about [idea]" - it will help you shape it into a testable bet.',
    icon: Sparkles,
    position: 'right',
    route: '/',
    terminalOpen: false
  },
  {
    id: 'reports-nav',
    target: '[data-tour="reports"]',
    title: 'Reports & Jira',
    content: 'Let\'s see how to send updates to Jira and link bets to Groove.',
    icon: Send,
    position: 'right',
    route: '/',
    terminalOpen: false
  },
  {
    id: 'reports-list',
    target: '[data-tour="report-list"]',
    fallbackTarget: '[data-tour="report-page"]',
    title: 'Your Active Bets',
    content: 'All bets are listed here with their Jira and Groove links. Unlinked bets show "Link to Groove".',
    icon: FileText,
    position: 'right',
    route: '/updates',
    terminalOpen: false
  },
  {
    id: 'reports-groove',
    target: '[data-tour="report-groove-btn"]',
    fallbackTarget: '[data-tour="report-item-first"], [data-tour="report-list"], [data-tour="report-page"]',
    title: 'Link to Groove',
    content: 'Click "Link to Groove" on any bet to connect it. This creates a DoD + Epic that auto-syncs to Jira.',
    icon: Link,
    position: 'right',
    route: '/updates',
    terminalOpen: false
  },
  {
    id: 'reports-send',
    target: '[data-tour="report-send"]',
    fallbackTarget: '[data-tour="report-controls"], [data-tour="report-page"]',
    title: 'Send Jira Updates',
    content: 'Select bets and click "Send Updates" to post status updates as Jira comments. Use "Dry Run" to preview.',
    icon: Send,
    position: 'right',
    route: '/updates',
    terminalOpen: false
  },
  {
    id: 'tasks-nav',
    target: '[data-tour="tasks"]',
    title: 'Task Board',
    content: 'Manage your work with a Kanban board. Let\'s take a look.',
    icon: CheckSquare,
    position: 'right',
    route: '/',
    terminalOpen: false
  },
  {
    id: 'tasks-board',
    target: '[data-tour="task-board"]',
    fallbackTarget: '[data-tour="tasks"]',
    title: 'Your Tasks',
    content: 'Drag tasks between columns to update status. In Progress, Up Next, Blocked, and Done.',
    icon: CheckSquare,
    position: 'left',
    route: '/tasks',
    terminalOpen: false
  },
  {
    id: 'tasks-ai',
    target: '[data-tour="task-first"]',
    fallbackTarget: '[data-tour="task-board"]',
    title: 'Work on Tasks with AI',
    content: 'Click any task to open it in the terminal. Claude will help you break it down, plan next steps, and make progress.',
    icon: Sparkles,
    position: 'left',
    route: '/tasks',
    terminalOpen: true,
    action: 'click-task'
  },
  {
    id: 'slack-nav',
    target: '[data-tour="updates"]',
    title: 'Updates',
    content: 'Send updates to Slack and Jira. See DMs and mentions in one place. Let\'s take a look.',
    icon: MessageSquare,
    position: 'right',
    route: '/',
    terminalOpen: false
  },
  {
    id: 'slack-inbox',
    target: '[data-tour="slack-inbox"]',
    fallbackTarget: '[data-tour="updates"]',
    title: 'Your Inbox',
    content: 'Recent DMs and mentions appear here. Click any message to expand and reply.',
    icon: MessageSquare,
    position: 'right',
    route: '/updates',
    terminalOpen: false
  },
  {
    id: 'slack-ai',
    target: '[data-tour="slack-message-first"]',
    fallbackTarget: '[data-tour="slack-inbox"]',
    title: 'AI Reply Suggestions',
    content: 'Click a message to expand it, then "Suggest Reply" to have Claude draft a response using context from your bets.',
    icon: Sparkles,
    position: 'right',
    route: '/updates',
    terminalOpen: true,
    action: 'click-slack-message'
  },
  {
    id: 'metrics',
    target: '[data-tour="metrics"]',
    title: 'Metrics Dashboard',
    content: 'Connect to BigQuery for product metrics. Ask Claude: "What does this data tell us?"',
    icon: BarChart3,
    position: 'right',
    route: '/',
    terminalOpen: false
  },
  {
    id: 'diagrams-nav',
    target: '[data-tour="diagrams"]',
    title: 'Diagrams',
    content: 'Sketch architecture diagrams, flowcharts, and wireframes. Let\'s take a look.',
    icon: PenTool,
    position: 'right',
    route: '/',
    terminalOpen: false
  },
  {
    id: 'diagrams-page',
    target: '.excalidraw',
    fallbackTarget: '[data-tour="diagrams"]',
    title: 'Excalidraw Canvas',
    content: 'Draw architecture diagrams, flowcharts, wireframes, and more. Great for explaining ideas visually.',
    icon: PenTool,
    position: 'left',
    route: '/draw',
    terminalOpen: false
  },
  {
    id: 'diagrams-ai',
    target: '.excalidraw',
    fallbackTarget: '[data-tour="diagrams"]',
    title: 'Paste into Claude',
    content: 'Copy your diagram (Cmd+C) and paste it into Claude. Ask to add it to a PRD, explain it, or get feedback on the architecture.',
    icon: Sparkles,
    position: 'left',
    route: '/draw',
    terminalOpen: true,
    action: 'demo-diagram-paste'
  },
  {
    id: 'finish',
    target: '[data-tour="terminal-panel"]',
    fallbackTarget: '[data-tour="terminal"]',
    title: 'Let\'s Get Started!',
    content: 'Tell Claude about the initiative or product area you\'re working on. This helps it give you relevant advice.',
    icon: Sparkles,
    position: 'left',
    route: '/',
    terminalOpen: true,
    action: 'start-initiative'
  }
]

// Tooltip height estimate for positioning
const TOOLTIP_HEIGHT = 280
const TOOLTIP_WIDTH = 340
const VIEWPORT_PADDING = 20

function OnboardingTour({ onComplete, openTerminal, closeTerminal }) {
  const [currentStep, setCurrentStep] = useState(0)
  const [spotlightStyle, setSpotlightStyle] = useState({})
  const [tooltipStyle, setTooltipStyle] = useState({})
  const [isAnimating, setIsAnimating] = useState(false)
  const [isNavigating, setIsNavigating] = useState(false)
  const tooltipRef = useRef(null)
  const navigate = useNavigate()
  const location = useLocation()

  const step = TOUR_STEPS[currentStep]
  const isFirstStep = currentStep === 0
  const isLastStep = currentStep === TOUR_STEPS.length - 1

  // Navigate to the correct route for this step
  useEffect(() => {
    if (step.route && location.pathname !== step.route) {
      setIsNavigating(true)
      navigate(step.route)
    }
  }, [step.route, navigate])

  // Clear isNavigating when we arrive at the correct route
  useEffect(() => {
    if (step.route && location.pathname === step.route && isNavigating) {
      const timer = setTimeout(() => {
        setIsNavigating(false)
      }, 300)
      return () => clearTimeout(timer)
    }
  }, [step.route, location.pathname, isNavigating])

  // Open/close terminal based on step
  useEffect(() => {
    if (step.terminalOpen) {
      openTerminal?.()
    } else {
      closeTerminal?.()
    }
  }, [step.terminalOpen, openTerminal, closeTerminal])

  // Handle step actions (like clicking a task, prepare button, or slack message)
  useEffect(() => {
    if (isNavigating) return

    if (step.action === 'click-task') {
      // Dispatch event to open terminal with a demo task
      const timer = setTimeout(() => {
        window.dispatchEvent(new CustomEvent('open-claude-task', {
          detail: {
            task: {
              title: 'Cost Allocation Self-Serve UI',
              domain: 'financial-platform',
              context: 'Enable teams to manage their own cost allocations without Finance support',
              subtasks: [
                { done: true, text: 'Design approval flow wireframes' },
                { done: true, text: 'Build allocation preview component' },
                { done: false, text: 'Implement validation rules' }
              ]
            },
            prompt: `Help me work on this task:

**Cost Allocation Self-Serve UI**
Domain: financial-platform
Context: Enable teams to manage their own cost allocations without Finance support
Subtasks:
- [x] Design approval flow wireframes
- [x] Build allocation preview component
- [ ] Implement validation rules

What should I focus on first?`
          }
        }))
      }, 400)
      return () => clearTimeout(timer)
    }

    if (step.action === 'click-prepare') {
      // Dispatch event to open terminal with meeting prep
      const timer = setTimeout(() => {
        window.dispatchEvent(new CustomEvent('open-claude-meeting', {
          detail: {
            meeting: {
              summary: 'Cost Allocation Review',
              start: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
              attendees: ['Finance Team', 'Platform Eng']
            },
            prompt: `Help me prepare for this meeting:

**Cost Allocation Review**
Time: In 2 hours
Attendees: Finance Team, Platform Eng

Context: We're reviewing the self-serve cost allocation feature with stakeholders.

What should I prepare? What questions might come up?`
          }
        }))
      }, 400)
      return () => clearTimeout(timer)
    }

    if (step.action === 'click-slack-message') {
      // Dispatch event to open terminal with slack reply suggestion
      const timer = setTimeout(() => {
        window.dispatchEvent(new CustomEvent('open-claude-slack', {
          detail: {
            message: {
              userName: 'Sarah Chen',
              text: 'Hey! Quick question about the cost allocation feature - can teams set up recurring allocations or is it one-time only?'
            },
            prompt: `Help me reply to this Slack message:

**From:** Sarah Chen
**Message:** "Hey! Quick question about the cost allocation feature - can teams set up recurring allocations or is it one-time only?"

Draft a helpful response based on the current feature scope.`
          }
        }))
      }, 400)
      return () => clearTimeout(timer)
    }

    if (step.action === 'demo-diagram-paste') {
      // Dispatch event to show diagram paste workflow
      const timer = setTimeout(() => {
        window.dispatchEvent(new CustomEvent('open-claude-task', {
          detail: {
            task: { title: 'Diagram to PRD' },
            prompt: `I've drawn an architecture diagram for the cost allocation feature.

[Diagram would be pasted here - copy from Excalidraw with Cmd+C]

Please:
1. Describe what this diagram shows
2. Add it to the PRD with a caption
3. Suggest any missing components or connections`
          }
        }))
      }, 400)
      return () => clearTimeout(timer)
    }

    if (step.action === 'start-initiative') {
      // Dispatch event to prompt user about their initiative
      const timer = setTimeout(() => {
        window.dispatchEvent(new CustomEvent('open-claude-initiative', {
          detail: {
            prompt: `Tell me about the initiative or product area you're working on.

For example:
- "I'm working on improving our checkout conversion rate"
- "I'm building a new self-serve analytics feature"
- "I'm leading cost optimization for our infrastructure"

What are you focused on?`
          }
        }))
      }, 400)
      return () => clearTimeout(timer)
    }
  }, [step.action, isNavigating, currentStep])

  const calculatePositions = useCallback(() => {
    if (!step.target) {
      // Center modal for welcome/finish step
      setSpotlightStyle({ display: 'none' })
      setTooltipStyle({
        position: 'fixed',
        top: '50%',
        left: '50%',
        transform: 'translate(-50%, -50%)'
      })
      return
    }

    // Try primary target, then fallback(s)
    let targetEl = document.querySelector(step.target)
    if (!targetEl && step.fallbackTarget) {
      // Try each fallback selector in order
      const fallbacks = step.fallbackTarget.split(', ')
      for (const fallback of fallbacks) {
        targetEl = document.querySelector(fallback.trim())
        if (targetEl) break
      }
    }

    if (!targetEl) {
      // If target not found, center the tooltip
      console.warn(`Tour target not found: ${step.target}`)
      setSpotlightStyle({ display: 'none' })
      setTooltipStyle({
        position: 'fixed',
        top: '50%',
        left: '50%',
        transform: 'translate(-50%, -50%)'
      })
      return
    }

    const rect = targetEl.getBoundingClientRect()
    const padding = 8
    const viewportHeight = window.innerHeight
    const viewportWidth = window.innerWidth

    // Spotlight position
    setSpotlightStyle({
      display: 'block',
      top: rect.top - padding,
      left: rect.left - padding,
      width: rect.width + padding * 2,
      height: rect.height + padding * 2
    })

    // Calculate tooltip position with viewport bounds checking
    const tooltipPadding = 16
    let tooltipTop, tooltipLeft

    switch (step.position) {
      case 'right':
        tooltipLeft = rect.right + tooltipPadding
        tooltipTop = rect.top

        // If tooltip would go off right edge, position to left instead
        if (tooltipLeft + TOOLTIP_WIDTH > viewportWidth - VIEWPORT_PADDING) {
          tooltipLeft = rect.left - TOOLTIP_WIDTH - tooltipPadding
        }
        break

      case 'bottom':
        tooltipLeft = rect.left
        tooltipTop = rect.bottom + tooltipPadding

        // If tooltip would go off bottom, position above instead
        if (tooltipTop + TOOLTIP_HEIGHT > viewportHeight - VIEWPORT_PADDING) {
          tooltipTop = rect.top - TOOLTIP_HEIGHT - tooltipPadding
        }
        break

      case 'left':
        tooltipLeft = rect.left - TOOLTIP_WIDTH - tooltipPadding
        tooltipTop = rect.top
        break

      default:
        setTooltipStyle({
          position: 'fixed',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)'
        })
        return
    }

    // Clamp tooltip to viewport bounds
    tooltipTop = Math.max(VIEWPORT_PADDING, Math.min(tooltipTop, viewportHeight - TOOLTIP_HEIGHT - VIEWPORT_PADDING))
    tooltipLeft = Math.max(VIEWPORT_PADDING, Math.min(tooltipLeft, viewportWidth - TOOLTIP_WIDTH - VIEWPORT_PADDING))

    setTooltipStyle({
      position: 'fixed',
      top: tooltipTop,
      left: tooltipLeft,
      transform: 'none',
      maxHeight: viewportHeight - VIEWPORT_PADDING * 2,
      overflowY: 'auto'
    })
  }, [step])

  useEffect(() => {
    // Delay calculation if navigating
    if (isNavigating) return

    // Small delay to ensure DOM is ready after navigation
    const timer = setTimeout(() => {
      calculatePositions()
    }, 100)

    // Recalculate on resize
    const handleResize = () => calculatePositions()
    window.addEventListener('resize', handleResize)

    return () => {
      clearTimeout(timer)
      window.removeEventListener('resize', handleResize)
    }
  }, [calculatePositions, currentStep, isNavigating])

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onComplete()
      } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
        if (!isLastStep) {
          handleNext()
        } else {
          onComplete()
        }
      } else if (e.key === 'ArrowLeft') {
        if (!isFirstStep) {
          handleBack()
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isFirstStep, isLastStep, onComplete])

  const handleNext = () => {
    if (isAnimating || isNavigating) return
    setIsAnimating(true)
    setTimeout(() => {
      setCurrentStep(prev => prev + 1)
      setIsAnimating(false)
    }, 150)
  }

  const handleBack = () => {
    if (isAnimating || isNavigating) return
    setIsAnimating(true)
    setTimeout(() => {
      setCurrentStep(prev => prev - 1)
      setIsAnimating(false)
    }, 150)
  }

  const handleComplete = () => {
    // Keep terminal open if we're on the final step (initiative prompt)
    // Otherwise close it
    if (!isLastStep) {
      closeTerminal?.()
    }
    navigate('/')
    onComplete()
  }

  const Icon = step.icon

  return (
    <div className="tour-overlay" role="dialog" aria-modal="true" aria-label="Onboarding tour">
      {/* Spotlight cutout */}
      <div
        className="tour-spotlight"
        style={spotlightStyle}
      />

      {/* Tooltip */}
      <div
        ref={tooltipRef}
        className={`tour-tooltip ${isAnimating || isNavigating ? 'tour-tooltip-animating' : ''} ${step.position === 'center' ? 'tour-tooltip-center' : ''}`}
        style={tooltipStyle}
      >
        <button
          className="tour-close"
          onClick={handleComplete}
          aria-label="Skip tour"
        >
          <X size={18} />
        </button>

        <div className="tour-icon">
          <Icon size={24} />
        </div>

        <h3 className="tour-title">{step.title}</h3>
        <p className="tour-content">{step.content}</p>

        <div className="tour-footer">
          <span className="tour-progress">{currentStep + 1} / {TOUR_STEPS.length}</span>

          <div className="tour-actions">
            {!isFirstStep && (
              <button className="tour-btn tour-btn-secondary" onClick={handleBack} disabled={isNavigating}>
                <ChevronLeft size={16} />
                Back
              </button>
            )}
            {isFirstStep && (
              <button className="tour-btn tour-btn-skip" onClick={handleComplete}>
                Skip tour
              </button>
            )}
            <button
              className="tour-btn tour-btn-primary"
              onClick={isLastStep ? handleComplete : handleNext}
              disabled={isNavigating}
            >
              {isLastStep ? (
                <>
                  Get Started
                  <Sparkles size={16} />
                </>
              ) : (
                <>
                  Next
                  <ChevronRight size={16} />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export default OnboardingTour
