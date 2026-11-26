import { useEffect, useState } from 'react'
import AdminMessage from './AdminMessage.jsx'
import { useAdminAuth } from '../../context/useAdminAuth.js'
import { adminApi } from '../../services/adminApi.js'

function AdminPaymentSettingsPage() {
  const { csrfToken } = useAdminAuth()
  const [settings, setSettings] = useState(null)
  const [loading, setLoading] = useState(true)
  const [retryToken, setRetryToken] = useState(0)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    adminApi('/admin/payment-settings', { signal: controller.signal })
      .then(({ settings: loaded }) => setSettings({
        easypaisa: loaded.easypaisa,
        jazzcash: loaded.jazzcash,
      }))
      .catch((requestError) => {
        if (requestError?.name !== 'AbortError') setError(requestError.message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [retryToken])

  function update(method, field, value) {
    setSettings((current) => ({
      ...current,
      [method]: { ...current[method], [field]: value },
    }))
  }

  async function save(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setSuccess('')
    try {
      const { settings: saved } = await adminApi('/admin/payment-settings', {
        method: 'PATCH',
        body: settings,
        csrfToken,
      })
      setSettings({ easypaisa: saved.easypaisa, jazzcash: saved.jazzcash })
      setSuccess('Payment instructions saved.')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <div className="admin-loading" role="status">Loading payment instructions…</div>
  if (error && !settings) {
    return (
      <AdminMessage
        title="Payment settings could not be loaded."
        description={error}
        onRetry={() => {
          setLoading(true)
          setError('')
          setRetryToken((value) => value + 1)
        }}
      />
    )
  }
  if (!settings) return null

  return (
    <section className="admin-page">
      <header className="admin-page-heading">
        <div>
          <p className="admin-eyebrow">Customer payment details</p>
          <h1>Payment methods</h1>
          <p>These account details appear to customers at checkout. Never enter a wallet PIN or OTP here.</p>
        </div>
      </header>
      <section className="admin-panel">
        <form className="admin-form" onSubmit={save}>
          {['easypaisa', 'jazzcash'].map((method) => (
            <fieldset className="admin-payment-settings" key={method}>
              <legend>{method === 'easypaisa' ? 'Easypaisa' : 'JazzCash'}</legend>
              <label className="admin-checkbox-label">
                <input
                  type="checkbox"
                  checked={settings[method].enabled}
                  onChange={(event) => update(method, 'enabled', event.target.checked)}
                />
                Accept {method === 'easypaisa' ? 'Easypaisa' : 'JazzCash'} transfers
              </label>
              <div className="admin-form--grid admin-form">
                <label>
                  Account holder name
                  <input value={settings[method].accountName}
                    onChange={(event) => update(method, 'accountName', event.target.value)}
                    maxLength={160} disabled={!settings[method].enabled} />
                </label>
                <label>
                  Account or mobile number
                  <input value={settings[method].accountNumber}
                    onChange={(event) => update(method, 'accountNumber', event.target.value)}
                    maxLength={80} disabled={!settings[method].enabled} />
                </label>
                <label className="admin-form__wide">
                  Customer instructions
                  <textarea value={settings[method].instructions}
                    onChange={(event) => update(method, 'instructions', event.target.value)}
                    maxLength={500} disabled={!settings[method].enabled} />
                </label>
              </div>
            </fieldset>
          ))}
          {error && <p className="admin-inline-error" role="alert">{error}</p>}
          {success && <p className="admin-success-message" role="status">{success}</p>}
          <button className="admin-button admin-button--primary" type="submit" disabled={saving}>
            {saving ? 'Saving…' : 'Save payment methods'}
          </button>
        </form>
      </section>
    </section>
  )
}

export default AdminPaymentSettingsPage
