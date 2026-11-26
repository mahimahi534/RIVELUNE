import { useCallback, useEffect, useMemo, useState } from 'react'
import { ThemeContext } from './themeContext.js'

const storageKey = 'rivelune-theme'

function getPreferredTheme() {
  try {
    const savedTheme = window.localStorage.getItem(storageKey)
    if (savedTheme === 'light' || savedTheme === 'dark') return savedTheme
  } catch {
    // Continue with the system preference when browser storage is unavailable.
  }

  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(getPreferredTheme)

  const setTheme = useCallback((nextTheme) => {
    if (nextTheme !== 'light' && nextTheme !== 'dark') return
    setThemeState(nextTheme)
    try {
      window.localStorage.setItem(storageKey, nextTheme)
    } catch {
      // The current selection still applies for this page session.
    }
  }, [])

  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = theme
    root.style.colorScheme = theme
    document.querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', theme === 'dark' ? '#191b19' : '#f7f6f1')
  }, [theme])

  useEffect(() => {
    let hasUserPreference = false
    try {
      const savedTheme = window.localStorage.getItem(storageKey)
      hasUserPreference = savedTheme === 'light' || savedTheme === 'dark'
    } catch {
      return undefined
    }
    if (hasUserPreference || !window.matchMedia) return undefined

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    const handlePreferenceChange = (event) => {
      setThemeState(event.matches ? 'dark' : 'light')
    }
    mediaQuery.addEventListener?.('change', handlePreferenceChange)
    return () => mediaQuery.removeEventListener?.('change', handlePreferenceChange)
  }, [])

  const value = useMemo(() => ({ theme, setTheme }), [theme, setTheme])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
