import { useEffect, useState } from 'react'
import AdminMessage from './AdminMessage.jsx'
import { useAdminAuth } from '../../context/useAdminAuth.js'
import { adminApi } from '../../services/adminApi.js'

function InventoryRow({ item, csrfToken, onSaved }) {
  const [quantity, setQuantity] = useState(String(item.quantity))
  const [reason, setReason] = useState('correction')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setError('')
    setSaved(false)
    setSaving(true)
    try {
      await adminApi(
        `/admin/products/${item.productId}/variants/${item.variantId}/inventory`,
        {
          method: 'PATCH',
          csrfToken,
          body: { quantity: Number(quantity), reason, notes: notes || null },
        },
      )
      setSaved(true)
      setNotes('')
      await onSaved()
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <tr>
      <td>
        <strong>{item.productName}</strong>
        <small>{item.productSku}</small>
      </td>
      <td>{item.color} · {item.size}<small>{item.variantSku}</small></td>
      <td>
        <span className={item.quantity <= item.lowStockThreshold ? 'admin-stock admin-stock--low' : 'admin-stock'}>
          {item.quantity}
        </span>
        <small>Alert at {item.lowStockThreshold}</small>
      </td>
      <td>
        <form className="admin-inventory-form" onSubmit={submit}>
          <label className="admin-sr-only" htmlFor={`quantity-${item.variantId}`}>New stock quantity</label>
          <input
            id={`quantity-${item.variantId}`}
            type="number"
            min="0"
            max="1000000"
            step="1"
            required
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
          />
          <label className="admin-sr-only" htmlFor={`reason-${item.variantId}`}>Adjustment reason</label>
          <select
            id={`reason-${item.variantId}`}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          >
            <option value="restock">Restock</option>
            <option value="return">Return</option>
            <option value="correction">Correction</option>
          </select>
          <label className="admin-sr-only" htmlFor={`notes-${item.variantId}`}>Adjustment notes</label>
          <input
            id={`notes-${item.variantId}`}
            type="text"
            maxLength="500"
            placeholder="Reason notes (optional)"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
          <button className="admin-button admin-button--outline" type="submit" disabled={saving}>
            {saving ? 'Saving…' : 'Adjust'}
          </button>
        </form>
        {error && <p className="admin-inline-error" role="alert">{error}</p>}
        {saved && <p className="admin-success" role="status">Stock adjustment recorded.</p>}
      </td>
      <td><span className={`admin-status ${item.isActive ? 'admin-status--active' : 'admin-status--archived'}`}>{item.isActive ? 'Active' : 'Inactive'}</span></td>
    </tr>
  )
}

function AdminInventoryPage() {
  const { csrfToken } = useAdminAuth()
  const [search, setSearch] = useState('')
  const [lowStock, setLowStock] = useState(true)
  const [retryToken, setRetryToken] = useState(0)
  const [response, setResponse] = useState({ key: '', inventory: [], error: null })
  const requestKey = JSON.stringify({ search: search.trim(), lowStock, retryToken })

  useEffect(() => {
    const controller = new AbortController()
    const query = new URLSearchParams()
    if (search.trim()) query.set('search', search.trim())
    query.set('lowStock', String(lowStock))
    adminApi(`/admin/inventory?${query}`, { signal: controller.signal })
      .then(({ inventory }) => setResponse({ key: requestKey, inventory, error: null }))
      .catch((error) => {
        if (error?.name === 'AbortError') return
        setResponse({ key: requestKey, inventory: [], error })
      })
    return () => controller.abort()
  }, [requestKey, search, lowStock])

  const current = response.key === requestKey

  return (
    <section className="admin-page">
      <header className="admin-page-heading">
        <div>
          <p className="admin-eyebrow">Stock control</p>
          <h1>Inventory</h1>
          <p>Every adjustment is checked against the current quantity and recorded in the stock ledger.</p>
        </div>
      </header>

      <section className="admin-panel">
        <div className="admin-filters">
          <label>
            Search products and variants
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Product or SKU"
            />
          </label>
          <label>
            Stock view
            <select value={String(lowStock)} onChange={(event) => setLowStock(event.target.value === 'true')}>
              <option value="true">At or below alert level</option>
              <option value="false">Above alert level</option>
            </select>
          </label>
        </div>

        {!current ? (
          <div className="admin-loading" role="status">Loading inventory…</div>
        ) : response.error ? (
          <AdminMessage
            title="Inventory could not be loaded."
            description={response.error.message}
            onRetry={() => setRetryToken((value) => value + 1)}
          />
        ) : response.inventory.length === 0 ? (
          <div className="admin-empty">
            <h2>No variants match this stock view.</h2>
            <p>Try a different search or stock filter.</p>
          </div>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table admin-table--inventory">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Variant</th>
                  <th>Current stock</th>
                  <th>Set quantity and reason</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {response.inventory.map((item) => (
                  <InventoryRow
                    key={item.variantId}
                    item={item}
                    csrfToken={csrfToken}
                    onSaved={() => setRetryToken((value) => value + 1)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  )
}

export default AdminInventoryPage
