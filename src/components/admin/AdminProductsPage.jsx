import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import AdminMessage from './AdminMessage.jsx'
import { adminApi } from '../../services/adminApi.js'

function AdminProductsPage() {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [retryToken, setRetryToken] = useState(0)
  const [response, setResponse] = useState({ key: '', result: null, error: null })
  const request = { search: search.trim(), status, page, limit: 20 }
  const requestKey = JSON.stringify({ ...request, retryToken })

  useEffect(() => {
    const controller = new AbortController()
    const query = new URLSearchParams()
    const request = JSON.parse(requestKey)
    for (const [key, value] of Object.entries(request)) {
      if (key === 'retryToken') continue
      if (value !== '' && value !== undefined) query.set(key, String(value))
    }
    adminApi(`/admin/products?${query}`, { signal: controller.signal })
      .then((result) => setResponse({ key: requestKey, result, error: null }))
      .catch((error) => {
        if (error?.name === 'AbortError') return
        setResponse({ key: requestKey, result: null, error })
      })
    return () => controller.abort()
  }, [requestKey])

  const current = response.key === requestKey
  const result = current ? response.result : null
  const error = current ? response.error : null

  return (
    <section className="admin-page">
      <header className="admin-page-heading">
        <div>
          <p className="admin-eyebrow">Catalogue</p>
          <h1>Products</h1>
          <p>Manage product details, publication status, images, variants and stock.</p>
        </div>
        <Link className="admin-button admin-button--primary" to="/admin/products/new">
          Create product
        </Link>
      </header>

      <section className="admin-panel">
        <div className="admin-filters">
          <label>
            Search products
            <input
              type="search"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value)
                setPage(1)
              }}
              placeholder="Name or SKU"
            />
          </label>
          <label>
            Status
            <select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value)
                setPage(1)
              }}
            >
              <option value="">All statuses</option>
              <option value="active">Published</option>
              <option value="draft">Draft</option>
              <option value="archived">Archived</option>
            </select>
          </label>
        </div>

        {!current ? (
          <div className="admin-loading" role="status">Loading products…</div>
        ) : error ? (
          <AdminMessage
            title="Products could not be loaded."
            description={error.message}
            onRetry={() => setRetryToken((value) => value + 1)}
          />
        ) : result.items.length === 0 ? (
          <div className="admin-empty">
            <h2>No products match these filters.</h2>
            <p>Create a product draft to start building the catalogue.</p>
            <Link className="admin-button admin-button--outline" to="/admin/products/new">
              Create a product
            </Link>
          </div>
        ) : (
          <>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Category</th>
                    <th>Price</th>
                    <th>Stock</th>
                    <th>Status</th>
                    <th><span className="admin-sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {result.items.map((product) => (
                    <tr key={product.id}>
                      <td>
                        <strong>{product.name}</strong>
                        <small>{product.sku} · /{product.slug}</small>
                      </td>
                      <td>{product.category?.name ?? 'Uncategorised'}</td>
                      <td>{product.currency || 'PKR'} {Number(product.salePrice ?? product.price).toLocaleString()}</td>
                      <td>{product.stock}</td>
                      <td>
                        <span className={`admin-status admin-status--${product.status}`}>
                          {product.status}
                        </span>
                      </td>
                      <td>
                        <Link className="admin-text-link" to={`/admin/products/${product.id}/edit`}>
                          Edit
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="admin-pagination">
              <span>
                {result.pagination.total} products · Page {result.pagination.page} of{' '}
                {Math.max(result.pagination.totalPages, 1)}
              </span>
              <div>
                <button
                  className="admin-button admin-button--outline"
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((value) => value - 1)}
                >
                  Previous
                </button>
                <button
                  className="admin-button admin-button--outline"
                  type="button"
                  disabled={page >= result.pagination.totalPages}
                  onClick={() => setPage((value) => value + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </section>
  )
}

export default AdminProductsPage
