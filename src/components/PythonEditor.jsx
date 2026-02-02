import { useEffect, useRef, useCallback } from 'react'
import { EditorState } from '@codemirror/state'
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter } from '@codemirror/view'
import { defaultKeymap, indentWithTab } from '@codemirror/commands'
import { python } from '@codemirror/lang-python'
import { oneDark } from '@codemirror/theme-one-dark'
import { syntaxHighlighting, defaultHighlightStyle, bracketMatching } from '@codemirror/language'
import { closeBrackets } from '@codemirror/autocomplete'

// Light theme for CodeMirror
const lightTheme = EditorView.theme({
  '&': {
    backgroundColor: '#f5f5f5',
    color: '#333'
  },
  '.cm-content': {
    caretColor: '#333'
  },
  '.cm-cursor': {
    borderLeftColor: '#333'
  },
  '.cm-gutters': {
    backgroundColor: '#eee',
    color: '#999',
    borderRight: '1px solid #ddd'
  },
  '.cm-activeLineGutter': {
    backgroundColor: '#e0e0e0'
  },
  '.cm-activeLine': {
    backgroundColor: '#e8e8e8'
  }
}, { dark: false })

function PythonEditor({ value, onChange, height = 300, readOnly = false }) {
  const editorRef = useRef(null)
  const viewRef = useRef(null)

  // Detect theme
  const isDark = document.documentElement.getAttribute('data-theme') !== 'light'

  const updateListener = useCallback(
    EditorView.updateListener.of((update) => {
      if (update.docChanged && onChange) {
        onChange(update.state.doc.toString())
      }
    }),
    [onChange]
  )

  useEffect(() => {
    if (!editorRef.current) return

    const state = EditorState.create({
      doc: value || '',
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        bracketMatching(),
        closeBrackets(),
        python(),
        keymap.of([...defaultKeymap, indentWithTab]),
        isDark ? oneDark : [lightTheme, syntaxHighlighting(defaultHighlightStyle)],
        EditorView.lineWrapping,
        EditorState.readOnly.of(readOnly),
        updateListener,
        EditorView.theme({
          '&': { height: `${height}px` },
          '.cm-scroller': { overflow: 'auto' }
        })
      ]
    })

    const view = new EditorView({
      state,
      parent: editorRef.current
    })

    viewRef.current = view

    return () => {
      view.destroy()
    }
  }, [isDark, height, readOnly]) // Recreate on theme change

  // Update content when value prop changes externally
  useEffect(() => {
    if (viewRef.current && value !== undefined) {
      const currentValue = viewRef.current.state.doc.toString()
      if (value !== currentValue) {
        viewRef.current.dispatch({
          changes: { from: 0, to: currentValue.length, insert: value }
        })
      }
    }
  }, [value])

  return (
    <div
      ref={editorRef}
      className="python-editor"
      style={{
        border: '1px solid var(--border-color)',
        borderRadius: '6px',
        overflow: 'hidden'
      }}
    />
  )
}

// Validate Python code for common issues
export function validatePythonCode(code) {
  const errors = []
  const lines = code.split('\n')

  // Check for mixed tabs and spaces
  let usesSpaces = false
  let usesTabs = false

  lines.forEach((line, index) => {
    const leadingWhitespace = line.match(/^(\s*)/)[1]
    if (leadingWhitespace.includes(' ')) usesSpaces = true
    if (leadingWhitespace.includes('\t')) usesTabs = true

    // Check for inconsistent indentation
    if (leadingWhitespace.includes(' ') && leadingWhitespace.includes('\t')) {
      errors.push({
        line: index + 1,
        message: 'Mixed tabs and spaces in indentation'
      })
    }
  })

  if (usesSpaces && usesTabs) {
    errors.push({
      line: 0,
      message: 'Code uses both tabs and spaces for indentation - use spaces only'
    })
  }

  // Check for common syntax issues
  const openParens = (code.match(/\(/g) || []).length
  const closeParens = (code.match(/\)/g) || []).length
  if (openParens !== closeParens) {
    errors.push({
      line: 0,
      message: `Unbalanced parentheses: ${openParens} opening, ${closeParens} closing`
    })
  }

  const openBrackets = (code.match(/\[/g) || []).length
  const closeBrackets = (code.match(/\]/g) || []).length
  if (openBrackets !== closeBrackets) {
    errors.push({
      line: 0,
      message: `Unbalanced brackets: ${openBrackets} opening, ${closeBrackets} closing`
    })
  }

  const openBraces = (code.match(/\{/g) || []).length
  const closeBraces = (code.match(/\}/g) || []).length
  if (openBraces !== closeBraces) {
    errors.push({
      line: 0,
      message: `Unbalanced braces: ${openBraces} opening, ${closeBraces} closing`
    })
  }

  // Check if df variable is assigned
  if (!code.includes('df =') && !code.includes('df=')) {
    errors.push({
      line: 0,
      message: 'Warning: No "df" variable assignment found. Assign your DataFrame to "df".',
      severity: 'warning'
    })
  }

  return errors
}

// Normalize indentation to 4 spaces
export function normalizeIndentation(code) {
  return code
    .split('\n')
    .map(line => {
      // Replace leading tabs with 4 spaces
      const match = line.match(/^(\t+)/)
      if (match) {
        return line.replace(/^\t+/, match[1].replace(/\t/g, '    '))
      }
      return line
    })
    .join('\n')
}

export default PythonEditor
