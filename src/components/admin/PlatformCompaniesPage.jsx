import { useCallback, useEffect, useRef, useState } from 'react'
import { useAdminAuth } from '../../context/useAdminAuth.js'
import { adminApi } from '../../services/adminApi.js'

const initialForm = {
  companyName: '',
  storeName: '',
  subdomain: '',
  ownerName: '',
  ownerEmail: '',
  country: 'Pakistan',
  currency: 'PKR',
  timezone: 'Asia/Karachi',
}

function isCompanySummary(company) {
  return Boolean(
    company &&
    typeof company === 'object' &&
    !Array.isArray(company) &&
    typeof company.id === 'string' &&
    typeof company.companyName === 'string' &&
    typeof company.storeName === 'string' &&
    typeof company.subdomain === 'string' &&
    company.subdomain.trim(),
  )
}

function PlatformCompaniesPage() {
  const { csrfToken } = useAdminAuth()
  const [companies, setCompanies] = useState([])
  const [form, setForm] = useState(initialForm)
  const [invitationUrl, setInvitationUrl] = useState('')
  const [error, setError] = useState('')
  const [listError, setListError] = useState('')
  const [initialLoading, setInitialLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [operationInProgress, setOperationInProgress] = useState(false)
  const operationLock = useRef(false)
  const rootDomain = import.meta.env?.VITE_STOREFRONT_ROOT_DOMAIN ?? ''

  const loadCompanies = useCallback(async (signal) => {
    const payload = await adminApi('/platform/companies', { signal })
    const items = payload?.companies
    if (!Array.isArray(items) || items.some((company) => !isCompanySummary(company))) {
      throw new Error('The administration service returned an invalid store list.')
    }
    return items
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    loadCompanies(controller.signal)
      .then((items) => {
        setCompanies(items)
        setListError('')
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) setListError(requestError.message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setInitialLoading(false)
      })
    return () => controller.abort()
  }, [loadCompanies])

  async function refreshCompanies() {
    setRefreshing(true)
    try {
      setCompanies(await loadCompanies())
      setListError('')
    } catch (requestError) {
      setListError(requestError.message)
    } finally {
      setRefreshing(false)
    }
  }

  async function createCompany(event) {
    event.preventDefault()
    if (operationLock.current) return
    operationLock.current = true
    setOperationInProgress(true)
    setError('')
    setInvitationUrl('')
    try {
      const result = await adminApi('/platform/companies', {
        method: 'POST',
        body: form,
        csrfToken,
      })
      if (
        !isCompanySummary(result?.company) ||
        typeof result.invitationToken !== 'string' ||
        !result.invitationToken
      ) {
        throw new Error('The administration service returned an invalid store creation response.')
      }
      const url = new URL('/admin/accept-invitation', window.location.origin)
      url.searchParams.set('token', result.invitationToken)
      url.searchParams.set('store', result.company.subdomain)
      setInvitationUrl(url.href)
      setForm(initialForm)
      await refreshCompanies()
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      operationLock.current = false
      setOperationInProgress(false)
    }
  }

  async function updateCompany(companyId, updates) {
    if (operationLock.current) return
    operationLock.current = true
    setOperationInProgress(true)
    setError('')
    try {
      await adminApi(`/platform/companies/${companyId}`, {
        method: 'PATCH',
        body: updates,
        csrfToken,
      })
      await refreshCompanies()
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      operationLock.current = false
      setOperationInProgress(false)
    }
  }

  function openCompany(companyId) {
    try {
      window.localStorage.setItem('rivelune-admin-company', companyId)
      window.location.assign('/admin')
    } catch {
      setError('Browser storage is unavailable. Enable storage to select a store.')
    }
  }

  function clearSelection() {
    try {
      window.localStorage.removeItem('rivelune-admin-company')
    } catch {
      setError('Browser storage is unavailable. The selected store could not be cleared.')
    }
  }

  return (
    <section className="admin-page">
      <header className="admin-page-heading">
        <div>
          <p className="admin-eyebrow">RIVELUNE platform</p>
          <h1>Company accounts</h1>
          <p>Create tenant stores and send owner invitations. Store data remains scoped by company.</p>
        </div>
        <button className="admin-button" type="button" onClick={clearSelection}>Clear selected store</button>
      </header>
      {error && <p className="admin-inline-error" role="alert">{error}</p>}
      {listError && (
        <p className="admin-inline-error" role="alert">
          {listError}{' '}
          <button
            className="admin-button"
            type="button"
            onClick={refreshCompanies}
            disabled={refreshing || operationInProgress}
          >
            {refreshing ? 'Retrying…' : 'Retry'}
          </button>
        </p>
      )}
      {invitationUrl && (
        <section className="admin-panel" aria-live="polite">
          <h2>Owner invitation link</h2>
          <p>This link is shown only once. Share it with the intended owner through a secure channel.</p>
          <code className="admin-invitation-link">{invitationUrl}</code>
        </section>
      )}
      <section className="admin-panel">
        <div className="admin-panel-heading"><div><p className="admin-eyebrow">New tenant</p><h2>Create a company store</h2></div></div>
        <form className="admin-form-grid" onSubmit={createCompany}>
          <label>Company name<input value={form.companyName} onChange={(event) => setForm((value) => ({ ...value, companyName: event.target.value }))} required maxLength={180} /></label>
          <label>Store name<input value={form.storeName} onChange={(event) => setForm((value) => ({ ...value, storeName: event.target.value }))} required maxLength={120} /></label>
          <label>Subdomain<input value={form.subdomain} onChange={(event) => setForm((value) => ({ ...value, subdomain: event.target.value.toLowerCase() }))} required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" maxLength={63} /></label>
          <label>Owner name<input value={form.ownerName} onChange={(event) => setForm((value) => ({ ...value, ownerName: event.target.value }))} required maxLength={160} /></label>
          <label>Owner email<input type="email" value={form.ownerEmail} onChange={(event) => setForm((value) => ({ ...value, ownerEmail: event.target.value }))} required maxLength={254} /></label>
          <label>Country<input value={form.country} onChange={(event) => setForm((value) => ({ ...value, country: event.target.value }))} required maxLength={120} /></label>
          <label>Currency<input value={form.currency} onChange={(event) => setForm((value) => ({ ...value, currency: event.target.value.toUpperCase() }))} required pattern="[A-Z]{3}" maxLength={3} /></label>
          <label>Timezone<input value={form.timezone} onChange={(event) => setForm((value) => ({ ...value, timezone: event.target.value }))} required maxLength={64} /></label>
          <div className="admin-form-grid__full">
            <button className="admin-button admin-button--primary" type="submit" disabled={operationInProgress}>
              {operationInProgress ? 'Saving store…' : 'Create store and owner invite'}
            </button>
          </div>
        </form>
      </section>
      <section className="admin-panel">
        <div className="admin-panel-heading"><div><p className="admin-eyebrow">Tenant directory</p><h2>Stores</h2></div></div>
        {refreshing && <p role="status">Refreshing stores…</p>}
        {initialLoading ? <div className="admin-loading" role="status">Loading companies…</div> : companies.length === 0 ? (
          listError ? null : <p className="admin-empty-copy">No company stores are configured yet.</p>
        ) : (
          <div className="admin-company-list">
            {companies.map((company) => (
              <article key={company.id} className="admin-company-list__item">
                <div>
                  <strong>{company.storeName}</strong>
                  <span>{company.companyName} · {company.subdomain}{rootDomain ? `.${rootDomain}` : ''}</span>
                  <small>Owner: {company.ownerName || 'Not assigned'} · {company.ownerEmail || 'No email'}</small>
                  <small>{company.setupComplete ? 'Setup complete' : 'Setup incomplete'} · {company.currency} · {company.isActive ? 'Store active' : 'Store suspended'}</small>
                  <label>
                    Subscription plan
                    <select
                      value={company.planKey || 'starter'}
                    disabled={operationInProgress}
                      onChange={(event) => updateCompany(company.id, { planKey: event.target.value })}
                    >
                      <option value="starter">Starter</option>
                      <option value="growth">Growth</option>
                      <option value="scale">Scale</option>
                    </select>
                  </label>
                  <label>
                    Subscription status
                    <select
                      value={company.subscriptionStatus || 'trialing'}
                      disabled={operationInProgress}
                      onChange={(event) => updateCompany(company.id, { subscriptionStatus: event.target.value })}
                    >
                      <option value="trialing">Trial</option>
                      <option value="active">Active</option>
                      <option value="past_due">Past due</option>
                      <option value="canceled">Canceled</option>
                      <option value="suspended">Suspended</option>
                    </select>
                  </label>
                </div>
                <button className="admin-button" type="button" onClick={() => openCompany(company.id)} disabled={operationInProgress}>Open store dashboard</button>
                <button
                  className="admin-button"
                  type="button"
                  onClick={() => updateCompany(company.id, { isActive: !company.isActive })}
                  disabled={operationInProgress}
                >
                  {company.isActive ? 'Suspend store' : 'Reactivate store'}
                </button>
              </article>
            ))}
          </div>
        )}
      </section>
    </section>
  )
}

export default PlatformCompaniesPage
