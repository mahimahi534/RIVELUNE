import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { adminApi } from '../../services/adminApi.js'

function AdminAcceptInvitationPage() {
  const [searchParams] = useSearchParams()
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const [accepted, setAccepted] = useState(false)
  const token = searchParams.get('token') ?? ''
  const storeSlug = searchParams.get('store') ?? ''

  async function submit(event) {
    event.preventDefault()
    setError('')
    if (password !== confirmation) {
      setError('Passwords do not match.')
      return
    }
    try {
      await adminApi('/admin/auth/invitations/accept-invitation', {
        method: 'POST',
        body: { token, password },
      })
      if (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(storeSlug)) {
        try {
          window.localStorage.setItem('rivelune-store-slug', storeSlug)
        } catch {
          setError('Account created. Sign in from your store subdomain to continue.')
        }
      }
      setAccepted(true)
      setPassword('')
      setConfirmation('')
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  return (
    <main className="admin-login-page">
      <section className="admin-login-card">
        <p className="admin-eyebrow">RIVELUNE store administration</p>
        <h1>Accept your invitation</h1>
        {accepted ? (
          <>
            {error && <p className="admin-inline-error" role="alert">{error}</p>}
            <p>Your administrator account is ready. Sign in using the invited email address.</p>
            <Link className="admin-button admin-button--primary" to="/admin/login">Continue to sign in</Link>
          </>
        ) : !token ? (
          <p role="alert">This invitation link is missing its token.</p>
        ) : (
          <form onSubmit={submit}>
            <label htmlFor="invite-password">Create password</label>
            <input id="invite-password" type="password" autoComplete="new-password" minLength={12} maxLength={72} value={password} onChange={(event) => setPassword(event.target.value)} required />
            <label htmlFor="invite-password-confirm">Confirm password</label>
            <input id="invite-password-confirm" type="password" autoComplete="new-password" minLength={12} maxLength={72} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} required />
            {error && <p className="admin-inline-error" role="alert">{error}</p>}
            <button className="admin-button admin-button--primary" type="submit">Set password and accept</button>
          </form>
        )}
      </section>
    </main>
  )
}

export default AdminAcceptInvitationPage
