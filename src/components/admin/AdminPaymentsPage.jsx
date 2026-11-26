import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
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

function AdminPaymentsPage() {
  const { csrfToken } = useAdminAuth()
  const [status, setStatus] = useState('pending')
  const [page, setPage] = useState(1)
  const [retryToken, setRetryToken] = useState(0)
  const [response, setResponse] = useState({ key: '', result: null, error: null })
  const [reasons, setReasons] = useState({})
  const [actionError, setActionError] = useState('')
  const [savingId, setSavingId] = useState('')
  const [proof, setProof] = useState(null)
  const requestKey = `${status}:${page}:${retryToken}`

  useEffect(() => {
    const controller = new AbortController()
    const query = new URLSearchParams({ status, page: String(page), limit: '20' })
    adminApi(`/admin/payments?${query}`, { signal: controller.signal })
      .then((result) => setResponse({ key: requestKey, result, error: null }))
      .catch((error) => {
        if (error?.name !== 'AbortError') setResponse({ key: requestKey, result: null, error })
      })
    return () => controller.abort()
  }, [page, requestKey, status])

  useEffect(() => () => {
    if (proof?.url) URL.revokeObjectURL(proof.url)
  }, [proof])

  const current = response.key === requestKey
  const result = current ? response.result : null
  const error = current ? response.error : null

  async function viewReceipt(payment) {
    const receipt = payment.receipt
    if (!receipt) return
    setActionError('')
    try {
      const blob = await fetchAdminReceipt(payment.id, receipt.id)
      setProof({
        url: URL.createObjectURL(blob),
        orderNumber: payment.orderNumber,
        receipt,
      })
    } catch (requestError) {
      setActionError(requestError.message)
    }
  }

  async function decide(payment, decision) {
    setSavingId(payment.id)
    setActionError('')
    try {
      if (decision === 'reject') {
        await adminApi(`/admin/payments/${payment.id}/reject`, {
          method: 'POST',
          body: { reason: reasons[payment.id] ?? '' },
          csrfToken,
        })
      } else {
        await adminApi(`/admin/payments/${payment.id}/approve`, {
          method: 'POST',
          csrfToken,
        })
      }
      setRetryToken((value) => value + 1)
    } catch (requestError) {
      setActionError(requestError.message)
    } finally {
      setSavingId('')
    }
  }

  return (
    <section className="admin-page">
      <header className="admin-page-heading">
        <div>
          <p className="admin-eyebrow">Manual transfers</p>
          <h1>Payment verification</h1>
          <p>Review private receipt uploads. Wallet payments remain pending until an administrator verifies them.</p>
        </div>
      </header>
      <section className="admin-panel">
        <div className="admin-filters">
          <label>
            Payment status
            <select value={status} onChange={(event) => {
              setStatus(event.target.value)
              setPage(1)
            }}>
              {['pending', 'verified', 'failed'].map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </label>
        </div>
        {actionError && <p className="admin-inline-error" role="alert">{actionError}</p>}
        {!current ? (
          <div className="admin-loading" role="status">Loading payment submissions…</div>
        ) : error ? (
          <AdminMessage
            title="Payment submissions could not be loaded."
            description={error.message}
            onRetry={() => setRetryToken((value) => value + 1)}
          />
        ) : result.items.length === 0 ? (
          <div className="admin-empty">
            <h2>No {status} wallet submissions.</h2>
            <p>Submitted Easypaisa and JazzCash proofs will appear here.</p>
          </div>
        ) : (
          <>
            <div className="admin-table-wrap">
              <table className="admin-table admin-table--payments">
                <thead>
                  <tr><th>Order</th><th>Customer</th><th>Method / reference</th><th>Amount</th><th>Receipt</th><th>Decision</th></tr>
                </thead>
                <tbody>
                  {result.items.map((payment) => (
                    <tr key={payment.id}>
                      <td><Link className="admin-text-link" to={`/admin/orders/${payment.orderId}`}>{payment.orderNumber}</Link></td>
                      <td><strong>{payment.customerName}</strong><small>{payment.customerPhone}</small></td>
                      <td><strong>{payment.method}</strong><small>{payment.transactionReference}</small></td>
                      <td>{formatMoney(payment.amount, payment.currency)}</td>
                      <td>
                        {payment.receipt ? (
                          <button className="admin-button admin-button--outline" type="button" onClick={() => viewReceipt(payment)}>
                            View proof
                          </button>
                        ) : 'No receipt'}
                      </td>
                      <td>
                        {status === 'pending' ? (
                          <div className="admin-payment-actions">
                            <label>
                              Rejection reason
                              <input
                                value={reasons[payment.id] ?? ''}
                                onChange={(event) => setReasons((currentReasons) => ({
                                  ...currentReasons,
                                  [payment.id]: event.target.value,
                                }))}
                                maxLength={500}
                                minLength={3}
                              />
                            </label>
                            <div className="admin-button-row">
                              <button className="admin-button admin-button--primary" type="button"
                                disabled={savingId === payment.id} onClick={() => decide(payment, 'approve')}>
                                {savingId === payment.id ? 'Saving…' : 'Approve'}
                              </button>
                              <button className="admin-button admin-button--outline" type="button"
                                disabled={savingId === payment.id || (reasons[payment.id] ?? '').trim().length < 3}
                                onClick={() => decide(payment, 'reject')}>
                                Reject
                              </button>
                            </div>
                          </div>
                        ) : (
                          <span className={`admin-status admin-status--${payment.status}`}>{payment.status}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="admin-pagination">
              <span>{result.pagination.total} submissions · Page {page} of {Math.max(result.pagination.totalPages, 1)}</span>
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
      {proof && (
        <div className="admin-proof-modal" role="dialog" aria-modal="true" aria-label="Private payment receipt">
          <div className="admin-proof-modal__card">
            <div className="admin-panel-heading">
              <div><p className="admin-eyebrow">Private receipt</p><h2>{proof.orderNumber}</h2></div>
              <button className="admin-button admin-button--outline" type="button" onClick={() => setProof(null)}>
                Close
              </button>
            </div>
            <img src={proof.url} alt={`Payment receipt for ${proof.orderNumber}`} />
          </div>
        </div>
      )}
    </section>
  )
}

export default AdminPaymentsPage
