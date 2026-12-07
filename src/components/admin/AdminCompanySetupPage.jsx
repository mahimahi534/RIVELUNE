import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAdminAuth } from '../../context/useAdminAuth.js'
import { adminApi, uploadAdminImageDirect } from '../../services/adminApi.js'
import AdminMessage from './AdminMessage.jsx'

const initialForm = {
  companyName: '',
  storeName: '',
  subdomain: '',
  logoUrl: null,
  faviconUrl: null,
  stampUrl: null,
  tagline: '',
  primaryColor: '#292621',
  secondaryColor: '#d6d1c6',
  theme: 'system',
  description: '',
  contactEmail: '',
  contactPhone: '',
  address: '',
  city: '',
  country: 'Pakistan',
  currency: 'PKR',
  timezone: 'Asia/Karachi',
}

function isCompanySettings(company) {
  return Boolean(
    company &&
    typeof company === 'object' &&
    !Array.isArray(company) &&
    typeof company.storeName === 'string' &&
    typeof company.subdomain === 'string' &&
    company.subdomain.trim(),
  )
}

function AdminCompanySetupPage() {
  const { csrfToken, admin } = useAdminAuth()
  const [form, setForm] = useState(initialForm)
  const [company, setCompany] = useState(null)
  const [domain, setDomain] = useState('')
  const [verification, setVerification] = useState(null)
  const [invite, setInvite] = useState({ email: '', fullName: '', role: 'admin' })
  const [team, setTeam] = useState([])
  const [invitationUrl, setInvitationUrl] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadAttempt, setLoadAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const requests = [
      adminApi('/admin/company', { signal: controller.signal })
      .then((payload) => {
        const settings = payload?.company
        if (!isCompanySettings(settings)) {
          throw new Error('The administration service returned invalid store settings.')
        }
        setCompany(settings)
        setForm(Object.fromEntries(
          Object.keys(initialForm).map((field) => [
            field,
            settings[field] ?? initialForm[field],
          ]),
        ))
        setDomain(settings.customDomain ?? '')
      }),
    ]
    if (admin.role === 'owner') {
      requests.push(
        adminApi('/admin/company/team', { signal: controller.signal })
          .then(({ admins }) => {
            if (!Array.isArray(admins) || admins.some((member) => !member || typeof member !== 'object')) {
              throw new Error('The administration service returned an invalid store team.')
            }
            setTeam(admins)
          }),
      )
    }
    Promise.all(requests)
      .catch((requestError) => {
        if (!controller.signal.aborted) setError(requestError.message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [admin.role, loadAttempt])

  function updateField(event) {
    const { name, value } = event.target
    setForm((current) => ({ ...current, [name]: value }))
  }

  async function saveCompany(event) {
    event.preventDefault()
    setError('')
    setNotice('')
    try {
      const payload = await adminApi('/admin/company', {
        method: 'PATCH',
        csrfToken,
        body: {
          ...form,
          tagline: form.tagline || null,
          description: form.description || null,
          contactEmail: form.contactEmail || null,
          contactPhone: form.contactPhone || null,
          address: form.address || null,
          city: form.city || null,
        },
      })
      const saved = payload?.company
      if (!isCompanySettings(saved)) {
        throw new Error('The administration service returned invalid store settings.')
      }
      setCompany(saved)
      setNotice('Store settings saved.')
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  async function uploadBrand(event, brandType) {
    const file = event.target.files?.[0]
    if (!file) return
    const fields = { logo: 'logoUrl', favicon: 'faviconUrl', stamp: 'stampUrl' }
    const labels = { logo: 'Logo', favicon: 'Favicon', stamp: 'Store stamp' }
    const field = fields[brandType]
    setError('')
    try {
      if (!field) throw new Error('This store image type is not supported.')
      const payload = await uploadAdminImageDirect('/admin/company/brand-image', {
        file,
        brandType,
        csrfToken,
      })
      const saved = payload?.company
      if (!isCompanySettings(saved)) {
        throw new Error('The administration service returned invalid store settings.')
      }
      setCompany(saved)
      setForm((current) => ({ ...current, [field]: saved[field] }))
      setNotice(`${labels[brandType]} uploaded.`)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      event.target.value = ''
    }
  }

  async function requestDomain(event) {
    event.preventDefault()
    setError('')
    setNotice('')
    try {
      const { domain: requested } = await adminApi('/admin/company/domain', {
        method: 'POST',
        csrfToken,
        body: { domain },
      })
      setVerification(requested)
      setNotice('Add the DNS TXT record shown below, then verify it.')
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  async function verifyDomain() {
    setError('')
    try {
      const { domain: verified } = await adminApi('/admin/company/domain/verify', {
        method: 'POST',
        csrfToken,
      })
      setVerification(verified)
      setCompany((current) => ({ ...current, customDomainVerified: true }))
      setNotice('Custom domain verified. DNS and TLS routing still need to be configured with your hosting provider.')
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  async function completeSetup() {
    setError('')
    try {
      const payload = await adminApi('/admin/company/setup-complete', {
        method: 'POST',
        csrfToken,
      })
      const saved = payload?.company
      if (!isCompanySettings(saved)) {
        throw new Error('The administration service returned invalid store settings.')
      }
      setCompany(saved)
      setNotice('Company setup marked complete.')
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  async function inviteAdmin(event) {
    event.preventDefault()
    setError('')
    try {
      const { invitation } = await adminApi('/admin/company/invitations', {
        method: 'POST',
        csrfToken,
        body: invite,
      })
      const url = new URL('/admin/accept-invitation', window.location.origin)
      url.searchParams.set('token', invitation.invitationToken)
      url.searchParams.set('store', company.subdomain)
      setInvitationUrl(url.href)
      setInvite({ email: '', fullName: '', role: 'admin' })
      setNotice('Invitation created. Copy the invitation link and send it to the administrator securely.')
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  async function updateTeamMember(member, updates) {
    setError('')
    try {
      await adminApi(`/admin/company/team/${member.id}`, {
        method: 'PATCH',
        csrfToken,
        body: updates,
      })
      const payload = await adminApi('/admin/company/team')
      const admins = payload?.admins
      if (!Array.isArray(admins) || admins.some((teamMember) => !teamMember || typeof teamMember !== 'object')) {
        throw new Error('The administration service returned an invalid store team.')
      }
      setTeam(admins)
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  if (loading) {
    return <div className="admin-loading" role="status">Loading company settings…</div>
  }
  if (error && !company) {
    return (
      <AdminMessage
        title="Company settings could not be loaded."
        description={error}
        onRetry={() => {
          setError('')
          setLoading(true)
          setLoadAttempt((attempt) => attempt + 1)
        }}
      />
    )
  }
  if (!company) {
    return (
      <AdminMessage
        title="Store settings are unavailable."
        description="No store is selected for this account."
        onRetry={() => {
          setError('')
          setLoading(true)
          setLoadAttempt((attempt) => attempt + 1)
        }}
      />
    )
  }

  const storefrontRoot = import.meta.env?.VITE_STOREFRONT_ROOT_DOMAIN
  const storefrontUrl = company.customDomainVerified && company.customDomain
    ? `https://${company.customDomain}`
    : storefrontRoot
      ? `https://${company.subdomain}.${storefrontRoot}`
      : `https://${company.subdomain}.<your-store-domain>`

  return (
    <section className="admin-page">
      <header className="admin-page-heading">
        <div>
          <p className="admin-eyebrow">Company setup</p>
          <h1>Make this store yours.</h1>
          <p>Keep your business identity and storefront settings separate from the RIVELUNE platform.</p>
        </div>
      </header>
      {error && <p className="admin-inline-error" role="alert">{error}</p>}
      {notice && <p className="admin-inline-notice" role="status">{notice}</p>}
      <form className="admin-panel admin-company-form" onSubmit={saveCompany}>
        <div className="admin-panel-heading">
          <div><p className="admin-eyebrow">Identity and branding</p><h2>Store details</h2></div>
          {company?.setupComplete && <span className="admin-status admin-status--delivered">Setup complete</span>}
        </div>
        <div className="admin-form-grid">
          <label>Company / business name<input name="companyName" value={form.companyName} onChange={updateField} required maxLength={180} /></label>
          <label>Customer-facing store name<input name="storeName" value={form.storeName} onChange={updateField} required maxLength={120} /></label>
          <label>Store URL slug<input name="subdomain" value={form.subdomain} onChange={updateField} required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" maxLength={63} /></label>
          <label>Tagline<input name="tagline" value={form.tagline ?? ''} onChange={updateField} maxLength={180} /></label>
          <label>Primary brand colour<input name="primaryColor" type="color" value={form.primaryColor} onChange={updateField} /></label>
          <label>Secondary brand colour<input name="secondaryColor" type="color" value={form.secondaryColor} onChange={updateField} /></label>
          <label>Store theme<select name="theme" value={form.theme} onChange={updateField}><option value="system">System preference</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
          <label>Currency<input name="currency" value={form.currency} onChange={updateField} required pattern="[A-Za-z]{3}" maxLength={3} /></label>
          <label>Country<input name="country" value={form.country} onChange={updateField} required maxLength={120} /></label>
          <label>Timezone<input name="timezone" value={form.timezone} onChange={updateField} required maxLength={64} /></label>
          <label>Contact email<input name="contactEmail" type="email" value={form.contactEmail ?? ''} onChange={updateField} maxLength={254} /></label>
          <label>Contact phone<input name="contactPhone" value={form.contactPhone ?? ''} onChange={updateField} maxLength={32} /></label>
          <label>City<input name="city" value={form.city ?? ''} onChange={updateField} maxLength={120} /></label>
          <label className="admin-form-grid__full">Business address<textarea name="address" value={form.address ?? ''} onChange={updateField} rows={3} maxLength={2000} /></label>
          <label className="admin-form-grid__full">Business description<textarea name="description" value={form.description ?? ''} onChange={updateField} rows={4} maxLength={5000} /></label>
        </div>
        <div className="admin-company-brand-assets">
          <label>Company logo<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => uploadBrand(event, 'logo')} /></label>
          {form.logoUrl && <img src={form.logoUrl} alt={`${form.storeName} logo preview`} />}
          <label>Favicon<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => uploadBrand(event, 'favicon')} /></label>
          {form.faviconUrl && <img src={form.faviconUrl} alt="Favicon preview" />}
          <label>Store stamp<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => uploadBrand(event, 'stamp')} /></label>
          {form.stampUrl && <img src={form.stampUrl} alt="Store stamp preview" />}
        </div>
        <div className="admin-form-actions">
          <button className="admin-button admin-button--primary" type="submit">Save store settings</button>
          <button className="admin-button" type="button" onClick={completeSetup} disabled={company?.setupComplete}>Mark setup complete</button>
          <a className="admin-button" href={storefrontUrl} target="_blank" rel="noreferrer">View storefront</a>
        </div>
      </form>

      <section className="admin-panel">
        <div className="admin-panel-heading"><div><p className="admin-eyebrow">Custom domain</p><h2>Connect a store URL</h2></div></div>
        <p>Configure DNS and TLS with your hosting provider. After verification, point the domain to your storefront hosting.</p>
        <form className="admin-inline-form" onSubmit={requestDomain}>
          <label htmlFor="custom-store-domain">Custom domain</label>
          <input id="custom-store-domain" type="text" value={domain} onChange={(event) => setDomain(event.target.value)} placeholder="shop.example.com" required />
          <button className="admin-button admin-button--primary" type="submit">Request verification</button>
        </form>
        {verification && (
          <div className="admin-domain-verification">
            <p>Add this TXT record at your DNS provider:</p>
            <code>{verification.recordName ?? verification.domain}</code>
            <code>{verification.recordValue ?? (verification.verified ? 'Verified' : 'Awaiting DNS verification')}</code>
            {!verification.verified && <button className="admin-button" type="button" onClick={verifyDomain}>Verify DNS record</button>}
          </div>
        )}
      </section>

      {admin.role === 'owner' && (
        <section className="admin-panel">
          <div className="admin-panel-heading"><div><p className="admin-eyebrow">Team access</p><h2>Invite an administrator</h2></div></div>
          <form className="admin-inline-form" onSubmit={inviteAdmin}>
            <label>Email<input type="email" value={invite.email} onChange={(event) => setInvite((value) => ({ ...value, email: event.target.value }))} required /></label>
            <label>Name<input value={invite.fullName} onChange={(event) => setInvite((value) => ({ ...value, fullName: event.target.value }))} required maxLength={160} /></label>
            <label>Role<select value={invite.role} onChange={(event) => setInvite((value) => ({ ...value, role: event.target.value }))}><option value="admin">Admin</option><option value="staff">Staff</option></select></label>
            <button className="admin-button admin-button--primary" type="submit">Create invitation</button>
          </form>
          {invitationUrl && <p className="admin-invitation-link">Invitation link: <a href={invitationUrl}>{invitationUrl}</a></p>}
          <div className="admin-company-team">
            <h3>Store administrators</h3>
            {team.map((member) => (
              <div className="admin-company-team__member" key={member.id}>
                <span><strong>{member.fullName}</strong> · {member.email} · {member.role}</span>
                {member.role !== 'owner' && (
                  <>
                    <select
                      aria-label={`Role for ${member.fullName}`}
                      value={member.role}
                      onChange={(event) => updateTeamMember(member, { role: event.target.value })}
                    >
                      <option value="admin">Admin</option>
                      <option value="staff">Staff</option>
                    </select>
                    <button
                      className="admin-button"
                      type="button"
                      onClick={() => updateTeamMember(member, { isActive: !member.isActive })}
                    >
                      {member.isActive ? 'Deactivate' : 'Reactivate'}
                    </button>
                  </>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="admin-panel">
        <div className="admin-panel-heading"><div><p className="admin-eyebrow">Checkout setup</p><h2>Payments and delivery</h2></div></div>
        <p>Configure store-specific wallet accounts and delivery prices. Checkout uses these server-side settings.</p>
        <div className="admin-form-actions"><Link className="admin-button" to="/admin/payment-settings">Payment accounts</Link><Link className="admin-button" to="/admin/shipping">Shipping zones and rates</Link></div>
      </section>
    </section>
  )
}

export default AdminCompanySetupPage
