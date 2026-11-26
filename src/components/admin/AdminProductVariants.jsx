import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAdminAuth } from '../../context/useAdminAuth.js'
import { adminApi } from '../../services/adminApi.js'

const emptyVariant = {
  sku: '',
  size: '',
  colorId: '',
  quantity: '0',
  lowStockThreshold: '5',
}

function AdminProductVariants({ product, onRefresh }) {
  const { csrfToken } = useAdminAuth()
  const [form, setForm] = useState(emptyVariant)
  const [colorForm, setColorForm] = useState({ name: '', colorHex: '' })
  const [colorDrafts, setColorDrafts] = useState({})
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function addColor(event) {
    event.preventDefault()
    setBusy(true)
    setMessage('')
    setError('')
    try {
      await adminApi(`/admin/products/${product.id}/colors`, {
        method: 'POST',
        csrfToken,
        body: { ...colorForm, colorHex: colorForm.colorHex || null },
      })
      setColorForm({ name: '', colorHex: '' })
      setMessage('Colour added.')
      await onRefresh()
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  async function saveColor(colorId) {
    const color = colorDrafts[colorId]
    setBusy(true)
    setMessage('')
    setError('')
    try {
      await adminApi(`/admin/products/${product.id}/colors/${colorId}`, {
        method: 'PATCH',
        csrfToken,
        body: { ...color, colorHex: color.colorHex || null },
      })
      setColorDrafts((current) => {
        const next = { ...current }
        delete next[colorId]
        return next
      })
      setMessage('Colour details saved.')
      await onRefresh()
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  async function addVariant(event) {
    event.preventDefault()
    setBusy(true)
    setMessage('')
    setError('')
    try {
      await adminApi(`/admin/products/${product.id}/variants`, {
        method: 'POST',
        csrfToken,
        body: {
          ...form,
          quantity: Number(form.quantity),
          lowStockThreshold: Number(form.lowStockThreshold),
        },
      })
      setForm(emptyVariant)
      setMessage('Variant added.')
      await onRefresh()
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  async function toggleVariant(variant) {
    setBusy(true)
    setMessage('')
    setError('')
    try {
      await adminApi(`/admin/products/${product.id}/variants/${variant.id}`, {
        method: 'PATCH',
        csrfToken,
        body: { isActive: !variant.isActive },
      })
      setMessage('Variant status updated.')
      await onRefresh()
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="admin-panel">
      <div className="admin-panel-heading">
        <div>
          <p className="admin-eyebrow">Sizes and colours</p>
          <h2>Product variants</h2>
        </div>
        <Link className="admin-text-link" to="/admin/inventory">Manage stock</Link>
      </div>

      {(product.colors ?? []).length > 0 ? (
        <div className="admin-color-management">
          {product.colors.map((color) => {
            const draft = colorDrafts[color.id] ?? { name: color.name, colorHex: color.hex ?? '' }
            return (
              <form className="admin-color-management__item" key={color.id} onSubmit={(event) => {
                event.preventDefault()
                void saveColor(color.id)
              }}>
                <span className="admin-color-value">
                  <i style={{ backgroundColor: draft.colorHex || '#d8d4c9' }} />
                  {color.name}
                </span>
                <label>
                  Colour name
                  <input
                    required
                    maxLength={80}
                    value={draft.name}
                    onChange={(event) => setColorDrafts((current) => ({
                      ...current,
                      [color.id]: { ...draft, name: event.target.value },
                    }))}
                  />
                </label>
                <label>
                  Colour value
                  <input
                    type="text"
                    pattern="#[0-9a-fA-F]{6}"
                    maxLength={7}
                    placeholder="#D8CBB7"
                    value={draft.colorHex}
                    onChange={(event) => setColorDrafts((current) => ({
                      ...current,
                      [color.id]: { ...draft, colorHex: event.target.value },
                    }))}
                  />
                </label>
                <button className="admin-button admin-button--outline" type="submit" disabled={busy}>
                  Save colour
                </button>
              </form>
            )
          })}
        </div>
      ) : (
        <p className="admin-empty-copy">Add the product colours before creating size and stock variants.</p>
      )}

      <form className="admin-form admin-form--grid admin-form--separated" onSubmit={addColor}>
        <label>New colour name<input required maxLength={80} value={colorForm.name} onChange={(event) => setColorForm({ ...colorForm, name: event.target.value })} /></label>
        <label>Colour value<input type="text" pattern="#[0-9a-fA-F]{6}" maxLength={7} placeholder="#D8CBB7" value={colorForm.colorHex} onChange={(event) => setColorForm({ ...colorForm, colorHex: event.target.value })} /></label>
        <div className="admin-form__wide">
          <button className="admin-button admin-button--outline" type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Add colour'}
          </button>
        </div>
      </form>

      {product.variants.length > 0 ? (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr><th>Variant SKU</th><th>Colour</th><th>Size</th><th>Stock</th><th>Status</th><th /></tr>
            </thead>
            <tbody>
              {product.variants.map((variant) => (
                <tr key={variant.id}>
                  <td>{variant.sku}</td>
                  <td>
                    <span className="admin-color-value">
                      {variant.colorHex && <i style={{ backgroundColor: variant.colorHex }} />}
                      {variant.color}
                    </span>
                  </td>
                  <td>{variant.size}</td>
                  <td>{variant.stock}</td>
                  <td><span className={`admin-status ${variant.isActive ? 'admin-status--active' : 'admin-status--archived'}`}>{variant.isActive ? 'Active' : 'Inactive'}</span></td>
                  <td>
                    <button className="admin-button admin-button--outline" type="button" disabled={busy} onClick={() => toggleVariant(variant)}>
                      {variant.isActive ? 'Deactivate' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="admin-empty-copy">Add a size variant for each colour with its opening stock.</p>
      )}

      <form className="admin-form admin-form--grid admin-form--separated" onSubmit={addVariant}>
        <label>Variant SKU<input required maxLength={100} value={form.sku} onChange={(event) => setForm({ ...form, sku: event.target.value })} /></label>
        <label>Size<input required maxLength={50} value={form.size} onChange={(event) => setForm({ ...form, size: event.target.value })} /></label>
        <label>Colour
          <select required value={form.colorId} onChange={(event) => setForm({ ...form, colorId: event.target.value })}>
            <option value="">Choose colour</option>
            {(product.colors ?? []).map((color) => (
              <option value={color.id} key={color.id}>{color.name}</option>
            ))}
          </select>
        </label>
        <label>Opening stock<input type="number" min="0" max="1000000" step="1" required value={form.quantity} onChange={(event) => setForm({ ...form, quantity: event.target.value })} /></label>
        <label>Low-stock alert at<input type="number" min="0" max="1000000" step="1" required value={form.lowStockThreshold} onChange={(event) => setForm({ ...form, lowStockThreshold: event.target.value })} /></label>
        <div className="admin-form__wide">
          <button className="admin-button admin-button--outline" type="submit" disabled={busy || (product.colors ?? []).length === 0}>
            {busy ? 'Saving…' : 'Add variant'}
          </button>
        </div>
      </form>
      {error && <p className="admin-inline-error" role="alert">{error}</p>}
      {message && <p className="admin-success" role="status">{message}</p>}
    </section>
  )
}

export default AdminProductVariants
