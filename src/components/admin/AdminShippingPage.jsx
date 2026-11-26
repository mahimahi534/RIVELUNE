import { useEffect, useState } from 'react'
import AdminMessage from './AdminMessage.jsx'
import { useAdminAuth } from '../../context/useAdminAuth.js'
import { adminApi } from '../../services/adminApi.js'

function nullableText(value) {
  const trimmed = value.trim()
  return trimmed || null
}

function AdminShippingPage() {
  const { csrfToken } = useAdminAuth()
  const [configuration, setConfiguration] = useState(null)
  const [loading, setLoading] = useState(true)
  const [retryToken, setRetryToken] = useState(0)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [saving, setSaving] = useState(false)

  async function load(signal) {
    try {
      setConfiguration(await adminApi('/admin/shipping', { signal }))
    } catch (requestError) {
      if (requestError?.name !== 'AbortError') setError(requestError.message)
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    adminApi('/admin/shipping', { signal: controller.signal })
      .then(setConfiguration)
      .catch((requestError) => {
        if (requestError?.name !== 'AbortError') setError(requestError.message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [retryToken])

  async function mutate(path, method, body) {
    setSaving(true)
    setError('')
    setSuccess('')
    try {
      await adminApi(path, { method, body, csrfToken })
      setSuccess('Shipping settings saved.')
      await load()
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSaving(false)
    }
  }

  function submitSettings(event) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    void mutate('/admin/shipping/settings', 'PATCH', {
      defaultShippingFee: data.get('defaultShippingFee'),
      freeShippingThreshold: nullableText(String(data.get('freeShippingThreshold') ?? '')),
      cashOnDeliveryEnabled: data.get('cashOnDeliveryEnabled') === 'on',
    })
  }

  function submitZone(event) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    void mutate('/admin/shipping/zones', 'POST', {
      code: String(data.get('code')).trim().toLowerCase(),
      name: String(data.get('name')).trim(),
      description: nullableText(String(data.get('description') ?? '')),
    })
    event.currentTarget.reset()
  }

  function submitExistingZone(event, id) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    void mutate(`/admin/shipping/zones/${id}`, 'PATCH', {
      code: String(data.get('code')).trim().toLowerCase(),
      name: String(data.get('name')).trim(),
      description: nullableText(String(data.get('description') ?? '')),
      isActive: data.get('isActive') === 'on',
    })
  }

  function submitRate(event, id) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const minDays = String(data.get('minimumDeliveryDays') ?? '')
    const maxDays = String(data.get('maximumDeliveryDays') ?? '')
    void mutate(`/admin/shipping/rates/${id}`, 'PATCH', {
      shippingZoneId: String(data.get('shippingZoneId')),
      city: String(data.get('city')).trim(),
      area: nullableText(String(data.get('area') ?? '')),
      shippingFee: String(data.get('shippingFee')),
      freeShippingThreshold: nullableText(String(data.get('freeShippingThreshold') ?? '')),
      minimumDeliveryDays: minDays ? Number(minDays) : null,
      maximumDeliveryDays: maxDays ? Number(maxDays) : null,
      isActive: data.get('isActive') === 'on',
    })
  }

  function submitNewRate(event) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const minDays = String(data.get('minimumDeliveryDays') ?? '')
    const maxDays = String(data.get('maximumDeliveryDays') ?? '')
    void mutate('/admin/shipping/rates', 'POST', {
      shippingZoneId: String(data.get('shippingZoneId')),
      city: String(data.get('city')).trim(),
      area: nullableText(String(data.get('area') ?? '')),
      shippingFee: String(data.get('shippingFee')),
      freeShippingThreshold: nullableText(String(data.get('freeShippingThreshold') ?? '')),
      minimumDeliveryDays: minDays ? Number(minDays) : null,
      maximumDeliveryDays: maxDays ? Number(maxDays) : null,
      isActive: true,
    })
    event.currentTarget.reset()
  }

  if (loading && !configuration) return <div className="admin-loading" role="status">Loading shipping configuration…</div>
  if (error && !configuration) {
    return (
      <AdminMessage
        title="Shipping configuration could not be loaded."
        description={error}
        onRetry={() => {
          setLoading(true)
          setError('')
          setRetryToken((value) => value + 1)
        }}
      />
    )
  }
  if (!configuration) return null

  return (
    <section className="admin-page">
      <header className="admin-page-heading">
        <div>
          <p className="admin-eyebrow">Delivery configuration</p>
          <h1>Shipping</h1>
          <p>Checkout uses these server-side fees, thresholds, active zones, and estimates.</p>
        </div>
      </header>
      {error && <p className="admin-inline-error" role="alert">{error}</p>}
      {success && <p className="admin-success-message" role="status">{success}</p>}
      <section className="admin-panel">
        <div className="admin-panel-heading">
          <div><p className="admin-eyebrow">Store defaults</p><h2>Shipping settings · {configuration.settings.currency}</h2></div>
        </div>
        <form className="admin-form admin-form--grid" onSubmit={submitSettings}>
          <label>
            Default delivery charge
            <input name="defaultShippingFee" inputMode="decimal" pattern="\\d{1,10}(\\.\\d{1,2})?"
              defaultValue={configuration.settings.defaultShippingFee} required />
          </label>
          <label>
            Free shipping threshold (optional)
            <input name="freeShippingThreshold" inputMode="decimal" pattern="\\d{1,10}(\\.\\d{1,2})?"
              defaultValue={configuration.settings.freeShippingThreshold ?? ''} />
          </label>
          <label className="admin-checkbox-label">
            <input name="cashOnDeliveryEnabled" type="checkbox"
              defaultChecked={configuration.settings.cashOnDeliveryEnabled} />
            Accept cash on delivery
          </label>
          <button className="admin-button admin-button--primary admin-form__wide" type="submit" disabled={saving}>
            Save shipping settings
          </button>
        </form>
      </section>

      <section className="admin-panel">
        <div className="admin-panel-heading">
          <div><p className="admin-eyebrow">Service areas</p><h2>Shipping zones</h2></div>
        </div>
        <form className="admin-form admin-form--grid admin-form--separated" onSubmit={submitZone}>
          <label>Zone code<input name="code" pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={60} required /></label>
          <label>Zone name<input name="name" maxLength={140} required /></label>
          <label className="admin-form__wide">Description<input name="description" maxLength={500} /></label>
          <button className="admin-button admin-button--outline admin-form__wide" type="submit" disabled={saving}>
            Add shipping zone
          </button>
        </form>
        {configuration.zones.length === 0 ? (
          <p className="admin-empty-copy">No zones yet. The default fee will apply until a matching active rate is added.</p>
        ) : (
          <div className="admin-shipping-zones">
            {configuration.zones.map((zone) => (
              <article className="admin-shipping-zone" key={zone.id}>
                <form className="admin-form admin-form--grid" onSubmit={(event) => submitExistingZone(event, zone.id)}>
                  <label>Zone code<input name="code" defaultValue={zone.code} maxLength={60} required /></label>
                  <label>Zone name<input name="name" defaultValue={zone.name} maxLength={140} required /></label>
                  <label className="admin-form__wide">Description<input name="description" defaultValue={zone.description ?? ''} maxLength={500} /></label>
                  <label className="admin-checkbox-label">
                    <input type="checkbox" name="isActive" defaultChecked={zone.isActive} />
                    Zone active
                  </label>
                  <button className="admin-button admin-button--outline" type="submit" disabled={saving}>Save zone</button>
                </form>
                <h3>Delivery rates</h3>
                {zone.rates.map((rate) => (
                  <form className="admin-rate-form" key={rate.id} onSubmit={(event) => submitRate(event, rate.id)}>
                    <label>Zone
                      <select name="shippingZoneId" defaultValue={rate.shippingZoneId}>
                        {configuration.zones.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
                      </select>
                    </label>
                    <label>City<input name="city" defaultValue={rate.city} maxLength={120} required /></label>
                    <label>Region / area<input name="area" defaultValue={rate.area ?? ''} maxLength={160} /></label>
                    <label>Delivery fee<input name="shippingFee" defaultValue={rate.shippingFee} inputMode="decimal" required /></label>
                    <label>Free threshold<input name="freeShippingThreshold" defaultValue={rate.freeShippingThreshold ?? ''} inputMode="decimal" /></label>
                    <label>Minimum days<input name="minimumDeliveryDays" type="number" min="0" max="120" defaultValue={rate.minimumDeliveryDays ?? ''} /></label>
                    <label>Maximum days<input name="maximumDeliveryDays" type="number" min="0" max="120" defaultValue={rate.maximumDeliveryDays ?? ''} /></label>
                    <label className="admin-checkbox-label">
                      <input name="isActive" type="checkbox" defaultChecked={rate.isActive} /> Rate active
                    </label>
                    <button className="admin-button admin-button--outline" type="submit" disabled={saving}>Save rate</button>
                  </form>
                ))}
                <form className="admin-rate-form admin-rate-form--new" onSubmit={submitNewRate}>
                  <input type="hidden" name="shippingZoneId" value={zone.id} />
                  <label>City<input name="city" maxLength={120} required /></label>
                  <label>Region / area<input name="area" maxLength={160} /></label>
                  <label>Delivery fee<input name="shippingFee" inputMode="decimal" required /></label>
                  <label>Free threshold<input name="freeShippingThreshold" inputMode="decimal" /></label>
                  <label>Minimum days<input name="minimumDeliveryDays" type="number" min="0" max="120" /></label>
                  <label>Maximum days<input name="maximumDeliveryDays" type="number" min="0" max="120" /></label>
                  <button className="admin-button admin-button--primary" type="submit" disabled={saving}>Add rate</button>
                </form>
              </article>
            ))}
          </div>
        )}
      </section>
    </section>
  )
}

export default AdminShippingPage
