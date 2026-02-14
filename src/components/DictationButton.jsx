import { Mic, MicOff } from 'lucide-react'

function DictationButton({ isListening, isSupported, onToggle, error, size = 14, className = '' }) {
  if (!isSupported) return null

  const isMac = navigator.platform.includes('Mac')
  const shortcut = isMac ? '\u2318\u21e7D' : 'Ctrl+Shift+D'

  return (
    <button
      className={`dictation-btn ${isListening ? 'listening' : ''} ${className}`}
      onClick={onToggle}
      title={`${isListening ? 'Stop' : 'Start'} dictation (${shortcut})`}
    >
      {isListening ? <MicOff size={size} /> : <Mic size={size} />}
      {error && !isListening && <span className="dictation-error-dot" />}
    </button>
  )
}

export default DictationButton
