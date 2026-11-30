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

const isSameSize = (first, second) =>
  String(first).trim().toLowerCase() === String(second).trim().toLowerCase()

function AdminProductVariants({ product, onRefresh }) {
  const { csrfToken } = useAdminAuth()
  const [form, setForm] = useState(emptyVariant)
  const [colorForm, setColorForm] = useState({ name: '', colorHex: '#000000' })
  const [colorDrafts, setColorDrafts] = useState({})
  const [sizeDrafts, setSizeDrafts] = useState({})
  const [stockDrafts, setStockDrafts] = useState({})
  const [newSize, setNewSize] = useState('')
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
      setColorForm({ name: '', colorHex: '#000000' })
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

  async function toggleColor(color) {
    setBusy(true)
    setMessage('')
    setError('')
    try {
      await adminApi(`/admin/products/${product.id}/colors/${color.id}`, {
        method: 'PATCH',
        csrfToken,
        body: { isActive: !color.isActive },
      })
      setMessage(color.isActive
        ? 'Color removed from this product. Existing records were retained.'
        : 'Color restored for this product.')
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

  async function addSize(event) {
    event.preventDefault()
    const size = newSize.trim()
    if (!size) return
    const activeColors = (product.colors ?? []).filter((color) => color.isActive)
    if (activeColors.length === 0) {
      setError('Add and activate a product color before adding a size.')
      return
    }
    setBusy(true)
    setMessage('')
    setError('')
    let changed = false
    try {
      const sizeIndex = [...new Set(
        (product.variants ?? []).map((variant) => variant.size.toLowerCase()),
      )].length + 1
      for (const color of activeColors) {
        const existing = (product.variants ?? []).find((variant) =>
          variant.colorId === color.id && isSameSize(variant.size, size),
        )
        if (existing) {
          if (existing.isActive) continue
          await adminApi(`/admin/products/${product.id}/variants/${existing.id}`, {
            method: 'PATCH',
            csrfToken,
            body: { isActive: true },
          })
        } else {
          await adminApi(`/admin/products/${product.id}/variants`, {
            method: 'POST',
            csrfToken,
            body: {
              sku: `RL-${product.id}-${color.id}-${sizeIndex}`,
              size,
              colorId: color.id,
              quantity: 0,
              lowStockThreshold: 5,
            },
          })
        }
        changed = true
      }
      if (!changed) {
        setError('This size already exists for every active product color.')
        return
      }
      setNewSize('')
      setMessage(`Size ${size} added for each active product color. Set each variant's stock below.`)
    } catch (requestError) {
      setError(changed
        ? `Some color-size variants were added; refresh the product and complete the remaining combinations. ${requestError.message}`
        : requestError.message)
    } finally {
      if (changed) {
        try {
          await onRefresh()
        } catch (refreshError) {
          setError((current) => `${current || 'Size changes were saved.'} Product details could not refresh. ${refreshError.message}`)
        }
      }
      setBusy(false)
    }
  }

  async function removeSize(size) {
    const matchingVariants = (product.variants ?? []).filter((variant) =>
      variant.isActive && isSameSize(variant.size, size),
    )
    setBusy(true)
    setMessage('')
    setError('')
    let changed = false
    try {
      for (const variant of matchingVariants) {
        await adminApi(`/admin/products/${product.id}/variants/${variant.id}`, {
          method: 'PATCH',
          csrfToken,
          body: { isActive: false },
        })
        changed = true
      }
      setMessage(`Size ${size} removed from active variants. Existing records were retained.`)
    } catch (requestError) {
      setError(changed
        ? `Some variants were deactivated; refresh the product and complete the size removal. ${requestError.message}`
        : requestError.message)
    } finally {
      if (changed) {
        try {
          await onRefresh()
        } catch (refreshError) {
          setError((current) => `${current || 'Size changes were saved.'} Product details could not refresh. ${refreshError.message}`)
        }
      }
      setBusy(false)
    }
  }

  async function saveVariantSize(variant) {
    const size = sizeDrafts[variant.id]?.trim()
    if (!size || isSameSize(size, variant.size)) return
    setBusy(true)
    setMessage('')
    setError('')
    try {
      await adminApi(`/admin/products/${product.id}/variants/${variant.id}`, {
        method: 'PATCH',
        csrfToken,
        body: { size },
      })
      setMessage('Variant size saved.')
      await onRefresh()
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  async function saveStock(variant) {
    const quantity = Number(stockDrafts[variant.id] ?? variant.stock)
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > 1000000) {
      setError('Stock must be a whole number between 0 and 1,000,000.')
      return
    }
    setBusy(true)
    setMessage('')
    setError('')
    try {
      await adminApi(`/admin/products/${product.id}/variants/${variant.id}/inventory`, {
        method: 'PATCH',
        csrfToken,
        body: {
          quantity,
          reason: quantity >= variant.stock ? 'restock' : 'correction',
          notes: 'Product variant stock update',
        },
      })
      setStockDrafts((current) => {
        const next = { ...current }
        delete next[variant.id]
        return next
      })
      setMessage('Variant stock saved and recorded.')
      await onRefresh()
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  const sizes = [...new Map(
    (product.variants ?? [])
      .filter((variant) => variant.isActive)
      .map((variant) => [variant.size.toLowerCase(), variant.size]),
  ).values()]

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
                    placeholder="#000000"
                    value={draft.colorHex}
                    onChange={(event) => setColorDrafts((current) => ({
                      ...current,
                      [color.id]: { ...draft, colorHex: event.target.value },
                    }))}
                  />
                </label>
                <label>
                  Choose color
                  <input
                    type="color"
                    aria-label={`Choose color for ${color.name}`}
                    value={/^#[0-9a-fA-F]{6}$/.test(draft.colorHex) ? draft.colorHex : '#000000'}
                    onChange={(event) => setColorDrafts((current) => ({
                      ...current,
                      [color.id]: { ...draft, colorHex: event.target.value },
                    }))}
                  />
                </label>
                <button className="admin-button admin-button--outline" type="submit" disabled={busy}>
                  Save colour
                </button>
                <button
                  className="admin-button admin-button--quiet"
                  type="button"
                  disabled={busy}
                  onClick={() => toggleColor(color)}
                >
                  {color.isActive ? 'Remove color' : 'Restore color'}
                </button>
                {!color.isActive && <span className="admin-status admin-status--archived">Inactive</span>}
              </form>
            )
          })}
        </div>
      ) : (
        <p className="admin-empty-copy">Add the product colours before creating size and stock variants.</p>
      )}

      <form className="admin-form admin-form--grid admin-form--separated" onSubmit={addColor}>
        <label>New color name<input required maxLength={80} value={colorForm.name} onChange={(event) => setColorForm({ ...colorForm, name: event.target.value })} /></label>
        <label>HEX color<input required type="text" pattern="#[0-9a-fA-F]{6}" maxLength={7} placeholder="#000000" value={colorForm.colorHex} onChange={(event) => setColorForm({ ...colorForm, colorHex: event.target.value })} /></label>
        <label>Choose color<input type="color" aria-label="Choose new product color" value={/^#[0-9a-fA-F]{6}$/.test(colorForm.colorHex) ? colorForm.colorHex : '#000000'} onChange={(event) => setColorForm({ ...colorForm, colorHex: event.target.value })} /></label>
        <div className="admin-form__wide">
          <button className="admin-button admin-button--outline" type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Add Color'}
          </button>
        </div>
      </form>

      <section className="admin-product-options admin-form--separated" aria-labelledby="product-sizes-heading">
        <div className="admin-panel-heading">
          <div>
            <p className="admin-eyebrow">Product-specific sizes</p>
            <h3 id="product-sizes-heading">Sizes</h3>
          </div>
        </div>
        {sizes.length > 0 ? (
          <ul className="admin-size-chips">
            {sizes.map((size) => (
              <li key={size}>
                <span>{size}</span>
                <button
                  className="admin-button admin-button--quiet"
                  type="button"
                  disabled={busy}
                  onClick={() => removeSize(size)}
                >
                  Remove size
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="admin-empty-copy">No active sizes. Enter a standard or custom size below.</p>
        )}
        <form className="admin-form admin-form--grid admin-form--separated" onSubmit={addSize}>
          <label>
            New standard or custom size
            <input
              required
              maxLength={50}
              value={newSize}
              onChange={(event) => setNewSize(event.target.value)}
              placeholder="XS, S, M, L, XL, XXL, or custom"
            />
          </label>
          <div className="admin-form__wide">
            <button
              className="admin-button admin-button--outline"
              type="submit"
              disabled={busy || !(product.colors ?? []).some((color) => color.isActive)}
            >
              {busy ? 'Saving…' : 'Add Size'}
            </button>
          </div>
        </form>
      </section>

      {product.variants.length > 0 ? (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr><th>Variant SKU</th><th>Color</th><th>Size</th><th>Stock</th><th>Status</th><th>Actions</th></tr>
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
                  <td>
                    <input
                      aria-label={`Size for ${variant.sku}`}
                      maxLength={50}
                      value={sizeDrafts[variant.id] ?? variant.size}
                      onChange={(event) => setSizeDrafts((current) => ({
                        ...current,
                        [variant.id]: event.target.value,
                      }))}
                      disabled={!variant.isActive}
                    />
                    {sizeDrafts[variant.id] && !isSameSize(sizeDrafts[variant.id], variant.size) && (
                      <button
                        className="admin-button admin-button--outline"
                        type="button"
                        disabled={busy}
                        onClick={() => saveVariantSize(variant)}
                      >
                        Save size
                      </button>
                    )}
                  </td>
                  <td>
                    <div className="admin-variant-stock-editor">
                      <input
                        aria-label={`Stock for ${variant.sku}`}
                        type="number"
                        min="0"
                        max="1000000"
                        step="1"
                        value={stockDrafts[variant.id] ?? String(variant.stock)}
                        onChange={(event) => setStockDrafts((current) => ({
                          ...current,
                          [variant.id]: event.target.value,
                        }))}
                        disabled={!variant.isActive}
                      />
                      <small>Low-stock alert at {variant.lowStockThreshold}</small>
                      {stockDrafts[variant.id] !== undefined && Number(stockDrafts[variant.id]) !== variant.stock && (
                        <button
                          className="admin-button admin-button--outline"
                          type="button"
                          disabled={busy}
                          onClick={() => saveStock(variant)}
                        >
                          Save stock
                        </button>
                      )}
                    </div>
                  </td>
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
        <label>Color
          <select required value={form.colorId} onChange={(event) => setForm({ ...form, colorId: event.target.value })}>
            <option value="">Choose colour</option>
            {(product.colors ?? []).filter((color) => color.isActive).map((color) => (
              <option value={color.id} key={color.id}>{color.name}</option>
            ))}
          </select>
        </label>
        <label>Opening stock<input type="number" min="0" max="1000000" step="1" required value={form.quantity} onChange={(event) => setForm({ ...form, quantity: event.target.value })} /></label>
        <label>Low-stock alert at<input type="number" min="0" max="1000000" step="1" required value={form.lowStockThreshold} onChange={(event) => setForm({ ...form, lowStockThreshold: event.target.value })} /></label>
        <div className="admin-form__wide">
          <button className="admin-button admin-button--outline" type="submit"           disabled={busy || !(product.colors ?? []).some((color) => color.isActive)}>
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
