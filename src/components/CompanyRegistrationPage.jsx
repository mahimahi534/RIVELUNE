import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CATALOG_API_BASE_URL } from '../services/catalogApi.js'

const initialForm = {
  companyName: '',
  storeName: '',
  subdomain: '',
  ownerName: '',
  ownerEmail: '',
  password: '',
  country: 'Pakistan',
  currency: 'PKR',
  timezone: 'Asia/Karachi',
}

function CompanyRegistrationPage() {
  const rootDomain = import.meta.env?.VITE_STOREFRONT_ROOT_DOMAIN
  const [form, setForm] = useState(initialForm)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const [loading, setLoading] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setError('')
    setLoading(true)
    try {
      const response = await fetch(`${CATALOG_API_BASE_URL}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ ...form, currency: form.currency.toUpperCase() }),
      })
      const payload = await response.json()
      if (!response.ok) {
        throw new Error(payload?.error?.message || 'Store registration could not be completed.')
      }
      try {
        window.localStorage.setItem('rivelune-store-slug', form.subdomain)
      } catch {
        setError('Store created, but browser storage is unavailable. Sign in from the store subdomain.')
      }
      setSuccess(true)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="admin-login-page">
      <section className="admin-login-card">
        <p className="admin-eyebrow">RIVELUNE store platform</p>
        <h1>Create your store</h1>
        {success ? (
          <div role="status">
            {error && <p className="admin-inline-error" role="alert">{error}</p>}
            <p>Your store and owner account are ready. Sign in to finish your store setup.</p>
            <Link className="admin-button admin-button--primary" to="/admin/login">Continue to sign in</Link>
          </div>
        ) : (
          <form className="admin-form-grid" onSubmit={submit}>
            {error && <p className="admin-inline-error" role="alert">{error}</p>}
            <label>Business name<input required maxLength={180} value={form.companyName} onChange={(event) => setForm((value) => ({ ...value, companyName: event.target.value }))} /></label>
            <label>Customer-facing store name<input required maxLength={120} value={form.storeName} onChange={(event) => setForm((value) => ({ ...value, storeName: event.target.value }))} /></label>
            <label>
              Store URL slug
              <input required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" minLength={3} maxLength={63} value={form.subdomain} onChange={(event) => setForm((value) => ({ ...value, subdomain: event.target.value.toLowerCase() }))} />
              {rootDomain && <small>{form.subdomain || 'your-store'}.{rootDomain}</small>}
            </label>
            <label>Owner name<input required maxLength={160} value={form.ownerName} onChange={(event) => setForm((value) => ({ ...value, ownerName: event.target.value }))} /></label>
            <label>Owner email<input required type="email" maxLength={254} autoComplete="email" value={form.ownerEmail} onChange={(event) => setForm((value) => ({ ...value, ownerEmail: event.target.value }))} /></label>
            <label>Password<input required type="password" minLength={12} maxLength={72} autoComplete="new-password" value={form.password} onChange={(event) => setForm((value) => ({ ...value, password: event.target.value }))} /></label>
            <label>Country<input required maxLength={120} value={form.country} onChange={(event) => setForm((value) => ({ ...value, country: event.target.value }))} /></label>
            <label>Currency code<input required pattern="[A-Za-z]{3}" minLength={3} maxLength={3} value={form.currency} onChange={(event) => setForm((value) => ({ ...value, currency: event.target.value }))} /></label>
            <label>Timezone<input required maxLength={64} value={form.timezone} onChange={(event) => setForm((value) => ({ ...value, timezone: event.target.value }))} /></label>
            <div className="admin-form-grid__full">
              <button className="admin-button admin-button--primary" type="submit" disabled={loading}>
                {loading ? 'Creating store…' : 'Create store'}
              </button>
            </div>
          </form>
        )}
        {!success && <p>Already have a store? <Link to="/admin/login">Sign in</Link></p>}
      </section>
    </main>
  )
}

export default CompanyRegistrationPage
