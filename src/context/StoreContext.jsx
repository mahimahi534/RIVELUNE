import { createContext, useContext, useEffect, useState } from 'react'
import { CATALOG_API_BASE_URL } from '../services/catalogApi.js'
import { getStoreRequestHeaders } from '../services/storeContext.js'
import { getContrastingTextColor } from '../data/brandColors.js'

const StoreContext = createContext(null)

export function StoreProvider({ children }) {
  const [state, setState] = useState({ status: 'loading', store: null, error: '' })
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    fetch(`${CATALOG_API_BASE_URL}/storefront`, {
      credentials: 'include',
      headers: { Accept: 'application/json', ...getStoreRequestHeaders() },
      signal: controller.signal,
    })
      .then(async (response) => {
        const payload = await response.json()
        if (!response.ok || !payload?.store || typeof payload.store.storeName !== 'string') {
          throw new Error(
            typeof payload?.error?.message === 'string'
              ? payload.error.message
              : 'Store settings could not be loaded.',
          )
        }
        setState({ status: 'ready', store: payload.store, error: '' })
      })
      .catch((error) => {
        if (error?.name === 'AbortError') return
        setState({ status: 'error', store: null, error: error.message })
      })
    return () => controller.abort()
  }, [retry])

  useEffect(() => {
    if (state.status !== 'ready') return
    document.title = state.store.storeName
    try {
      const savedTheme = window.localStorage.getItem('rivelune-theme')
      if (!savedTheme && ['light', 'dark'].includes(state.store.theme)) {
        document.documentElement.dataset.theme = state.store.theme
        document.documentElement.style.colorScheme = state.store.theme
      }
    } catch {
      if (['light', 'dark'].includes(state.store.theme)) {
        document.documentElement.dataset.theme = state.store.theme
        document.documentElement.style.colorScheme = state.store.theme
      }
    }
    if (state.store.faviconUrl) {
      let favicon = document.querySelector('link[rel="icon"]')
      if (!favicon) {
        favicon = document.createElement('link')
        favicon.rel = 'icon'
        document.head.append(favicon)
      }
      favicon.href = state.store.faviconUrl
    }
  }, [state])

  if (state.status === 'loading') {
    return <main className="store-loading" role="status">Loading this store…</main>
  }
  if (state.status === 'error') {
    return (
      <main className="store-loading" role="alert">
        <h1>This store could not be loaded.</h1>
        <p>{state.error}</p>
        <button type="button" onClick={() => setRetry((value) => value + 1)}>Try again</button>
      </main>
    )
  }
  const style = {
    '--store-primary': state.store.primaryColor,
    '--store-secondary': state.store.secondaryColor,
    '--store-primary-foreground': getContrastingTextColor(state.store.primaryColor),
    '--store-secondary-foreground': getContrastingTextColor(state.store.secondaryColor),
  }
  return (
    <StoreContext.Provider value={state.store}>
      <div className="store-theme" style={style}>{children}</div>
    </StoreContext.Provider>
  )
}

export function useStore() {
  const store = useContext(StoreContext)
  if (!store) throw new Error('useStore must be used within StoreProvider.')
  return store
}
