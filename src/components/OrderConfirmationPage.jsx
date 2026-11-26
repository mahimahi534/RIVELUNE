import { Link, useLocation } from 'react-router-dom'
import { formatPrice } from '../data/demoProducts.js'
import { PRODUCT_IMAGE_FALLBACK } from '../services/catalogApi.js'
import PaymentProofForm from './PaymentProofForm.jsx'
import { useStore } from '../context/StoreContext.jsx'

function OrderConfirmationPage() {
  const store = useStore()
  const { state } = useLocation()
  const order = state?.order
  const paymentOption = state?.paymentOption

  if (!order) {
    return (
      <main className="shopping-page">
        <section className="section-shell cart-empty">
          <p className="eyebrow">Order confirmation</p>
          <h1>We can’t show this receipt in this tab.</h1>
          <p>Use your order number and checkout phone number to securely track an order.</p>
          <Link className="button button--dark" to="/track-order">Track an order</Link>
        </section>
      </main>
    )
  }

  return (
    <main className="shopping-page confirmation-page">
      <section className="section-shell confirmation-receipt">
        <div className="confirmation-heading">
          <p className="eyebrow">Thank you · {store.storeName}</p>
          <h1>Your order is received<span>.</span></h1>
          <p>We’ll prepare your selection and contact you if we need anything.</p>
        </div>
        <div className="confirmation-number">
          <span>Order number</span>
          <strong>{order.orderNumber}</strong>
          <span>Keep this number to track your order.</span>
        </div>
        <div className="confirmation-grid">
          <section>
            <p className="eyebrow">Items</p>
            {order.items.map((item) => (
              <article className="checkout-summary-item" key={`${item.variantSku}-${item.quantity}`}>
                <img
                  src={item.image || PRODUCT_IMAGE_FALLBACK}
                  alt={`${item.name} product image`}
                  onError={(event) => {
                    event.currentTarget.onerror = null
                    event.currentTarget.src = PRODUCT_IMAGE_FALLBACK
                  }}
                />
                <div>
                  <strong>{item.name}</strong>
                  <span>{item.color} · {item.size} · Qty {item.quantity}</span>
                  <b>{formatPrice(item.lineTotal, order.currency)}</b>
                </div>
              </article>
            ))}
          </section>
          <section className="confirmation-details">
            <p className="eyebrow">Delivery</p>
            <strong>{order.customer.name}</strong>
            <span>{order.customer.phone}</span>
            <span>{order.customer.email}</span>
            <span>{order.delivery.address}</span>
            <span>{order.delivery.city}, {order.delivery.region}, Pakistan</span>
            <p className="eyebrow">Payment</p>
            <strong>
              {order.paymentMethod === 'cod'
                ? 'Cash on delivery'
                : order.paymentMethod === 'easypaisa'
                  ? 'Easypaisa transfer'
                  : 'JazzCash transfer'} · {order.paymentStatus}
            </strong>
            {order.paymentMethod !== 'cod' && paymentOption && (
              <div className="confirmation-payment-instructions">
                <span>Amount to transfer: {formatPrice(order.totals.total, order.currency)}</span>
                <span>{paymentOption.label} · {paymentOption.accountName}</span>
                <span>Account / mobile: {paymentOption.accountNumber}</span>
                {paymentOption.instructions && <span>{paymentOption.instructions}</span>}
                <small>Never share your wallet PIN or OTP. Payment is not confirmed until verified.</small>
              </div>
            )}
            <dl className="checkout-totals">
              <div><dt>Subtotal</dt><dd>{formatPrice(order.totals.subtotal, order.currency)}</dd></div>
              <div><dt>Discount</dt><dd>−{formatPrice(order.totals.discount, order.currency)}</dd></div>
              <div><dt>Shipping</dt><dd>{formatPrice(order.totals.shipping, order.currency)}</dd></div>
              <div className="checkout-totals__grand"><dt>Total</dt><dd>{formatPrice(order.totals.total, order.currency)}</dd></div>
            </dl>
          </section>
        </div>
        {order.paymentMethod !== 'cod' && order.paymentStatus === 'pending' && (
          <section className="confirmation-payment-proof">
            <p className="eyebrow">Manual transfer verification</p>
            <h2>Submit your payment proof</h2>
            {paymentOption ? (
              <PaymentProofForm
                orderNumber={order.orderNumber}
                phone={order.customer.phone}
              />
            ) : (
              <p>Track this order with your order number and checkout phone to submit proof.</p>
            )}
          </section>
        )}
        <div className="confirmation-actions">
          <button className="button button--dark" type="button" onClick={() => window.print()}>
            Print confirmation
          </button>
          <Link className="text-link" to="/track-order">Track this order</Link>
        </div>
        <p className="confirmation-footnote">
          This confirmation is available in this browser tab. Save or print it for your records.
        </p>
      </section>
    </main>
  )
}

export default OrderConfirmationPage
