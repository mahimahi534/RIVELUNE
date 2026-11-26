import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import AdminMessage from './AdminMessage.jsx'
import AdminProductImages from './AdminProductImages.jsx'
import AdminProductVariants from './AdminProductVariants.jsx'
import { useAdminAuth } from '../../context/useAdminAuth.js'
import { adminApi } from '../../services/adminApi.js'

const emptyForm = {
  name: '',
  slug: '',
  sku: '',
  description: '',
  categoryId: '',
  price: '',
  salePrice: '',
  status: 'draft',
  attributes: {
    fabric: '',
    fit: '',
    pattern: '',
    season: '',
    occasion: '',
    careInstructions: '',
    sizeGuide: '',
  },
}

function formFromProduct(product) {
  return {
    ...emptyForm,
    name: product.name,
    slug: product.slug,
    sku: product.sku,
    description: product.description,
    categoryId: product.category?.id ?? '',
    price: product.price,
    salePrice: product.salePrice ?? '',
    status: product.status,
    attributes: Object.fromEntries(
      Object.keys(emptyForm.attributes).map((field) => [
        field,
        product.attributes?.[field] ?? '',
      ]),
    ),
  }
}

function AdminProductEditorPage() {
  const { id } = useParams()
  return <ProductEditor key={id ?? 'new'} id={id} />
}

