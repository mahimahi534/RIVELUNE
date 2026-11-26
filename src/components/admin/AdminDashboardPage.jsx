import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import AdminMessage from './AdminMessage.jsx'
import { adminApi } from '../../services/adminApi.js'

function AdminDashboardPage() {
  const [retryToken, setRetryToken] = useState(0)
  const [response, setResponse] = useState({ key: '', dashboard: null, error: null })
  const [recentOrders, setRecentOrders] = useState({ key: '', items: [], error: null })
  const requestKey = String(retryToken)

  useEffect(() => {
    const controller = new AbortController()
    adminApi('/admin/dashboard', { signal: controller.signal })
      .then(({ dashboard }) => setResponse({ key: requestKey, dashboard, error: null }))
      .catch((error) => {
        if (error?.name === 'AbortError') return
        setResponse({ key: requestKey, dashboard: null, error })
      })
    return () => controller.abort()
  }, [requestKey])

  useEffect(() => {
    const controller = new AbortController()
    adminApi('/admin/orders?page=1&limit=5', { signal: controller.signal })
      .then(({ items }) => setRecentOrders({ key: requestKey, items, error: null }))
      .catch((error) => {
        if (error?.name !== 'AbortError') {
          setRecentOrders({ key: requestKey, items: [], error })
        }
      })
    return () => controller.abort()
  }, [requestKey])

  const retry = useCallback(() => setRetryToken((value) => value + 1), [])
  const current = response.key === requestKey
  const orders = recentOrders.key === requestKey ? recentOrders : null

  return (
    <section className="admin-page">
      <header className="admin-page-heading">
        <div>
          <p className="admin-eyebrow">Store overview</p>
          <h1>Good to see you.</h1>
          <p>A clear view of your product catalogue and stock health.</p>
        </div>
        <Link className="admin-button admin-button--primary" to="/admin/products/new">
          Add a product
        </Link>
      </header>

      {!current ? (
        <div className="admin-loading" role="status">Loading your store overview…</div>
      ) : response.error ? (
        <AdminMessage
          title="The overview could not be loaded."
          description={response.error.message}
          onRetry={retry}
        />
      ) : response.dashboard ? (
        <>
          <div className="admin-stat-grid">
            <article className="admin-stat-card">
              <span>Published products</span>
              <strong>{response.dashboard.products.active ?? 0}</strong>
              <small>{response.dashboard.products.draft ?? 0} drafts</small>
            </article>
            <article className="admin-stat-card">
              <span>Active categories</span>
              <strong>{response.dashboard.activeCategories}</strong>
              <small>Available to the storefront</small>
            </article>
            <article className="admin-stat-card">
              <span>Orders to review</span>
              <strong>{response.dashboard.orders.pending ?? 0}</strong>
              <small>Orders in progress: {response.dashboard.orders.processing ?? 0}</small>
            </article>
            <article className="admin-stat-card admin-stat-card--attention">
              <span>Low-stock variants</span>
              <strong>{response.dashboard.lowStockVariants}</strong>
              <Link to="/admin/inventory">Review inventory</Link>
            </article>
          </div>
          <section className="admin-panel">
            <div className="admin-panel-heading">
              <div>
                <p className="admin-eyebrow">Customer activity</p>
                <h2>Recent orders</h2>
              </div>
              <Link to="/admin/orders">View all orders</Link>
            </div>
            {!orders ? (
              <div className="admin-loading" role="status">Loading recent orders…</div>
            ) : orders.error ? (
              <AdminMessage
                title="Recent orders could not be loaded."
                description={orders.error.message}
                onRetry={retry}
              />
            ) : orders.items.length > 0 ? (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead><tr><th>Order</th><th>Customer</th><th>Items</th><th>Total</th><th>Payment</th><th>Status</th></tr></thead>
                  <tbody>
                    {orders.items.map((order) => (
                      <tr key={order.id}>
                        <td><Link className="admin-text-link" to={`/admin/orders/${order.id}`}>{order.orderNumber}</Link></td>
                        <td><strong>{order.customerName}</strong><small>{order.customerPhone}</small></td>
                        <td>{order.itemCount}</td>
                        <td>{order.currency} {Number(order.totals.total).toLocaleString()}</td>
                        <td><strong>{order.paymentMethod ?? '—'}</strong><small>{order.paymentStatus ?? '—'}</small></td>
                        <td><span className={`admin-status admin-status--${order.status}`}>{order.status}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="admin-empty-copy">New customer orders will appear here.</p>
            )}
          </section>
          <section className="admin-panel">
            <div className="admin-panel-heading">
              <div>
                <p className="admin-eyebrow">Recent changes</p>
                <h2>Activity</h2>
              </div>
              <Link to="/admin/products">Manage products</Link>
            </div>
            {response.dashboard.recentActivity.length > 0 ? (
              <ul className="admin-activity-list">
                {response.dashboard.recentActivity.map((item) => (
                  <li key={item.id}>
                    <span>{item.action.replaceAll('.', ' ')}</span>
                    <small>{item.entityType}{item.entityId ? ` · ${item.entityId}` : ''}</small>
                    <time>{new Date(item.createdAt).toLocaleString()}</time>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="admin-empty-copy">Administrative changes will appear here.</p>
            )}
          </section>
        </>
      ) : null}
    </section>
  )
}

export default AdminDashboardPage
