import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { adminApi, AdminApiError } from '../services/adminApi.js'
import { AdminAuthContext } from './adminAuthContext.js'

function sessionFromResponse(response) {
  if (
    !response?.admin ||
    typeof response.csrfToken !== 'string' ||
    !response.csrfToken
  ) {
    throw new AdminApiError('The administration service returned an invalid session.', {
      code: 'INVALID_RESPONSE',
    })
  }
  return {
    status: 'authenticated',
    admin: response.admin,
    csrfToken: response.csrfToken,
    error: '',
  }
}

export function AdminAuthProvider({ children }) {
  const requestId = useRef(0)
  const [session, setSession] = useState({
    status: 'loading',
    admin: null,
    csrfToken: null,
    error: '',
  })

  const refresh = useCallback(async () => {
    const currentRequest = ++requestId.current
    try {
      const response = await adminApi('/admin/auth/me')
      if (requestId.current === currentRequest) setSession(sessionFromResponse(response))
    } catch (error) {
      if (requestId.current !== currentRequest) return
      if (error instanceof AdminApiError && error.status === 401) {
        setSession({ status: 'unauthenticated', admin: null, csrfToken: null, error: '' })
        return
      }
      setSession({
        status: 'error',
        admin: null,
        csrfToken: null,
        error: error.message,
      })
    }
  }, [])

  useEffect(() => {
    let active = true
    const currentRequest = ++requestId.current
    adminApi('/admin/auth/me')
      .then((response) => {
        if (active && requestId.current === currentRequest) {
          setSession(sessionFromResponse(response))
        }
      })
      .catch((error) => {
        if (!active || requestId.current !== currentRequest) return
        if (error instanceof AdminApiError && error.status === 401) {
          setSession({ status: 'unauthenticated', admin: null, csrfToken: null, error: '' })
          return
        }
        setSession({
          status: 'error',
          admin: null,
          csrfToken: null,
          error: error.message,
        })
      })
    return () => {
      active = false
    }
  }, [])

  const login = useCallback(async (email, password) => {
    const currentRequest = ++requestId.current
    const response = await adminApi('/admin/auth/login', {
      method: 'POST',
      body: { email, password },
    })
    const nextSession = sessionFromResponse(response)
    if (requestId.current === currentRequest) setSession(nextSession)
    return nextSession.admin
  }, [])

  const logout = useCallback(async () => {
    const currentRequest = ++requestId.current
    await adminApi('/admin/auth/logout', {
      method: 'POST',
      csrfToken: session.csrfToken,
    })
    if (requestId.current === currentRequest) {
      setSession({ status: 'unauthenticated', admin: null, csrfToken: null, error: '' })
    }
  }, [session.csrfToken])

  const value = useMemo(
    () => ({ ...session, login, logout, refresh }),
    [session, login, logout, refresh],
  )

  return <AdminAuthContext.Provider value={value}>{children}</AdminAuthContext.Provider>
}
