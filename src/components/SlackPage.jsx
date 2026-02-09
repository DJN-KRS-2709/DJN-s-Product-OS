import { useState, useEffect } from 'react'
import { MessageSquare, Send, Eye, Check, X, AlertCircle, Loader2, RefreshCw, Hash, Lock, Sparkles, Inbox, AtSign, Reply, Wand2, Key, Users, Zap, ThumbsUp, HelpCircle, Clock, Undo2 } from 'lucide-react'

const SLACK_PREFS_KEY = 'pm-os-slack-prefs'

// Bot approval status - set to true once Slack app is approved by workspace admins
const SLACK_BOT_APPROVED = false

// Demo inbox messages for onboarding tour
const getDemoInboxMessages = () => [
  {
    id: 'demo-1',
    type: 'dm',
    channelId: 'D123',
    channelName: 'Direct Message',
    userName: 'Sarah Chen',
    userImage: null,
    text: 'Hey! Quick question about the cost allocation feature - do we have an ETA for the self-serve UI? Finance is asking.',
    timestamp: Date.now() - 30 * 60 * 1000, // 30 mins ago
    permalink: '#'
  },
  {
    id: 'demo-2',
    type: 'mention',
    channelId: 'C456',
    channelName: 'product-fintech',
    userName: 'Alex Kim',
    userImage: null,
    text: '@you Can you review the revenue dashboard mockups when you get a chance? Posted them in the thread.',
    timestamp: Date.now() - 60 * 60 * 1000, // 1 hour ago
    permalink: '#'
  },
  {
    id: 'demo-3',
    type: 'dm',
    channelId: 'D789',
    channelName: 'Direct Message',
    userName: 'Jordan Lee',
    userImage: null,
    text: 'Thanks for the update on the reconciliation project. The stakeholders were happy with the progress!',
    timestamp: Date.now() - 2 * 60 * 60 * 1000, // 2 hours ago
    permalink: '#'
  }
]

const DEMO_CHANNELS = [
  { id: 'C001', name: 'product-fintech', isPrivate: false },
  { id: 'C002', name: 'fine-engineering', isPrivate: false },
  { id: 'C003', name: 'monetization-updates', isPrivate: false }
]