function ProductEditor({ id }) {
  const { csrfToken } = useAdminAuth()
  const navigate = useNavigate()
  const [form, setForm] = useState(emptyForm)
  const [categoriesState, setCategoriesState] = useState({ key: '', categories: [], error: null })
  const [productState, setProductState] = useState({ key: '', product: null, error: null })
  const [saving, setSaving] = useState(false)
  const [currency, setCurrency] = useState('PKR')
  const [statusSaving, setStatusSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const requestKey = id ?? 'new'
  const currentCategories = categoriesState.key === requestKey
  const currentProduct = !id || productState.key === requestKey
  const product = id && currentProduct ? productState.product : null
  const loadError = categoriesState.key === requestKey
    ? categoriesState.error
    : null
  const productLoadError = id && productState.key === requestKey
    ? productState.error
    : null

  useEffect(() => {
    const controller = new AbortController()
    adminApi('/admin/company', { signal: controller.signal })
      .then(({ company }) => setCurrency(company.currency))
      .catch((requestError) => {
        if (!controller.signal.aborted) setError(requestError.message)
      })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const requests = [adminApi('/admin/categories', { signal: controller.signal })]
    if (id) requests.push(adminApi(`/admin/products/${id}`, { signal: controller.signal }))
    Promise.all(requests)
      .then(([{ categories }, productResponse]) => {
        setCategoriesState({ key: requestKey, categories, error: null })
        if (id) {
          setProductState({ key: requestKey, product: productResponse.product, error: null })
          setForm(formFromProduct(productResponse.product))
        }
      })
      .catch((requestError) => {
        if (requestError?.name === 'AbortError') return
        setCategoriesState({ key: requestKey, categories: [], error: requestError })
        if (id) setProductState({ key: requestKey, product: null, error: requestError })
      })
    return () => controller.abort()
  }, [id, requestKey])

  const refreshProduct = useCallback(async () => {
    if (!id) return
    const { product: freshProduct } = await adminApi(`/admin/products/${id}`)
    setProductState({ key: requestKey, product: freshProduct, error: null })
  }, [id, requestKey])

  function setField(field, value) {
    setForm((current) => ({ ...current, [field]: value }))
  }

  function setAttribute(field, value) {
    setForm((current) => ({
      ...current,
      attributes: { ...current.attributes, [field]: value },
    }))
  }

  async function saveProduct(event) {
    event.preventDefault()
    setError('')
    setMessage('')
    setSaving(true)
    const body = {
      name: form.name,
      slug: form.slug,
      sku: form.sku,
      description: form.description,
      categoryId: form.categoryId || null,
      price: form.price,
      salePrice: form.salePrice || null,
      attributes: Object.fromEntries(
        Object.entries(form.attributes).map(([field, value]) => [field, value || null]),
      ),
    }

    try {
      const response = id
        ? await adminApi(`/admin/products/${id}`, { method: 'PATCH', csrfToken, body })
        : await adminApi('/admin/products', {
            method: 'POST',
            csrfToken,
            body: { ...body, status: form.status },
          })
      setProductState({ key: requestKey, product: response.product, error: null })
      setForm(formFromProduct(response.product))
      setMessage('Product details saved.')
      if (!id) navigate(`/admin/products/${response.product.id}/edit`, { replace: true })
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSaving(false)
    }
  }

  async function updateStatus(status) {
    if (!product) return
    setError('')
    setMessage('')
    setStatusSaving(true)
    try {
      const { product: updated } = await adminApi(`/admin/products/${id}/status`, {
        method: 'PATCH',
        csrfToken,
        body: { status },
      })
      setProductState((current) => ({
        ...current,
        product: { ...current.product, status: updated.status },
      }))
      setMessage(`Product status changed to ${updated.status}.`)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setStatusSaving(false)
    }
  }

  if (!currentCategories || (id && !currentProduct)) {
    return <div className="admin-loading" role="status">Loading product details…</div>
  }
  if (loadError || productLoadError) {
    return (
      <AdminMessage
        title="The product editor could not be loaded."
        description={(loadError ?? productLoadError).message}
      />
    )
  }
  if (id && productState.key === requestKey && !product) {
    return <AdminMessage title="Product not found." description="This product may have been removed." />
  }

  return (
    <section className="admin-page">
      <header className="admin-page-heading">
        <div>
          <p className="admin-eyebrow">{id ? 'Edit catalogue entry' : 'New catalogue entry'}</p>
          <h1>{id ? product?.name ?? 'Edit product' : 'Create a product'}</h1>
          <p>Product changes are saved to the RIVELUNE database.</p>
        </div>
        <Link className="admin-button admin-button--outline" to="/admin/products">Back to products</Link>
      </header>

      <section className="admin-panel">
        {id && product && (
          <div className="admin-status-editor">
            <div>
              <span className="admin-eyebrow">Publication status</span>
              <span className={`admin-status admin-status--${product.status}`}>{product.status}</span>
            </div>
            <label>
              Change status
              <select value={product.status} disabled={statusSaving} onChange={(event) => updateStatus(event.target.value)}>
                <option value="draft">Draft · not public</option>
                <option value="active">Published · public</option>
                <option value="archived">Archived · not public</option>
              </select>
            </label>
          </div>
        )}

        <form className="admin-form admin-form--grid" onSubmit={saveProduct}>
          <label>
            Product name
            <input required maxLength={180} value={form.name} onChange={(event) => setField('name', event.target.value)} />
          </label>
          <label>
            Slug
            <input required maxLength={200} pattern="[a-z0-9]+(?:-[a-z0-9]+)*" value={form.slug} onChange={(event) => setField('slug', event.target.value)} />
          </label>
          <label>
            Product SKU
            <input required maxLength={80} value={form.sku} onChange={(event) => setField('sku', event.target.value)} />
          </label>
          <label>
            Category
            <select value={form.categoryId} onChange={(event) => setField('categoryId', event.target.value)}>
              <option value="">Uncategorised</option>
              {categoriesState.categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.parentCategory ? `${category.parentCategory.name} / ` : ''}{category.name}
                  {!category.isActive ? ' · inactive' : ''}
                </option>
              ))}
            </select>
          </label>
          <label>
            Regular price · {currency}
            <input required type="text" inputMode="decimal" pattern="\d{1,10}(?:\.\d{1,2})?" placeholder="12900.00" value={form.price} onChange={(event) => setField('price', event.target.value)} />
          </label>
          <label>
            Sale price · optional
            <input type="text" inputMode="decimal" pattern="\d{1,10}(?:\.\d{1,2})?" placeholder="Leave blank for no sale" value={form.salePrice} onChange={(event) => setField('salePrice', event.target.value)} />
          </label>
          {!id && (
            <label>
              Initial status
              <select value={form.status} onChange={(event) => setField('status', event.target.value)}>
                <option value="draft">Save as draft</option>
                <option value="active">Publish now</option>
              </select>
            </label>
          )}
          <label className="admin-form__wide">
            Description
            <textarea required rows={5} maxLength={20000} value={form.description} onChange={(event) => setField('description', event.target.value)} />
          </label>
          <label>Fabric<input maxLength={160} value={form.attributes.fabric} onChange={(event) => setAttribute('fabric', event.target.value)} /></label>
          <label>Fit<input maxLength={160} value={form.attributes.fit} onChange={(event) => setAttribute('fit', event.target.value)} /></label>
          <label>Pattern<input maxLength={120} value={form.attributes.pattern} onChange={(event) => setAttribute('pattern', event.target.value)} /></label>
          <label>Season<input maxLength={120} value={form.attributes.season} onChange={(event) => setAttribute('season', event.target.value)} /></label>
          <label>Occasion<input maxLength={160} value={form.attributes.occasion} onChange={(event) => setAttribute('occasion', event.target.value)} /></label>
          <label className="admin-form__wide">Care instructions<textarea rows={2} maxLength={5000} value={form.attributes.careInstructions} onChange={(event) => setAttribute('careInstructions', event.target.value)} /></label>
          <label className="admin-form__wide">Size guide<textarea rows={2} maxLength={5000} value={form.attributes.sizeGuide} onChange={(event) => setAttribute('sizeGuide', event.target.value)} /></label>
          {error && <p className="admin-inline-error admin-form__wide" role="alert">{error}</p>}
          {message && <p className="admin-success admin-form__wide" role="status">{message}</p>}
          <div className="admin-form__wide">
            <button className="admin-button admin-button--primary" type="submit" disabled={saving}>
              {saving ? 'Saving…' : id ? 'Save product changes' : 'Create product'}
            </button>
          </div>
        </form>
      </section>

      {product && (
        <>
          <AdminProductImages product={product} onRefresh={refreshProduct} />
          <AdminProductVariants product={product} onRefresh={refreshProduct} />
        </>
      )}
    </section>
  )
}

export default AdminProductEditorPage
