import { useCallback, useEffect, useState } from 'react'
import AdminMessage from './AdminMessage.jsx'
import { useAdminAuth } from '../../context/useAdminAuth.js'
import { adminApi } from '../../services/adminApi.js'

const emptyCategory = {
  name: '',
  slug: '',
  description: '',
  parentCategoryId: '',
  isActive: true,
}

function categoryFields(category) {
  return {
    name: category.name,
    slug: category.slug,
    description: category.description ?? '',
    parentCategoryId: category.parentCategoryId ?? '',
    isActive: category.isActive,
  }
}

function AdminCategoriesPage() {
  const { csrfToken } = useAdminAuth()
  const [retryToken, setRetryToken] = useState(0)
  const [response, setResponse] = useState({ key: '', categories: [], error: null })
  const [form, setForm] = useState(emptyCategory)
  const [editing, setEditing] = useState(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const requestKey = String(retryToken)

  useEffect(() => {
    const controller = new AbortController()
    adminApi('/admin/categories', { signal: controller.signal })
      .then(({ categories }) => setResponse({ key: requestKey, categories, error: null }))
      .catch((requestError) => {
        if (requestError?.name === 'AbortError') return
        setResponse({ key: requestKey, categories: [], error: requestError })
      })
    return () => controller.abort()
  }, [requestKey])

  const refresh = useCallback(async () => {
    const { categories } = await adminApi('/admin/categories')
    setResponse({ key: requestKey, categories, error: null })
  }, [requestKey])

  async function submitCreate(event) {
    event.preventDefault()
    setError('')
    setMessage('')
    setSaving(true)
    try {
      await adminApi('/admin/categories', {
        method: 'POST',
        csrfToken,
        body: {
          ...form,
          description: form.description || null,
          parentCategoryId: form.parentCategoryId || null,
        },
      })
      setForm(emptyCategory)
      setMessage('Category created.')
      await refresh()
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSaving(false)
    }
  }

  async function submitEdit(event) {
    event.preventDefault()
    setError('')
    setMessage('')
    setSaving(true)
    try {
      await adminApi(`/admin/categories/${editing.id}`, {
        method: 'PATCH',
        csrfToken,
        body: {
          ...editing.values,
          description: editing.values.description || null,
          parentCategoryId: editing.values.parentCategoryId || null,
        },
      })
      setEditing(null)
      setMessage('Category updated.')
      await refresh()
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSaving(false)
    }
  }

  const current = response.key === requestKey

  return (
    <section className="admin-page">
      <header className="admin-page-heading">
        <div>
          <p className="admin-eyebrow">Catalogue structure</p>
          <h1>Categories</h1>
          <p>Organize departments and collections using the existing category hierarchy.</p>
        </div>
      </header>

      <section className="admin-panel">
        <div className="admin-panel-heading">
          <div>
            <p className="admin-eyebrow">New collection</p>
            <h2>Create a category</h2>
          </div>
        </div>
        <p className="admin-help">
          To configure a department, create a top-level category with a matching slug such as
          men, women or unisex; nest collections beneath it.
        </p>
        <form className="admin-form admin-form--grid" onSubmit={submitCreate}>
          <label>
            Category name
            <input required maxLength={120} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          </label>
          <label>
            Slug
            <input required maxLength={150} pattern="[a-z0-9]+(?:-[a-z0-9]+)*" value={form.slug} onChange={(event) => setForm({ ...form, slug: event.target.value })} />
          </label>
          <label>
            Parent category
            <select value={form.parentCategoryId} onChange={(event) => setForm({ ...form, parentCategoryId: event.target.value })}>
              <option value="">Top-level category</option>
              {(current ? response.categories : []).map((category) => (
                <option key={category.id} value={category.id}>{category.name}</option>
              ))}
            </select>
          </label>
          <label className="admin-form__wide">
            Description
            <textarea rows={2} maxLength={5000} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
          </label>
          {error && <p className="admin-inline-error admin-form__wide" role="alert">{error}</p>}
          {message && <p className="admin-success admin-form__wide" role="status">{message}</p>}
          <div className="admin-form__wide">
            <button className="admin-button admin-button--primary" type="submit" disabled={saving}>
              {saving ? 'Saving…' : 'Create category'}
            </button>
          </div>
        </form>
      </section>

      <section className="admin-panel">
        <div className="admin-panel-heading">
          <div>
            <p className="admin-eyebrow">Existing structure</p>
            <h2>All categories</h2>
          </div>
        </div>
        {!current ? (
          <div className="admin-loading" role="status">Loading categories…</div>
        ) : response.error ? (
          <AdminMessage
            title="Categories could not be loaded."
            description={response.error.message}
            onRetry={() => setRetryToken((value) => value + 1)}
          />
        ) : response.categories.length === 0 ? (
          <p className="admin-empty-copy">No categories have been created yet.</p>
        ) : (
          <div className="admin-category-list">
            {response.categories.map((category) => (
              <article className="admin-category-row" key={category.id}>
                {editing?.id === category.id ? (
                  <form className="admin-form admin-form--grid" onSubmit={submitEdit}>
                    <label>
                      Category name
                      <input required maxLength={120} value={editing.values.name} onChange={(event) => setEditing({ ...editing, values: { ...editing.values, name: event.target.value } })} />
                    </label>
                    <label>
                      Slug
                      <input required maxLength={150} pattern="[a-z0-9]+(?:-[a-z0-9]+)*" value={editing.values.slug} onChange={(event) => setEditing({ ...editing, values: { ...editing.values, slug: event.target.value } })} />
                    </label>
                    <label>
                      Parent category
                      <select value={editing.values.parentCategoryId} onChange={(event) => setEditing({ ...editing, values: { ...editing.values, parentCategoryId: event.target.value } })}>
                        <option value="">Top-level category</option>
                        {response.categories.filter((item) => item.id !== category.id).map((item) => (
                          <option key={item.id} value={item.id}>{item.name}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Status
                      <select value={String(editing.values.isActive)} onChange={(event) => setEditing({ ...editing, values: { ...editing.values, isActive: event.target.value === 'true' } })}>
                        <option value="true">Active</option>
                        <option value="false">Inactive</option>
                      </select>
                    </label>
                    <label className="admin-form__wide">
                      Description
                      <textarea rows={2} maxLength={5000} value={editing.values.description} onChange={(event) => setEditing({ ...editing, values: { ...editing.values, description: event.target.value } })} />
                    </label>
                    <div className="admin-form__wide admin-button-row">
                      <button className="admin-button admin-button--primary" type="submit" disabled={saving}>Save category</button>
                      <button className="admin-button admin-button--outline" type="button" onClick={() => setEditing(null)}>Cancel</button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div>
                      <h3>{category.name}</h3>
                      <p>
                        /{category.slug} · {category.parentCategory?.name ?? 'Top level'} ·{' '}
                        {category.productCount} products
                      </p>
                    </div>
                    <div className="admin-category-row__actions">
                      <span className={`admin-status ${category.isActive ? 'admin-status--active' : 'admin-status--archived'}`}>
                        {category.isActive ? 'Active' : 'Inactive'}
                      </span>
                      <button className="admin-button admin-button--outline" type="button" onClick={() => { setError(''); setEditing({ id: category.id, values: categoryFields(category) }) }}>
                        Edit
                      </button>
                    </div>
                  </>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </section>
  )
}

export default AdminCategoriesPage