function SlackPage({ currentUser, demoMode, embedded = false }) {
  const [authenticated, setAuthenticated] = useState(false)
  const [teamName, setTeamName] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [activeTab, setActiveTab] = useState('updates')

  // Auth mode state
  const [authMode, setAuthMode] = useState('token') // 'token' or 'oauth'
  const [tokenAvailable, setTokenAvailable] = useState(false)
  const [oauthAvailable, setOauthAvailable] = useState(false)
  const [switchingMode, setSwitchingMode] = useState(false)

  // Channel state
  const [channels, setChannels] = useState([])
  const [loadingChannels, setLoadingChannels] = useState(false)

  // Bet updates state
  const [bets, setBets] = useState([])
  const [selectedBets, setSelectedBets] = useState(new Set())
  const [loadingBets, setLoadingBets] = useState(false)
  const [updateChannel, setUpdateChannel] = useState('')
  const [previewBet, setPreviewBet] = useState(null)
  const [regeneratingBet, setRegeneratingBet] = useState(null)
  const [refiningBet, setRefiningBet] = useState(null)
  const [refinePrompts, setRefinePrompts] = useState({})

  // Free-form message state
  const [freeformChannel, setFreeformChannel] = useState('')
  const [freeformMessage, setFreeformMessage] = useState('')
  const [refiningMessage, setRefiningMessage] = useState(false)
  const [freeformRefinePrompt, setFreeformRefinePrompt] = useState('')
  const [freeformUndoStack, setFreeformUndoStack] = useState([]) // Undo history for freeform

  // Thought leadership state
  const [tlChannel, setTlChannel] = useState('')
  const [tlTopic, setTlTopic] = useState('')
  const [tlPromptType, setTlPromptType] = useState('insight')
  const [tlDraft, setTlDraft] = useState('')
  const [generatingDraft, setGeneratingDraft] = useState(false)
  const [tlRefinePrompt, setTlRefinePrompt] = useState('')
  const [refiningTl, setRefiningTl] = useState(false)
  const [tlUndoStack, setTlUndoStack] = useState([]) // Undo history for TL draft

  // Send state
  const [sending, setSending] = useState(false)
  const [sendResult, setSendResult] = useState(null)
  const [duplicateWarning, setDuplicateWarning] = useState(null)

  // Inbox state
  const [inboxMessages, setInboxMessages] = useState([])
  const [loadingInbox, setLoadingInbox] = useState(false)
  const [selectedMessage, setSelectedMessage] = useState(null)
  const [replyDraft, setReplyDraft] = useState('')
  const [generatingReply, setGeneratingReply] = useState(false)
  const [replyRefinePrompt, setReplyRefinePrompt] = useState('')
  const [refiningReply, setRefiningReply] = useState(false)
  const [replyUndoStack, setReplyUndoStack] = useState([]) // Undo history for reply

  // Bet update undo state
  const [betUndoStacks, setBetUndoStacks] = useState({}) // { betName: [previous texts] }

  // Load preferences from localStorage
  useEffect(() => {
    const prefs = localStorage.getItem(SLACK_PREFS_KEY)
    if (prefs) {
      try {
        const parsed = JSON.parse(prefs)
        if (parsed.updateChannel) setUpdateChannel(parsed.updateChannel)
        if (parsed.freeformChannel) setFreeformChannel(parsed.freeformChannel)
        if (parsed.tlChannel) setTlChannel(parsed.tlChannel)
      } catch (e) {
        // Ignore parse errors
      }
    }
  }, [])

  // Save preferences when they change
  useEffect(() => {
    if (updateChannel || freeformChannel || tlChannel) {
      localStorage.setItem(SLACK_PREFS_KEY, JSON.stringify({
        updateChannel,
        freeformChannel,
        tlChannel
      }))
    }
  }, [updateChannel, freeformChannel, tlChannel])

  // Check auth status on mount (skip in demo mode)
  useEffect(() => {
    if (demoMode) {
      setAuthenticated(true)
      setTeamName('Demo Workspace')
      setInboxMessages(getDemoInboxMessages())
      setChannels(DEMO_CHANNELS)
      setLoading(false)
      setActiveTab('inbox')
      return
    }
    checkAuthStatus()
  }, [currentUser, demoMode])

  // Check for auth errors in URL
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const authError = params.get('auth_error')
    if (authError) {
      setError(`Authentication failed: ${authError}`)
      // Clear the URL params
      window.history.replaceState({}, '', '/updates')
    }
  }, [])

  const checkAuthStatus = async () => {
    if (!currentUser) return
    try {
      const res = await fetch(`/api/auth/slack/status?user=${currentUser}`)
      const data = await res.json()
      setAuthenticated(data.authenticated)
      setTeamName(data.teamName)
      setAuthMode(data.mode || 'token')
      setTokenAvailable(data.tokenAvailable || false)
      setOauthAvailable(data.oauthAvailable || false)
      if (data.authenticated) {
        fetchChannels()
        fetchBets()
        fetchInbox()
      }
    } catch (e) {
      setError('Failed to check authentication status')
    } finally {
      setLoading(false)
    }
  }

  const switchAuthMode = async (newMode) => {
    setSwitchingMode(true)
    try {
      const res = await fetch(`/api/auth/slack/mode?user=${currentUser}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: newMode, user: currentUser })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setAuthMode(newMode)
      // Re-check auth status after mode switch
      await checkAuthStatus()
    } catch (e) {
      setError(e.message)
    } finally {
      setSwitchingMode(false)
    }
  }

  const handleConnect = () => {
    window.location.href = `/api/auth/slack?user=${currentUser}`
  }

  const handleDisconnect = async () => {
    try {
      await fetch(`/api/auth/slack/logout?user=${currentUser}`, { method: 'POST' })
      setAuthenticated(false)
      setTeamName(null)
      setChannels([])
      setBets([])
    } catch (e) {
      setError('Failed to disconnect')
    }
  }

  const fetchChannels = async () => {
    setLoadingChannels(true)
    try {
      const res = await fetch(`/api/slack/channels?user=${currentUser}`)
      if (!res.ok) {
        if (res.status === 401) {
          setAuthenticated(false)
          return
        }
        throw new Error('Failed to fetch channels')
      }
      const data = await res.json()
      setChannels(data.channels)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoadingChannels(false)
    }
  }

  const fetchBets = async () => {
    setLoadingBets(true)
    try {
      const res = await fetch('/api/slack/bets')
      if (!res.ok) throw new Error('Failed to fetch bets')
      const data = await res.json()
      setBets(data.bets)
      setSelectedBets(new Set(data.bets.map(b => b.bet)))
    } catch (e) {
      setError(e.message)
    } finally {
      setLoadingBets(false)
    }
  }

  const regenerateUpdate = async (bet) => {
    setRegeneratingBet(bet.bet)
    try {
      // Save current text to undo stack before regenerating
      setBetUndoStacks(prev => ({
        ...prev,
        [bet.bet]: [...(prev[bet.bet] || []), bet.updateText]
      }))

      const res = await fetch('/api/slack/regenerate-update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domain: bet.domain,
          bet: bet.bet
        })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to regenerate update')

      // Update the bet in the list with the new update text
      setBets(prev => prev.map(b =>
        b.bet === bet.bet ? { ...b, updateText: data.updateText } : b
      ))
      // Show the preview
      setPreviewBet(bet.bet)
    } catch (e) {
      setError(e.message)
      // Remove the undo entry if regeneration failed
      setBetUndoStacks(prev => ({
        ...prev,
        [bet.bet]: (prev[bet.bet] || []).slice(0, -1)
      }))
    } finally {
      setRegeneratingBet(null)
    }
  }

  const refineUpdate = async (bet) => {
    const prompt = refinePrompts[bet.bet]
    if (!prompt?.trim()) return

    setRefiningBet(bet.bet)
    try {
      // Save current text to undo stack before refining
      setBetUndoStacks(prev => ({
        ...prev,
        [bet.bet]: [...(prev[bet.bet] || []), bet.updateText]
      }))

      const res = await fetch('/api/slack/refine-update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentUpdate: bet.updateText,
          prompt: prompt,
          betName: bet.bet,
          domain: bet.domain
        })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to refine update')

      // Update the bet in the list with the refined text
      setBets(prev => prev.map(b =>
        b.bet === bet.bet ? { ...b, updateText: data.updateText } : b
      ))
      // Clear the prompt
      setRefinePrompts(prev => ({ ...prev, [bet.bet]: '' }))
    } catch (e) {
      setError(e.message)
      // Remove the undo entry if refinement failed
      setBetUndoStacks(prev => ({
        ...prev,
        [bet.bet]: (prev[bet.bet] || []).slice(0, -1)
      }))
    } finally {
      setRefiningBet(null)
    }
  }

  const fetchInbox = async () => {
    setLoadingInbox(true)
    try {
      const res = await fetch(`/api/slack/inbox?user=${currentUser}`)
      if (!res.ok) {
        if (res.status === 401) {
          setAuthenticated(false)
          return
        }
        throw new Error('Failed to fetch inbox')
      }
      const data = await res.json()
      setInboxMessages(data.messages)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoadingInbox(false)
    }
  }

  const generateReply = async (message, replyType = 'default') => {
    setGeneratingReply(true)
    try {
      const res = await fetch('/api/slack/suggest-reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messageText: message.text,
          senderName: message.userName,
          channelType: message.type,
          replyType: replyType
        })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to generate reply')
      setReplyDraft(data.reply)
    } catch (e) {
      setError(e.message)
    } finally {
      setGeneratingReply(false)
    }
  }

  // Quick reply types for common responses
  const quickReplyTypes = [
    { id: 'acknowledge', label: 'Acknowledge', icon: ThumbsUp, description: 'Quick acknowledgment' },
    { id: 'clarify', label: 'Ask to Clarify', icon: HelpCircle, description: 'Request more details' },
    { id: 'schedule', label: 'Schedule Follow-up', icon: Clock, description: 'Suggest a meeting/call' },
    { id: 'default', label: 'Full Response', icon: Zap, description: 'Detailed AI response' }
  ]

  const sendReply = async (message) => {
    if (!replyDraft.trim()) return
    setSending(true)
    setSendResult(null)
    try {
      const res = await fetch(`/api/slack/reply?user=${currentUser}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: message.channelId,
          text: replyDraft,
          threadTs: message.threadTs || message.id
        })
      })
      const data = await res.json()
      if (!res.ok) {
        if (res.status === 401) {
          setAuthenticated(false)
          throw new Error('Session expired. Please reconnect.')
        }
        throw new Error(data.error || 'Failed to send reply')
      }

      // Record the sent reply
      await recordSentMessage('slack-reply', message.channelId, replyDraft)

      setSendResult({ success: true, message: 'Reply sent successfully!' })
      setReplyDraft('')
      setSelectedMessage(null)
      // Refresh inbox to show the reply
      fetchInbox()
    } catch (e) {
      setSendResult({ success: false, message: e.message })
    } finally {
      setSending(false)
    }
  }

  const toggleBet = (betName) => {
    setSelectedBets(prev => {
      const next = new Set(prev)
      if (next.has(betName)) {
        next.delete(betName)
      } else {
        next.add(betName)
      }
      return next
    })
  }

  const toggleAllBets = () => {
    if (selectedBets.size === bets.length) {
      setSelectedBets(new Set())
    } else {
      setSelectedBets(new Set(bets.map(b => b.bet)))
    }
  }

  const sendMessage = async (channel, text, options = {}) => {
    const { type = 'slack-message', betName = null, domain = null, skipDuplicateCheck = false } = options

    // Check for duplicates unless skipped (e.g., after user confirms)
    if (!skipDuplicateCheck) {
      const duplicateCheck = await checkForDuplicate(type, channel, text)
      if (duplicateCheck.hasSimilar) {
        const lastSent = duplicateCheck.similarMessages[0]
        const hoursAgo = Math.round((Date.now() - lastSent.timestamp) / (1000 * 60 * 60) * 10) / 10
        setDuplicateWarning({
          type,
          channel,
          text,
          betName,
          domain,
          lastSent,
          hoursAgo
        })
        return 'duplicate'
      }
    }

    setSending(true)
    setSendResult(null)
    setDuplicateWarning(null)
    try {
      const res = await fetch(`/api/slack/send?user=${currentUser}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel, text })
      })
      const data = await res.json()
      if (!res.ok) {
        if (res.status === 401) {
          setAuthenticated(false)
          throw new Error('Session expired. Please reconnect.')
        }
        throw new Error(data.error || 'Failed to send message')
      }

      // Record the sent message
      await recordSentMessage(type, channel, text, betName, domain)

      setSendResult({ success: true, message: 'Message sent successfully!' })
      return true
    } catch (e) {
      setSendResult({ success: false, message: e.message })
      return false
    } finally {
      setSending(false)
    }
  }

  // Force send after duplicate warning
  const confirmSendDuplicate = async () => {
    if (!duplicateWarning) return
    const { type, channel, text, betName, domain } = duplicateWarning
    setDuplicateWarning(null)
    const success = await sendMessage(channel, text, { type, betName, domain, skipDuplicateCheck: true })
    if (success === true) {
      // Clear form based on type
      if (type === 'slack-freeform') {
        setFreeformMessage('')
      } else if (type === 'slack-tl') {
        setTlDraft('')
        setTlTopic('')
      }
    }
  }

  const sendBetUpdates = async (skipDuplicateCheck = false) => {
    if (!updateChannel || selectedBets.size === 0) return

    const selectedBetsList = bets.filter(b => selectedBets.has(b.bet))
    const updates = selectedBetsList
      .map(b => `*${b.bet}* (${b.domain})\n${b.updateText}`)
      .join('\n\n---\n\n')

    const fullMessage = `*Product OS Status Updates*\n\n${updates}`
    const betNames = selectedBetsList.map(b => b.bet).join(', ')

    const result = await sendMessage(updateChannel, fullMessage, {
      type: 'slack-update',
      betName: betNames,
      skipDuplicateCheck
    })

    if (result === true) {
      // Optionally reset selection or show success
    }
  }

  const sendFreeformMessage = async (skipDuplicateCheck = false) => {
    if (!freeformChannel || !freeformMessage.trim()) return
    const result = await sendMessage(freeformChannel, freeformMessage, {
      type: 'slack-freeform',
      skipDuplicateCheck
    })
    if (result === true) {
      setFreeformMessage('')
    }
  }

  const refineMessage = async () => {
    if (!freeformMessage.trim() || !freeformRefinePrompt.trim()) return
    setRefiningMessage(true)
    try {
      // Save current text to undo stack before refining
      setFreeformUndoStack(prev => [...prev, freeformMessage])

      const res = await fetch('/api/slack/refine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: freeformMessage,
          prompt: freeformRefinePrompt
        })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to refine message')
      setFreeformMessage(data.refined)
      setFreeformRefinePrompt('')
    } catch (e) {
      setError(e.message)
      // Remove the undo entry if refinement failed
      setFreeformUndoStack(prev => prev.slice(0, -1))
    } finally {
      setRefiningMessage(false)
    }
  }

  const refineTlDraft = async () => {
    if (!tlDraft.trim() || !tlRefinePrompt.trim()) return
    setRefiningTl(true)
    try {
      // Save current text to undo stack before refining
      setTlUndoStack(prev => [...prev, tlDraft])

      const res = await fetch('/api/slack/refine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: tlDraft,
          prompt: tlRefinePrompt
        })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to refine draft')
      setTlDraft(data.refined)
      setTlRefinePrompt('')
    } catch (e) {
      setError(e.message)
      // Remove the undo entry if refinement failed
      setTlUndoStack(prev => prev.slice(0, -1))
    } finally {
      setRefiningTl(false)
    }
  }

  const refineReplyDraft = async () => {
    if (!replyDraft.trim() || !replyRefinePrompt.trim()) return
    setRefiningReply(true)
    try {
      // Save current text to undo stack before refining
      setReplyUndoStack(prev => [...prev, replyDraft])

      const res = await fetch('/api/slack/refine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: replyDraft,
          prompt: replyRefinePrompt
        })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to refine reply')
      setReplyDraft(data.refined)
      setReplyRefinePrompt('')
    } catch (e) {
      setError(e.message)
      // Remove the undo entry if refinement failed
      setReplyUndoStack(prev => prev.slice(0, -1))
    } finally {
      setRefiningReply(false)
    }
  }

  // Undo functions for AI refinements
  const undoBetUpdate = (betName) => {
    const stack = betUndoStacks[betName] || []
    if (stack.length === 0) return
    const previousText = stack[stack.length - 1]
    setBets(prev => prev.map(b =>
      b.bet === betName ? { ...b, updateText: previousText } : b
    ))
    setBetUndoStacks(prev => ({
      ...prev,
      [betName]: stack.slice(0, -1)
    }))
  }

  const undoFreeformMessage = () => {
    if (freeformUndoStack.length === 0) return
    const previousText = freeformUndoStack[freeformUndoStack.length - 1]
    setFreeformMessage(previousText)
    setFreeformUndoStack(prev => prev.slice(0, -1))
  }

  const undoTlDraft = () => {
    if (tlUndoStack.length === 0) return
    const previousText = tlUndoStack[tlUndoStack.length - 1]
    setTlDraft(previousText)
    setTlUndoStack(prev => prev.slice(0, -1))
  }

  const undoReplyDraft = () => {
    if (replyUndoStack.length === 0) return
    const previousText = replyUndoStack[replyUndoStack.length - 1]
    setReplyDraft(previousText)
    setReplyUndoStack(prev => prev.slice(0, -1))
  }

  // Check for duplicate messages
  const checkForDuplicate = async (type, destination, content) => {
    try {
      const params = new URLSearchParams({
        type,
        destination,
        content,
        hoursBack: '24'
      })
      const res = await fetch(`/api/messages/check?${params}`)
      const data = await res.json()
      return data
    } catch (e) {
      console.error('Error checking for duplicates:', e)
      return { hasSimilar: false }
    }
  }

  // Record a sent message
  const recordSentMessage = async (type, destination, content, betName = null, domain = null) => {
    try {
      await fetch('/api/messages/record', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type,
          destination,
          content,
          betName,
          domain,
          user: currentUser
        })
      })
    } catch (e) {
      console.error('Error recording message:', e)
    }
  }

  const generateDraft = async () => {
    if (!tlTopic.trim()) return
    setGeneratingDraft(true)
    setTlDraft('')
    try {
      const res = await fetch('/api/slack/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: tlTopic,
          promptType: tlPromptType,
          context: bets.length > 0 ? bets.map(b => `${b.bet}: ${b.updateText}`).join('\n\n') : null
        })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to generate draft')
      setTlDraft(data.draft)
    } catch (e) {
      setError(e.message)
    } finally {
      setGeneratingDraft(false)
    }
  }

  const sendThoughtLeadership = async (skipDuplicateCheck = false) => {
    if (!tlChannel || !tlDraft.trim()) return
    const result = await sendMessage(tlChannel, tlDraft, {
      type: 'slack-tl',
      skipDuplicateCheck
    })
    if (result === true) {
      setTlDraft('')
      setTlTopic('')
    }
  }

  if (loading) {
    return (
      <div className="slack-page">
        <div className="slack-loading">
          <Loader2 className="spinner" size={24} />
          Loading...
        </div>
      </div>
    )
  }

  if (!authenticated) {
    return (
      <div className={`slack-page ${embedded ? 'embedded' : ''}`}>
        {!embedded && (
          <div className="slack-header">
            <div className="slack-header-text">
              <div className="slack-title">
                <MessageSquare size={24} />
                <h1>Slack Messaging</h1>
              </div>
              <p className="slack-subtitle">
                Connect to Slack to send updates and messages from Product OS
              </p>
            </div>
          </div>
        )}
        <div className="slack-connect-prompt">
          <div className="slack-connect-icon">
            <MessageSquare size={48} />
          </div>
          <h3>Connect to Slack</h3>
          <p>Sign in with your Slack account to send messages. Messages will appear as coming from you.</p>

          {(tokenAvailable || oauthAvailable) && (
            <div className="slack-auth-mode-selector">
              <span className="slack-mode-label">Authentication method:</span>
              <div className="slack-mode-toggle">
                <button
                  className={`slack-mode-btn ${authMode === 'token' ? 'active' : ''}`}
                  onClick={() => setAuthMode('token')}
                  disabled={!tokenAvailable}
                  title={tokenAvailable ? 'Use shared token from Secret Manager' : 'Token not configured'}
                >
                  <Key size={14} />
                  Token
                </button>
                <button
                  className={`slack-mode-btn ${authMode === 'oauth' ? 'active' : ''}`}
                  onClick={() => setAuthMode('oauth')}
                  disabled={!oauthAvailable}
                  title={oauthAvailable ? 'Use OAuth (personal account)' : 'OAuth not configured'}
                >
                  <Users size={14} />
                  OAuth
                </button>
              </div>
              <p className="slack-mode-description">
                {authMode === 'token'
                  ? 'Token mode uses a shared bot token configured by your admin. Quick to set up but messages appear from the bot.'
                  : 'OAuth mode connects your personal Slack account. Messages appear as coming from you.'}
              </p>
            </div>
          )}

          {error && (
            <div className="slack-error">
              <AlertCircle size={16} />
              {error}
              <button className="error-dismiss" onClick={() => setError(null)}>
                <X size={14} />
              </button>
            </div>
          )}

          {authMode === 'token' && tokenAvailable ? (
            <button className="btn primary slack-connect-btn" onClick={async () => {
              // Token mode - just set the mode and reload status
              try {
                await fetch(`/api/auth/slack/mode?user=${currentUser}`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ mode: 'token', user: currentUser })
                })
                await checkAuthStatus()
              } catch (e) {
                setError('Failed to connect with token')
              }
            }}>
              <Key size={16} />
              Use Shared Token
            </button>
          ) : (
            <button className="btn primary slack-connect-btn" onClick={handleConnect} disabled={!oauthAvailable}>
              <Users size={16} />
              Connect with Slack OAuth
            </button>
          )}

          {!tokenAvailable && !oauthAvailable && (
            <div className="slack-no-auth-warning">
              <AlertCircle size={20} />
              <div>
                <strong>No Slack authentication configured</strong>
                <p>To enable Slack integration, an admin needs to configure one of the following in Secret Manager:</p>
                <ul>
                  <li><code>slack-bot-user-token</code> - for token mode (shared bot)</li>
                  <li><code>SLACK_CLIENT_ID</code> + <code>SLACK_CLIENT_SECRET</code> - for OAuth mode</li>
                </ul>
                <p>Check <code>/api/health/integrations</code> for diagnostics.</p>
              </div>
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className={`slack-page ${embedded ? 'embedded' : ''}`}>
      {!embedded && (
        <div className="slack-header">
          <div className="slack-title">
            <MessageSquare size={24} />
            <h1>Slack Messaging</h1>
            {teamName && <span className="slack-team-badge">{teamName}</span>}
          </div>
          <div className="slack-header-actions">
            {(tokenAvailable || oauthAvailable) && (
              <div className="slack-mode-toggle">
                <button
                  className={`slack-mode-btn ${authMode === 'token' ? 'active' : ''}`}
                  onClick={() => switchAuthMode('token')}
                  disabled={!tokenAvailable || switchingMode || authMode === 'token'}
                  title="Use shared token from Secret Manager"
                >
                  <Key size={14} />
                  Token
                </button>
                <button
                  className={`slack-mode-btn ${authMode === 'oauth' ? 'active' : ''}`}
                  onClick={() => switchAuthMode('oauth')}
                  disabled={!oauthAvailable || switchingMode || authMode === 'oauth'}
                  title="Use OAuth (personal account)"
                >
                  <Users size={14} />
                  OAuth
                </button>
              </div>
            )}
            <button className="btn" onClick={fetchChannels} disabled={loadingChannels}>
              <RefreshCw size={14} className={loadingChannels ? 'spinner' : ''} />
              Refresh
            </button>
            <button className="btn" onClick={handleDisconnect}>
              Disconnect
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="slack-error-banner">
          <AlertCircle size={16} />
          {error}
          <button onClick={() => setError(null)}><X size={14} /></button>
        </div>
      )}

      {sendResult && (
        <div className={`slack-result-banner ${sendResult.success ? 'success' : 'error'}`}>
          {sendResult.success ? <Check size={16} /> : <X size={16} />}
          {sendResult.message}
          <button onClick={() => setSendResult(null)}><X size={14} /></button>
        </div>
      )}

      {!SLACK_BOT_APPROVED && (
        <div className="slack-pending-approval-banner">
          <AlertCircle size={16} />
          <span>
            <strong>Sending disabled:</strong> The Slack app is pending approval by workspace admins. You can view your inbox and mentions, but sending messages is temporarily disabled.
          </span>
        </div>
      )}

      {duplicateWarning && (
        <div className="slack-duplicate-warning">
          <div className="slack-duplicate-content">
            <AlertCircle size={20} />
            <div className="slack-duplicate-text">
              <strong>Similar message sent recently</strong>
              <p>
                A similar message was sent to this channel {duplicateWarning.hoursAgo} hours ago.
                Are you sure you want to send again?
              </p>
              <div className="slack-duplicate-preview">
                "{duplicateWarning.lastSent.contentPreview}"
              </div>
            </div>
          </div>
          <div className="slack-duplicate-actions">
            <button className="btn" onClick={() => setDuplicateWarning(null)}>
              Cancel
            </button>
            <button className="btn primary" onClick={confirmSendDuplicate}>
              Send Anyway
            </button>
          </div>
        </div>
      )}

      <div className="slack-tabs">
        <button
          className={`slack-tab ${activeTab === 'inbox' ? 'active' : ''}`}
          onClick={() => setActiveTab('inbox')}
        >
          <Inbox size={14} />
          Inbox
          {inboxMessages.length > 0 && (
            <span className="slack-tab-badge">{inboxMessages.length}</span>
          )}
        </button>
        <button
          className={`slack-tab ${activeTab === 'updates' ? 'active' : ''}`}
          onClick={() => setActiveTab('updates')}
        >
          Bet Updates
        </button>
        <button
          className={`slack-tab ${activeTab === 'freeform' ? 'active' : ''}`}
          onClick={() => setActiveTab('freeform')}
        >
          Free-form Message
        </button>
        <button
          className={`slack-tab ${activeTab === 'thoughtleadership' ? 'active' : ''}`}
          onClick={() => setActiveTab('thoughtleadership')}
        >
          <Sparkles size={14} />
          Thought Leadership
        </button>
      </div>

      <div className="slack-content">
        {activeTab === 'inbox' && (
          <div className="slack-inbox-tab" data-tour="slack-inbox">
            <div className="slack-inbox-header">
              <h3>Recent Mentions & Messages</h3>
              <button className="btn" onClick={fetchInbox} disabled={loadingInbox}>
                <RefreshCw size={14} className={loadingInbox ? 'spinner' : ''} />
                Refresh
              </button>
            </div>

            {loadingInbox ? (
              <div className="slack-loading-inline">
                <Loader2 className="spinner" size={16} />
                Loading inbox...
              </div>
            ) : inboxMessages.length === 0 ? (
              <div className="slack-empty">
                <Inbox size={40} />
                <h3>No recent messages</h3>
                <p>When someone mentions you or sends a DM, it will appear here.</p>
              </div>
            ) : (
              <div className="slack-inbox-list">
                {inboxMessages.map((msg, index) => (
                  <div key={`${msg.channelId}-${msg.id}`} className={`slack-inbox-item ${selectedMessage?.id === msg.id ? 'selected' : ''}`} data-tour={index === 0 ? 'slack-message-first' : undefined}>
                    <div className="slack-inbox-item-header" onClick={() => {
                      if (selectedMessage?.id === msg.id) {
                        setSelectedMessage(null)
                        setReplyDraft('')
                      } else {
                        setSelectedMessage(msg)
                        setReplyDraft('')
                      }
                    }}>
                      <div className="slack-inbox-meta">
                        <span className={`slack-inbox-type ${msg.type}`}>
                          {msg.type === 'dm' ? <MessageSquare size={12} /> : <AtSign size={12} />}
                          {msg.type === 'dm' ? 'DM' : 'Mention'}
                        </span>
                        <span className="slack-inbox-channel">
                          {msg.type === 'dm' ? msg.userName : `#${msg.channelName}`}
                        </span>
                        <span className="slack-inbox-time">
                          {new Date(msg.timestamp).toLocaleString()}
                        </span>
                      </div>
                      <div className="slack-inbox-sender">{msg.userName}</div>
                    </div>
                    <div className="slack-inbox-text">{msg.text}</div>

                    {selectedMessage?.id === msg.id && (
                      <div className="slack-reply-section">
                        <div className="slack-reply-actions">
                          <span className="slack-quick-reply-label">AI Response:</span>
                          <div className="slack-quick-reply-btns">
                            {quickReplyTypes.map(type => (
                              <button
                                key={type.id}
                                className={`btn slack-quick-reply-btn ${type.id === 'default' ? 'primary' : ''}`}
                                onClick={() => generateReply(msg, type.id)}
                                disabled={generatingReply}
                                title={type.description}
                              >
                                {generatingReply ? <Loader2 className="spinner" size={12} /> : <type.icon size={12} />}
                                {type.label}
                              </button>
                            ))}
                          </div>
                        </div>
                        <textarea
                          className="slack-reply-input"
                          value={replyDraft}
                          onChange={(e) => setReplyDraft(e.target.value)}
                          placeholder={generatingReply ? "Generating AI response..." : "Write your reply or use AI to generate one..."}
                          rows={4}
                        />
                        <div className="slack-refine-section" style={{ marginTop: 8 }}>
                          <input
                            type="text"
                            className="slack-refine-input"
                            placeholder="Refine: e.g., 'make it friendlier', 'add more detail', 'be more direct'"
                            value={replyRefinePrompt}
                            onChange={(e) => setReplyRefinePrompt(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && replyRefinePrompt.trim() && replyDraft.trim()) {
                                refineReplyDraft()
                              }
                            }}
                          />
                          <button
                            className="btn slack-refine-btn"
                            onClick={refineReplyDraft}
                            disabled={refiningReply || !replyDraft.trim() || !replyRefinePrompt.trim()}
                          >
                            {refiningReply ? <Loader2 className="spinner" size={14} /> : <Wand2 size={14} />}
                            Refine
                          </button>
                          {replyUndoStack.length > 0 && (
                            <button
                              className="btn slack-undo-btn"
                              onClick={undoReplyDraft}
                              title="Undo last AI change"
                            >
                              <Undo2 size={14} />
                              Undo
                            </button>
                          )}
                        </div>
                        <div className="slack-reply-send">
                          <button
                            className="btn primary"
                            onClick={() => sendReply(msg)}
                            disabled={!SLACK_BOT_APPROVED || sending || !replyDraft.trim()}
                            title={!SLACK_BOT_APPROVED ? 'Sending is disabled until the Slack app is approved by workspace admins' : ''}
                          >
                            {sending ? <Loader2 className="spinner" size={14} /> : <Reply size={14} />}
                            Send Reply
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'updates' && (
          <div className="slack-updates-tab">
            <div className="slack-channel-select">
              <label>Send to channel:</label>
              <select
                value={updateChannel}
                onChange={(e) => setUpdateChannel(e.target.value)}
                disabled={loadingChannels}
              >
                <option value="">Select a channel...</option>
                {channels.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.isPrivate ? '🔒 ' : '#'} {c.name}
                  </option>
                ))}
              </select>
            </div>

            {loadingBets ? (
              <div className="slack-loading-inline">
                <Loader2 className="spinner" size={16} />
                Loading bets...
              </div>
            ) : bets.length === 0 ? (
              <div className="slack-empty">
                <AlertCircle size={40} />
                <h3>No active bets</h3>
                <p>Create some bets to send updates about.</p>
              </div>
            ) : (
              <>
                <div className="slack-bet-controls">
                  <button className="slack-select-all" onClick={toggleAllBets}>
                    {selectedBets.size === bets.length ? 'Deselect All' : 'Select All'}
                  </button>
                  <span className="slack-bet-count">
                    {selectedBets.size} of {bets.length} selected
                  </span>
                </div>

                <div className="slack-bet-list">
                  {bets.map(bet => (
                    <div key={bet.bet} className="slack-bet-item">
                      <div className="slack-bet-item-header">
                        <label className="slack-checkbox">
                          <input
                            type="checkbox"
                            checked={selectedBets.has(bet.bet)}
                            onChange={() => toggleBet(bet.bet)}
                          />
                        </label>
                        <div className="slack-bet-info">
                          <span className="slack-bet-name">{bet.bet}</span>
                          <span className="slack-bet-domain">{bet.domain}</span>
                        </div>
                        <button
                          className="slack-preview-btn"
                          onClick={() => setPreviewBet(previewBet === bet.bet ? null : bet.bet)}
                        >
                          <Eye size={14} />
                          {previewBet === bet.bet ? 'Hide' : 'Preview'}
                        </button>
                        <button
                          className="slack-preview-btn"
                          onClick={() => regenerateUpdate(bet)}
                          disabled={regeneratingBet === bet.bet}
                        >
                          {regeneratingBet === bet.bet ? <Loader2 size={14} className="spinner" /> : <Wand2 size={14} />}
                          Regenerate
                        </button>
                      </div>
                      {previewBet === bet.bet && (
                        <div className="slack-preview">
                          <textarea
                            className="slack-update-editor"
                            value={bet.updateText}
                            onChange={(e) => {
                              const newText = e.target.value
                              setBets(prev => prev.map(b =>
                                b.bet === bet.bet ? { ...b, updateText: newText } : b
                              ))
                            }}
                            rows={6}
                          />
                          <div className="slack-refine-section">
                            <input
                              type="text"
                              className="slack-refine-input"
                              placeholder="Refine with AI: e.g., 'make it shorter', 'add more context', 'emphasize the blocker'"
                              value={refinePrompts[bet.bet] || ''}
                              onChange={(e) => setRefinePrompts(prev => ({ ...prev, [bet.bet]: e.target.value }))}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && refinePrompts[bet.bet]?.trim()) {
                                  refineUpdate(bet)
                                }
                              }}
                            />
                            <button
                              className="btn slack-refine-btn"
                              onClick={() => refineUpdate(bet)}
                              disabled={refiningBet === bet.bet || !refinePrompts[bet.bet]?.trim()}
                            >
                              {refiningBet === bet.bet ? <Loader2 size={14} className="spinner" /> : <Wand2 size={14} />}
                              Refine
                            </button>
                            {(betUndoStacks[bet.bet]?.length > 0) && (
                              <button
                                className="btn slack-undo-btn"
                                onClick={() => undoBetUpdate(bet.bet)}
                                title="Undo last AI change"
                              >
                                <Undo2 size={14} />
                                Undo
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <div className="slack-send-actions">
                  <button
                    className="btn primary"
                    onClick={sendBetUpdates}
                    disabled={!SLACK_BOT_APPROVED || sending || !updateChannel || selectedBets.size === 0}
                    title={!SLACK_BOT_APPROVED ? 'Sending is disabled until the Slack app is approved by workspace admins' : ''}
                  >
                    {sending ? <Loader2 className="spinner" size={16} /> : <Send size={16} />}
                    Send Updates
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {activeTab === 'freeform' && (
          <div className="slack-freeform-tab">
            <div className="slack-channel-select">
              <label>Send to channel:</label>
              <select
                value={freeformChannel}
                onChange={(e) => setFreeformChannel(e.target.value)}
                disabled={loadingChannels}
              >
                <option value="">Select a channel...</option>
                {channels.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.isPrivate ? '🔒 ' : '#'} {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="slack-message-editor">
              <label>Message:</label>
              <textarea
                value={freeformMessage}
                onChange={(e) => setFreeformMessage(e.target.value)}
                placeholder="Write your message here..."
                rows={8}
              />
            </div>

            <div className="slack-refine-section">
              <input
                type="text"
                className="slack-refine-input"
                placeholder="Refine with AI: e.g., 'make it shorter', 'add context about the project', 'make it more urgent'"
                value={freeformRefinePrompt}
                onChange={(e) => setFreeformRefinePrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && freeformRefinePrompt.trim() && freeformMessage.trim()) {
                    refineMessage()
                  }
                }}
              />
              <button
                className="btn slack-refine-btn"
                onClick={refineMessage}
                disabled={refiningMessage || !freeformMessage.trim() || !freeformRefinePrompt.trim()}
              >
                {refiningMessage ? <Loader2 className="spinner" size={14} /> : <Wand2 size={14} />}
                Refine
              </button>
              {freeformUndoStack.length > 0 && (
                <button
                  className="btn slack-undo-btn"
                  onClick={undoFreeformMessage}
                  title="Undo last AI change"
                >
                  <Undo2 size={14} />
                  Undo
                </button>
              )}
            </div>

            <div className="slack-send-actions">
              <button
                className="btn primary"
                onClick={sendFreeformMessage}
                disabled={!SLACK_BOT_APPROVED || sending || !freeformChannel || !freeformMessage.trim()}
                title={!SLACK_BOT_APPROVED ? 'Sending is disabled until the Slack app is approved by workspace admins' : ''}
              >
                {sending ? <Loader2 className="spinner" size={16} /> : <Send size={16} />}
                Send Message
              </button>
            </div>
          </div>
        )}

        {activeTab === 'thoughtleadership' && (
          <div className="slack-tl-tab">
            <div className="slack-channel-select">
              <label>Send to channel:</label>
              <select
                value={tlChannel}
                onChange={(e) => setTlChannel(e.target.value)}
                disabled={loadingChannels}
              >
                <option value="">Select a channel...</option>
                {channels.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.isPrivate ? '🔒 ' : '#'} {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="slack-tl-inputs">
              <div className="slack-prompt-type">
                <label>Message type:</label>
                <select
                  value={tlPromptType}
                  onChange={(e) => setTlPromptType(e.target.value)}
                >
                  <option value="insight">Share an insight</option>
                  <option value="reflection">Reflection</option>
                  <option value="update">Quick update</option>
                  <option value="question">Thought-provoking question</option>
                </select>
              </div>

              <div className="slack-topic-input">
                <label>Topic:</label>
                <input
                  type="text"
                  value={tlTopic}
                  onChange={(e) => setTlTopic(e.target.value)}
                  placeholder="e.g., 'how we're reducing time-to-revenue'"
                />
              </div>

              <button
                className="btn slack-generate-btn"
                onClick={generateDraft}
                disabled={generatingDraft || !tlTopic.trim()}
              >
                {generatingDraft ? <Loader2 className="spinner" size={16} /> : <Sparkles size={16} />}
                Generate Draft
              </button>
            </div>

            {tlDraft && (
              <>
                <div className="slack-message-editor">
                  <label>Draft (edit before sending):</label>
                  <textarea
                    value={tlDraft}
                    onChange={(e) => setTlDraft(e.target.value)}
                    rows={6}
                  />
                </div>

                <div className="slack-refine-section">
                  <input
                    type="text"
                    className="slack-refine-input"
                    placeholder="Refine with AI: e.g., 'make it punchier', 'add a call to action', 'make it more thought-provoking'"
                    value={tlRefinePrompt}
                    onChange={(e) => setTlRefinePrompt(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && tlRefinePrompt.trim() && tlDraft.trim()) {
                        refineTlDraft()
                      }
                    }}
                  />
                  <button
                    className="btn slack-refine-btn"
                    onClick={refineTlDraft}
                    disabled={refiningTl || !tlDraft.trim() || !tlRefinePrompt.trim()}
                  >
                    {refiningTl ? <Loader2 className="spinner" size={14} /> : <Wand2 size={14} />}
                    Refine
                  </button>
                  {tlUndoStack.length > 0 && (
                    <button
                      className="btn slack-undo-btn"
                      onClick={undoTlDraft}
                      title="Undo last AI change"
                    >
                      <Undo2 size={14} />
                      Undo
                    </button>
                  )}
                </div>

                <div className="slack-send-actions">
                  <button
                    className="btn primary"
                    onClick={sendThoughtLeadership}
                    disabled={!SLACK_BOT_APPROVED || sending || !tlChannel || !tlDraft.trim()}
                    title={!SLACK_BOT_APPROVED ? 'Sending is disabled until the Slack app is approved by workspace admins' : ''}
                  >
                    {sending ? <Loader2 className="spinner" size={16} /> : <Send size={16} />}
                    Send Message
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export default SlackPage
