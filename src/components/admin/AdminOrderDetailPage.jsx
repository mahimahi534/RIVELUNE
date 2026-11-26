import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import AdminMessage from './AdminMessage.jsx'
import { useAdminAuth } from '../../context/useAdminAuth.js'
import { adminApi, fetchAdminReceipt } from '../../services/adminApi.js'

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

const transitions = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['processing', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered', 'returned'],
  delivered: ['returned'],
  cancelled: [],
  returned: [],
}

function AdminOrderDetailPage() {
  const { id } = useParams()
  const { csrfToken } = useAdminAuth()
  const [retryToken, setRetryToken] = useState(0)
  const [response, setResponse] = useState({ key: '', order: null, error: null })
  const [selectedStatus, setSelectedStatus] = useState('')
  const [statusNote, setStatusNote] = useState('')
  const [internalNote, setInternalNote] = useState('')
  const [actionError, setActionError] = useState('')
  const [success, setSuccess] = useState('')
  const [saving, setSaving] = useState(false)
  const [proof, setProof] = useState(null)
  const requestKey = `${id}:${retryToken}`

  useEffect(() => {
    const controller = new AbortController()
    adminApi(`/admin/orders/${id}`, { signal: controller.signal })
      .then(({ order }) => setResponse({ key: requestKey, order, error: null }))
      .catch((error) => {
        if (error?.name !== 'AbortError') setResponse({ key: requestKey, order: null, error })
      })
    return () => controller.abort()
  }, [id, requestKey])

  useEffect(() => () => {
    if (proof?.url) URL.revokeObjectURL(proof.url)
  }, [proof])

  const current = response.key === requestKey
  const order = current ? response.order : null
  const canFulfillOrder = order &&
    (order.paymentMethod === 'cod' || order.paymentStatus === 'verified')
  const nextStatuses = order
    ? (transitions[order.status] ?? []).filter((status) =>
        !['processing', 'shipped', 'delivered'].includes(status) || canFulfillOrder,
      )
    : []

  async function saveStatus(event) {
    event.preventDefault()
    if (!selectedStatus) return
    setSaving(true)
    setActionError('')
    setSuccess('')
    try {
      await adminApi(`/admin/orders/${id}/status`, {
        method: 'PATCH',
        body: { status: selectedStatus, note: statusNote },
        csrfToken,
      })
      setSuccess('Order status updated.')
      setStatusNote('')
      setSelectedStatus('')
      setRetryToken((value) => value + 1)
    } catch (requestError) {
      setActionError(requestError.message)
    } finally {
      setSaving(false)
    }
  }

  async function saveNote(event) {
    event.preventDefault()
    setSaving(true)
    setActionError('')
    setSuccess('')
    try {
      await adminApi(`/admin/orders/${id}/notes`, {
        method: 'POST',
        body: { note: internalNote },
        csrfToken,
      })
      setInternalNote('')
      setSuccess('Internal note added.')
      setRetryToken((value) => value + 1)
    } catch (requestError) {
      setActionError(requestError.message)
    } finally {
      setSaving(false)
    }
  }

  async function markCodCollected(paymentId) {
    setSaving(true)
    setActionError('')
    setSuccess('')
    try {
      await adminApi(`/admin/payments/${paymentId}/approve`, {
        method: 'POST',
        csrfToken,
      })
      setSuccess('Cash collection recorded.')
      setRetryToken((value) => value + 1)
    } catch (requestError) {
      setActionError(requestError.message)
    } finally {
      setSaving(false)
    }
  }

  async function viewReceipt(payment, receipt) {
    setActionError('')
    try {
      const blob = await fetchAdminReceipt(payment.id, receipt.id)
      setProof({ url: URL.createObjectURL(blob), receipt })
    } catch (requestError) {
      setActionError(requestError.message)
    }
  }

  if (!current) return <div className="admin-loading" role="status">Loading order…</div>
  if (response.error) {
    return (
      <section className="admin-page">
        <AdminMessage
          title="Order details could not be loaded."
          description={response.error.message}
          onRetry={() => setRetryToken((value) => value + 1)}
        />
      </section>
    )
  }
  if (!order) return <div className="admin-loading" role="status">Loading order…</div>

  return (
    <section className="admin-page">
      <header className="admin-page-heading">
        <div>
          <p className="admin-eyebrow"><Link to="/admin/orders">Orders</Link> · {order.orderNumber}</p>
          <h1>Order details</h1>
          <p>Placed {new Date(order.createdAt).toLocaleString()}</p>
        </div>
        <div className="admin-button-row">
          <button className="admin-button admin-button--outline" type="button" onClick={() => window.print()}>
            Print order
          </button>
          <span className={`admin-status admin-status--${order.status}`}>{order.status}</span>
        </div>
      </header>
      {(actionError || success) && (
        <p className={actionError ? 'admin-inline-error' : 'admin-success-message'}
          role={actionError ? 'alert' : 'status'}>
          {actionError || success}
        </p>
      )}
      <div className="admin-order-detail-grid">
        <div className="admin-order-main">
          <section className="admin-panel">
            <div className="admin-panel-heading">
              <div><p className="admin-eyebrow">Purchased</p><h2>{order.items.length} line items</h2></div>
            </div>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead><tr><th>Product</th><th>Variant</th><th>Qty</th><th>Unit price</th><th>Line total</th></tr></thead>
                <tbody>
                  {order.items.map((item, index) => (
                    <tr key={`${item.sku}-${index}`}>
                      <td><strong>{item.name}</strong><small>{item.sku}</small></td>
                      <td>{item.color} · {item.size}<small>{item.variantSku}</small></td>
                      <td>{item.quantity}</td>
                      <td>{formatMoney(item.unitPrice, order.currency)}</td>
                      <td>{formatMoney(item.lineTotal, order.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <dl className="admin-order-totals">
              <div><dt>Subtotal</dt><dd>{formatMoney(order.totals.subtotal, order.currency)}</dd></div>
              <div><dt>Discount</dt><dd>−{formatMoney(order.totals.discount, order.currency)}</dd></div>
              <div><dt>Shipping</dt><dd>{formatMoney(order.totals.shipping, order.currency)}</dd></div>
              <div><dt>Total</dt><dd>{formatMoney(order.totals.total, order.currency)}</dd></div>
            </dl>
          </section>

          <section className="admin-panel">
            <p className="admin-eyebrow">Order workflow</p>
            <h2>Update status</h2>
            {nextStatuses.length > 0 ? (
              <form className="admin-form admin-form--grid" onSubmit={saveStatus}>
                <label>
                  New status
                  <select value={selectedStatus} onChange={(event) => setSelectedStatus(event.target.value)} required>
                    <option value="">Choose next status</option>
                    {nextStatuses.map((status) => <option value={status} key={status}>{status}</option>)}
                  </select>
                </label>
                <label>
                  Status note (optional)
                  <input value={statusNote} onChange={(event) => setStatusNote(event.target.value)} maxLength={500} />
                </label>
                <button className="admin-button admin-button--primary admin-form__wide" type="submit"
                  disabled={saving || !selectedStatus}>Save status</button>
              </form>
            ) : <p className="admin-empty-copy">This order has no further status transitions.</p>}
          </section>

          <section className="admin-panel">
            <p className="admin-eyebrow">Internal only</p>
            <h2>Order notes</h2>
            <form className="admin-form" onSubmit={saveNote}>
              <label>
                Add an internal note
                <textarea value={internalNote} onChange={(event) => setInternalNote(event.target.value)}
                  rows={3} maxLength={2000} required />
              </label>
              <button className="admin-button admin-button--outline" type="submit"
                disabled={saving || !internalNote.trim()}>Add note</button>
            </form>
            <ol className="admin-order-history admin-internal-notes">
              {order.internalNotes.map((entry, index) => (
                <li key={`${entry.createdAt}-${index}`}>
                  <strong>{entry.author ?? 'Administrator'}</strong>
                  <time>{new Date(entry.createdAt).toLocaleString()}</time>
                  <p>{entry.note}</p>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="admin-order-aside">
          <section className="admin-panel">
            <p className="admin-eyebrow">Customer</p>
            <h2>{order.customerName}</h2>
            <p>{order.customerPhone}</p>
            {order.customerEmail && <p>{order.customerEmail}</p>}
          </section>
          <section className="admin-panel">
            <p className="admin-eyebrow">Delivery</p>
            <p>{order.address}</p>
            <p>{order.city}, {order.region}, {order.country}</p>
            {order.instructions && <p><strong>Instructions:</strong> {order.instructions}</p>}
            {order.notes && <p><strong>Customer item notes:</strong><br />{order.notes}</p>}
            {order.deliveryEstimate && <p><strong>Estimated delivery:</strong> {order.deliveryEstimate.minimumDays ?? '—'}–{order.deliveryEstimate.maximumDays ?? '—'} days</p>}
          </section>
          <section className="admin-panel">
            <p className="admin-eyebrow">Payment history</p>
            {order.payments.map((payment) => (
              <article className="admin-payment-history" key={payment.id}>
                <p><strong>{payment.method}</strong> · {payment.status}</p>
                <p>{formatMoney(payment.amount, order.currency)}</p>
                {payment.transactionReference && <p>Reference: {payment.transactionReference}</p>}
                {payment.verifiedBy && <small>{payment.status === 'verified' ? 'Verified' : 'Reviewed'} by {payment.verifiedBy} · {payment.verifiedAt ? new Date(payment.verifiedAt).toLocaleString() : ''}</small>}
                {payment.method === 'cod' && payment.status === 'pending' && (
                  <button className="admin-button admin-button--outline" type="button" disabled={saving}
                    onClick={() => markCodCollected(payment.id)}>Mark COD collected</button>
                )}
                {payment.receipts.map((receipt) => (
                  <button className="admin-button admin-button--outline" type="button" key={receipt.id}
                    onClick={() => viewReceipt(payment, receipt)}>View private receipt</button>
                ))}
                <ol className="admin-order-history">
                  {payment.history.map((entry, index) => (
                    <li key={`${entry.createdAt}-${index}`}>
                      <strong>{entry.status}</strong>
                      <time>{new Date(entry.createdAt).toLocaleString()}</time>
                      {entry.transactionReference && <small>Ref: {entry.transactionReference}</small>}
                      {entry.note && <small>{entry.note}</small>}
                      {entry.changedBy && <small>By {entry.changedBy}</small>}
                    </li>
                  ))}
                </ol>
              </article>
            ))}
            {order.payments.some((payment) => payment.status === 'pending' && payment.method !== 'cod') && (
              <Link className="admin-text-link" to="/admin/payments">Review wallet submission</Link>
            )}
          </section>
          <section className="admin-panel">
            <p className="admin-eyebrow">Status history</p>
            <ol className="admin-order-history">
              {order.history.map((entry, index) => (
                <li key={`${entry.status}-${index}`}>
                  <strong>{entry.status}</strong>
                  <time>{new Date(entry.createdAt).toLocaleString()}</time>
                  {entry.note && <small>{entry.note}</small>}
                  {entry.changedBy && <small>By {entry.changedBy}</small>}
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
      {proof && (
        <div className="admin-proof-modal" role="dialog" aria-modal="true" aria-label="Private payment receipt">
          <div className="admin-proof-modal__card">
            <div className="admin-panel-heading">
              <div><p className="admin-eyebrow">Private receipt</p><h2>{proof.receipt.contentType}</h2></div>
              <button className="admin-button admin-button--outline" type="button" onClick={() => setProof(null)}>Close</button>
            </div>
            <img src={proof.url} alt="Private customer payment receipt" />
          </div>
        </div>
      )}
    </section>
  )
}

export default AdminOrderDetailPage
