import { useState } from 'react'
import { formatPrice } from '../data/demoProducts.js'
import { trackGuestOrder } from '../services/checkoutApi.js'
import PaymentProofForm from './PaymentProofForm.jsx'
import { useStore } from '../context/StoreContext.jsx'

const progress = [
  { status: 'pending', label: 'Order received' },
  { status: 'confirmed', label: 'Confirmed' },
  { status: 'processing', label: 'Processing' },
  { status: 'shipped', label: 'Shipped' },
  { status: 'delivered', label: 'Delivered' },
]

function TrackOrderPage() {
  const store = useStore()
  const [orderNumber, setOrderNumber] = useState('')
  const [phone, setPhone] = useState('')
  const [order, setOrder] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setLoading(true)
    setError('')
    setOrder(null)
    try {
      setOrder(await trackGuestOrder({ orderNumber, phone }))
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setLoading(false)
    }
  }

  const currentStep = progress.findIndex((step) => step.status === order?.status)

  return (
    <main className="shopping-page tracking-page">
      <section className="section-shell shopping-page__intro">
        <p className="eyebrow">A little reassurance</p>
        <h1>Track your order<span>.</span></h1>
        <p>Enter the order number and phone number used at checkout.</p>
      </section>
      <div className="section-shell tracking-layout">
        <form className="tracking-form" onSubmit={submit}>
          <label>
            <span>Order number</span>
            <input
              value={orderNumber}
              onChange={(event) => setOrderNumber(event.target.value)}
              autoComplete="off"
              required
            />
          </label>
          <label>
            <span>Checkout phone number</span>
            <input
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              required
            />
          </label>
          {error && <p className="checkout-error" role="alert">{error}</p>}
          <button className="button button--dark" type="submit" disabled={loading}>
            {loading ? 'Checking…' : 'Find my order'}
          </button>
        </form>

        {order ? (
          <section className="tracking-result" aria-live="polite">
            <p className="eyebrow">Order {order.orderNumber}</p>
            <h2>{order.status === 'cancelled' ? 'This order was cancelled.' : 'Your order journey.'}</h2>
            {order.status === 'cancelled' || order.status === 'returned' ? (
              <p className="tracking-status-copy">Current status: {order.status}</p>
            ) : (
              <ol className="tracking-timeline">
                {progress.map((step, index) => {
                  const event = order.history.find((entry) => entry.status === step.status)
                  const reached = currentStep >= index
                  return (
                    <li className={reached ? 'is-complete' : ''} key={step.status}>
                      <span aria-hidden="true" />
                      <div>
                        <strong>{step.label}</strong>
                        {event && <time>{new Date(event.createdAt).toLocaleString()}</time>}
                      </div>
                    </li>
                  )
                })}
              </ol>
            )}
            <dl className="checkout-totals">
              <div><dt>Payment</dt><dd>
                {order.paymentMethod === 'easypaisa'
                  ? 'Easypaisa'
                  : order.paymentMethod === 'jazzcash'
                    ? 'JazzCash'
                    : 'Cash on delivery'} · {order.paymentStatus}
              </dd></div>
              <div><dt>Items</dt><dd>{order.items.reduce((sum, item) => sum + item.quantity, 0)}</dd></div>
              <div className="checkout-totals__grand"><dt>Total</dt><dd>{formatPrice(order.totals.total, order.currency)}</dd></div>
              {order.deliveryEstimate && (
                <div>
                  <dt>Estimated delivery</dt>
                  <dd>
                    {order.deliveryEstimate.minimumDays !== null &&
                    order.deliveryEstimate.maximumDays !== null
                      ? `${order.deliveryEstimate.minimumDays}–${order.deliveryEstimate.maximumDays} days`
                      : order.deliveryEstimate.minimumDays !== null
                        ? `${order.deliveryEstimate.minimumDays}+ days`
                        : `Up to ${order.deliveryEstimate.maximumDays} days`}
                  </dd>
                </div>
              )}
            </dl>
            {order.paymentRejectionReason && (
              <p className="tracking-payment-rejection" role="status">
                Payment needs attention: {order.paymentRejectionReason}
              </p>
            )}
            {order.canSubmitPaymentProof && order.paymentOption && (
              <section className="tracking-payment-proof">
                <p className="eyebrow">Transfer payment</p>
                <h3>{order.paymentStatus === 'failed' ? 'Submit corrected proof' : 'Submit your proof'}</h3>
                <div className="confirmation-payment-instructions">
                  <span>{order.paymentOption.accountName}</span>
                  <span>Account / mobile: {order.paymentOption.accountNumber}</span>
                  <span>Amount: {formatPrice(order.totals.total, order.currency)}</span>
                  {order.paymentOption.instructions && <span>{order.paymentOption.instructions}</span>}
                  <small>Never share your wallet PIN or OTP.</small>
                </div>
                <PaymentProofForm orderNumber={order.orderNumber} phone={phone} />
              </section>
            )}
            <ul className="tracking-items">
              {order.items.map((item, index) => (
                <li key={`${item.variantSku}-${index}`}>
                  <span>{item.name} · {item.color} / {item.size} × {item.quantity}</span>
                  <strong>{formatPrice(item.lineTotal, order.currency)}</strong>
                </li>
              ))}
            </ul>
            <p className="checkout-privacy">For privacy, the delivery address and contact details are not shown here.</p>
          </section>
        ) : (
          <aside className="tracking-help">
            <p className="eyebrow">Need a hand?</p>
            <p>We only show order information when both details match. If you need help, contact our team.</p>
            {store.contactEmail && <a href={`mailto:${store.contactEmail}`}>Contact {store.storeName}</a>}
          </aside>
        )}
      </div>
    </main>
  )
}

export default TrackOrderPage
