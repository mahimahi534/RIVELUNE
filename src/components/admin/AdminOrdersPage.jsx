import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import AdminMessage from './AdminMessage.jsx'
import { adminApi } from '../../services/adminApi.js'

function formatMoney(value, currency = 'PKR') {
  const amount = Number(value)
  return Number.isFinite(amount)
    ? new Intl.NumberFormat('en-PK', {
        style: 'currency',
        currency,
        maximumFractionDigits: 2,
      }).format(amount)
    : `${currency} —`
}

function AdminOrdersPage() {
  const [status, setStatus] = useState('')
  const [paymentStatus, setPaymentStatus] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [retryToken, setRetryToken] = useState(0)
  const [response, setResponse] = useState({ key: '', result: null, error: null })
  const requestKey = JSON.stringify({ status, paymentStatus, search, page, retryToken })

  useEffect(() => {
    const controller = new AbortController()
    const query = new URLSearchParams({ page: String(page), limit: '20' })
    if (status) query.set('status', status)
    if (paymentStatus) query.set('paymentStatus', paymentStatus)
    if (search.trim()) query.set('search', search.trim())
    adminApi(`/admin/orders?${query}`, { signal: controller.signal })
      .then((result) => setResponse({ key: requestKey, result, error: null }))
      .catch((error) => {
        if (error?.name !== 'AbortError') setResponse({ key: requestKey, result: null, error })
      })
    return () => controller.abort()
  }, [page, requestKey, paymentStatus, search, status])

  const current = response.key === requestKey
  const result = current ? response.result : null
  const error = current ? response.error : null

  return (
    <section className="admin-page">
      <header className="admin-page-heading">
        <div>
          <p className="admin-eyebrow">Customer orders</p>
          <h1>Orders</h1>
          <p>Review guest orders, delivery details, items, totals, and payment status.</p>
        </div>
      </header>
      <section className="admin-panel">
        <div className="admin-filters">
          <label>
            Search order number or phone
            <input value={search} onChange={(event) => {
              setSearch(event.target.value)
              setPage(1)
            }} maxLength={120} />
          </label>
          <label>
            Order status
            <select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value)
                setPage(1)
              }}
            >
              <option value="">All statuses</option>
              {['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'returned'].map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </label>
          <label>
            Payment status
            <select value={paymentStatus} onChange={(event) => {
              setPaymentStatus(event.target.value)
              setPage(1)
            }}>
              <option value="">All payment statuses</option>
              {['pending', 'verified', 'failed', 'refunded'].map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </label>
        </div>

        {!current ? (
          <div className="admin-loading" role="status">Loading orders…</div>
        ) : error ? (
          <AdminMessage
            title="Orders could not be loaded."
            description={error.message}
            onRetry={() => setRetryToken((value) => value + 1)}
          />
        ) : result.items.length === 0 ? (
          <div className="admin-empty">
            <h2>No orders yet.</h2>
            <p>New guest orders will appear here after checkout.</p>
          </div>
        ) : (
          <>
            <div className="admin-table-wrap">
              <table className="admin-table admin-table--orders">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Customer</th>
                    <th>Date</th>
                    <th>Items</th>
                    <th>Total</th>
                    <th>Payment</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {result.items.map((order) => (
                    <tr key={order.id}>
                      <td><Link className="admin-text-link" to={`/admin/orders/${order.id}`}>{order.orderNumber}</Link></td>
                      <td>
                        <strong>{order.customerName}</strong>
                        <small>{order.customerPhone}</small>
                      </td>
                      <td>{new Date(order.createdAt).toLocaleString()}</td>
                      <td>
                        {order.items.map((item, index) => (
                          <small key={`${item.sku}-${index}`}>{item.name} · {item.color} / {item.size} × {item.quantity}</small>
                        ))}
                      </td>
                      <td>{formatMoney(order.totals.total, order.currency)}</td>
                      <td>
                        <strong>{order.paymentMethod ?? '—'}</strong>
                        <small>{order.paymentStatus ?? '—'}</small>
                      </td>
                      <td><span className={`admin-status admin-status--${order.status}`}>{order.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="admin-pagination">
              <span>{result.pagination.total} orders · Page {page} of {Math.max(result.pagination.totalPages, 1)}</span>
              <div>
                <button className="admin-button admin-button--outline" type="button" disabled={page <= 1}
                  onClick={() => setPage((value) => value - 1)}>Previous</button>
                <button className="admin-button admin-button--outline" type="button"
                  disabled={page >= result.pagination.totalPages}
                  onClick={() => setPage((value) => value + 1)}>Next</button>
              </div>
            </div>
          </>
        )}
      </section>
    </section>
  )
}

export default AdminOrdersPage
