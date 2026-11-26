import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAdminAuth } from '../../context/useAdminAuth.js'
import ThemeToggle from '../ThemeToggle.jsx'

function AdminLoginPage() {
  const { login, status } = useAdminAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  if (status === 'authenticated') return <Navigate to="/admin" replace />

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      await login(email, password)
      const returnPath = location.state?.from?.pathname
      navigate(
        returnPath?.startsWith('/admin') && returnPath !== '/admin/login'
          ? returnPath
          : '/admin',
        { replace: true },
      )
    } catch (loginError) {
      setError(loginError.message)
    } finally {
      setSubmitting(false)
      setPassword('')
    }
  }

  return (
    <main className="admin-login-page">
      <section className="admin-login-card" aria-labelledby="admin-login-title">
        <ThemeToggle />
        <Link className="admin-login-brand" to="/">
          RIVELUNE <span>ADMINISTRATION</span>
        </Link>
        <p className="admin-eyebrow">Private access</p>
        <h1 id="admin-login-title">Welcome back.</h1>
        <p className="admin-login-copy">Sign in with your authorized administrator account.</p>
        <form className="admin-form" onSubmit={handleSubmit}>
          <label>
            Email address
            <input
              type="email"
              name="email"
              autoComplete="username"
              required
              maxLength={254}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <label>
            Password
            <input
              type="password"
              name="password"
              autoComplete="current-password"
              required
              maxLength={72}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          {error && <p className="admin-inline-error" role="alert">{error}</p>}
          <button className="admin-button admin-button--primary" type="submit" disabled={submitting}>
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <p className="admin-login-note">New to the platform? <Link to="/register">Create a store and owner account</Link>.</p>
        <Link className="admin-text-link" to="/shop">Return to the storefront</Link>
      </section>
    </main>
  )
}

export default AdminLoginPage
