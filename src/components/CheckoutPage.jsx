import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useShopping } from '../context/useShopping.js'
import { formatPrice } from '../data/demoProducts.js'
import { useStore } from '../context/StoreContext.jsx'
import {
  CheckoutApiError,
  getCheckoutQuote,
  placeGuestOrder,
} from '../services/checkoutApi.js'
import { PRODUCT_IMAGE_FALLBACK } from '../services/catalogApi.js'
import { canSubmitCheckout, getCheckoutQuoteView } from '../data/checkoutQuoteState.js'

const KEY_STORAGE = 'rivelune-checkout-idempotency-v1'

function createRequestKey() {
  const saved = window.sessionStorage.getItem(KEY_STORAGE)
  if (saved) return saved
  const key = window.crypto.randomUUID()
  window.sessionStorage.setItem(KEY_STORAGE, key)
  return key
}

function CheckoutPage() {
  const { cart, clearCart } = useShopping()
  const store = useStore()
  const navigate = useNavigate()
  const [form, setForm] = useState({
    name: '',
    phone: '',
    email: '',
    city: '',
    region: '',
    address: '',
    instructions: '',
    couponCode: '',
  })
  const [paymentMethod, setPaymentMethod] = useState('cod')
  const [quoteState, setQuoteState] = useState({ key: '', status: 'idle', value: null, error: '' })
  const [quoteRetry, setQuoteRetry] = useState(0)
  const [submitError, setSubmitError] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [idempotencyKey, setIdempotencyKey] = useState(createRequestKey)

  const previewItems = useMemo(
    () => cart.filter((item) => item.source !== 'catalog-api'),
    [cart],
  )
  const catalogItems = useMemo(
    () => cart.filter((item) => item.source === 'catalog-api'),
    [cart],
  )
  const requestItems = useMemo(() => catalogItems.map((item) => ({
    productId: item.productId,
    ...(item.variantId ? { variantId: item.variantId } : {}),
    ...(item.colorId ? { colorId: item.colorId } : {}),
    variantSku: item.variantSku,
    quantity: item.quantity,
    notes: item.notes,
  })), [catalogItems])
  const quoteBody = useMemo(() => ({
    items: requestItems,
    city: form.city.trim(),
    region: form.region.trim(),
    ...(form.couponCode.trim() ? { couponCode: form.couponCode.trim() } : {}),
  }), [requestItems, form.city, form.region, form.couponCode])
  const quoteKey = JSON.stringify(quoteBody)
  const quoteRequestKey = `${quoteKey}:${quoteRetry}`
  const quoteNeeded = requestItems.length > 0 &&
    previewItems.length === 0 &&
    Boolean(quoteBody.city) &&
    Boolean(quoteBody.region)

  useEffect(() => {
    if (!quoteNeeded) return undefined

    let active = true
    const timer = window.setTimeout(() => {
      setQuoteState({ key: quoteRequestKey, status: 'loading', value: null, error: '' })
      getCheckoutQuote(quoteBody)
        .then((result) => {
          if (active) setQuoteState({ key: quoteRequestKey, status: 'success', value: result, error: '' })
        })
        .catch((error) => {
          if (active) setQuoteState({ key: quoteRequestKey, status: 'error', value: null, error: error.message })
        })
    }, 250)

    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [quoteBody, quoteNeeded, quoteRequestKey])

  function updateField(event) {
    const { name, value } = event.target
    setForm((current) => ({ ...current, [name]: value }))
  }

  async function submitOrder(event) {
    event.preventDefault()
    if (!canSubmit) {
      setSubmitError(new CheckoutApiError(
        'Wait for a valid server-generated price and delivery quote before placing your order.',
        { code: 'CHECKOUT_QUOTE_REQUIRED' },
      ))
      return
    }
    setSubmitting(true)
    setSubmitError(null)
    try {
      const body = {
        items: requestItems,
        customer: {
          name: form.name,
          phone: form.phone,
          email: form.email,
        },
        delivery: {
          country: 'PK',
          city: form.city,
          region: form.region,
          address: form.address,
          instructions: form.instructions,
        },
        ...(form.couponCode.trim() ? { couponCode: form.couponCode.trim() } : {}),
        paymentMethod: selectedOption?.method ?? paymentMethod,
      }
      const order = await placeGuestOrder(body, idempotencyKey)
      clearCart()
      window.sessionStorage.removeItem(KEY_STORAGE)
      setIdempotencyKey(window.crypto.randomUUID())
      navigate('/order-confirmation', {
        replace: true,
        state: { order, paymentOption: selectedOption },
      })
    } catch (error) {
      setSubmitError(error)
    } finally {
      setSubmitting(false)
    }
  }

  const { currentQuote, quoteError, quoteLoading } = getCheckoutQuoteView(
    quoteState,
    quoteRequestKey,
    quoteNeeded,
  )
  const paymentOptions = currentQuote?.paymentOptions ?? []
  const selectedOption = paymentOptions.find((option) => option.method === paymentMethod) ??
    paymentOptions[0] ?? null
  const canSubmit = canSubmitCheckout({
    currentQuote,
    quoteLoading,
    quoteError,
    previewItems,
    requestItems,
    selectedOption,
  })
  const deliveryEstimate = currentQuote?.deliveryEstimate

  return (
    <main className="shopping-page checkout-page">
      <section className="section-shell shopping-page__intro">
        <p className="eyebrow">A thoughtful final step</p>
        <h1>Checkout<span>.</span></h1>
        <p>Place your order as a guest. No account is needed.</p>
      </section>

      {cart.length === 0 ? (
        <section className="section-shell cart-empty">
          <p className="eyebrow">Your bag is empty</p>
          <h2>There is nothing to check out just yet.</h2>
          <Link className="button button--dark" to="/shop">Explore the collection</Link>
        </section>
      ) : (
        <div className="section-shell checkout-layout">
          <form className="checkout-form" onSubmit={submitOrder}>
            {previewItems.length > 0 && (
              <section className="checkout-notice" role="alert">
                <h2>Preview items are not purchasable</h2>
                <p>
                  Remove illustrative demo items from your bag before placing an order.
                  They are not products in the live catalogue.
                </p>
                <Link to="/cart">Review your bag</Link>
              </section>
            )}

            <section className="checkout-section">
              <p className="eyebrow">01 · Your details</p>
              <h2>Who should we contact?</h2>
              <div className="checkout-fields">
                <label>
                  <span>Full name</span>
                  <input
                    autoComplete="name"
                    name="name"
                    value={form.name}
                    onChange={updateField}
                    maxLength={160}
                    required
                  />
                </label>
                <label>
                  <span>Mobile number</span>
                  <input
                    autoComplete="tel"
                    name="phone"
                    type="tel"
                    inputMode="tel"
                    placeholder="03XX XXXXXXX"
                    value={form.phone}
                    onChange={updateField}
                    maxLength={32}
                    required
                  />
                </label>
                <label className="checkout-fields__full">
                  <span>Email address <small>Optional</small></span>
                  <input
                    autoComplete="email"
                    name="email"
                    type="email"
                    value={form.email}
                    onChange={updateField}
                    maxLength={254}
                  />
                </label>
              </div>
            </section>

            <section className="checkout-section">
              <p className="eyebrow">02 · Delivery</p>
              <h2>Where should it go?</h2>
              <div className="checkout-fields">
                <label>
                  <span>Country</span>
                  <select value="PK" disabled aria-label="Country">
                    <option value="PK">Pakistan</option>
                  </select>
                </label>
                <label>
                  <span>City</span>
                  <input
                    autoComplete="address-level2"
                    name="city"
                    value={form.city}
                    onChange={updateField}
                    maxLength={120}
                    required
                  />
                </label>
                <label className="checkout-fields__full">
                  <span>Region or state</span>
                  <input
                    autoComplete="address-level1"
                    name="region"
                    value={form.region}
                    onChange={updateField}
                    maxLength={160}
                    required
                  />
                </label>
                <label className="checkout-fields__full">
                  <span>Complete delivery address</span>
                  <textarea
                    autoComplete="street-address"
                    name="address"
                    rows={3}
                    value={form.address}
                    onChange={updateField}
                    maxLength={2000}
                    required
                  />
                </label>
                <label className="checkout-fields__full">
                  <span>Delivery instructions <small>Optional</small></span>
                  <textarea
                    name="instructions"
                    rows={2}
                    value={form.instructions}
                    onChange={updateField}
                    maxLength={2000}
                  />
                </label>
              </div>
            </section>

            <section className="checkout-section">
              <p className="eyebrow">03 · Payment</p>
              <h2>Choose how to pay.</h2>
              {paymentOptions.length === 0 ? (
                <p className="checkout-quote-state">
                  {currentQuote
                    ? 'No payment methods are currently available. Please contact the store.'
                    : 'Available payment methods will appear with your delivery quote.'}
                </p>
              ) : (
                <div className="checkout-payment-options">
                  {paymentOptions.map((option) => (
                    <label className="checkout-payment" key={option.method}>
                      <input
                        type="radio"
                        name="paymentMethod"
                        value={option.method}
                        checked={selectedOption?.method === option.method}
                        onChange={() => setPaymentMethod(option.method)}
                      />
                      <span>
                        <strong>{option.label}</strong>
                        <small>
                          {option.method === 'cod'
                            ? 'Payment is due when your order arrives.'
                            : 'Manual transfer. Your payment remains pending until verified.'}
                        </small>
                      </span>
                    </label>
                  ))}
                </div>
              )}
              {currentQuote && selectedOption && selectedOption.method !== 'cod' && (
                <div className="checkout-payment-instructions">
                  <strong>Transfer after placing your order</strong>
                  <span>{selectedOption.label} · {selectedOption.accountName}</span>
                  <span>Account / mobile: {selectedOption.accountNumber}</span>
                  {selectedOption.instructions && <p>{selectedOption.instructions}</p>}
                  <small>
                    The amount due is {formatPrice(currentQuote.totals.total, currentQuote.currency || store.currency)}. Never share your wallet PIN or OTP.
                    You can enter the transaction reference and upload proof on the confirmation page.
                  </small>
                </div>
              )}
            </section>

            {submitError && (
              <section className="checkout-error" role="alert">
                <strong>{submitError.message}</strong>
                {submitError.details?.length > 0 && (
                  <ul>
                    {submitError.details.map((detail, index) => (
                      <li key={`${detail.field}-${index}`}>
                        {detail.field ? `${detail.field}: ` : ''}{detail.message}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            <button className="button button--dark checkout-submit" type="submit"
              disabled={!canSubmit || submitting || cart.length === 0}>
              {submitting ? 'Placing your order…' : 'Place order'}
            </button>
            <p className="checkout-privacy">
              Your details are used only to fulfil and support this order. We do not create a customer account.
            </p>
          </form>

          <aside className="checkout-summary" aria-label="Order summary">
            <p className="eyebrow">Your selection</p>
            <h2>Order summary</h2>
            <div className="checkout-summary__items">
              {cart.map((item) => {
                const quoted = currentQuote?.items.find(
                  (entry) => entry.productId === item.productId && entry.variantSku === item.variantSku,
                )
                return (
                  <article className="checkout-summary-item" key={item.id}>
                    <img
                      src={quoted?.image || item.imageSrc || PRODUCT_IMAGE_FALLBACK}
                      alt={item.imageAlt || `${item.productName} product image`}
                      onError={(event) => {
                        event.currentTarget.onerror = null
                        event.currentTarget.src = PRODUCT_IMAGE_FALLBACK
                      }}
                    />
                    <div>
                      <strong>{quoted?.name || item.productName}</strong>
                      <span>{item.color} · {item.size} · Qty {item.quantity}</span>
                      <b>
                        {formatPrice(
                          quoted?.lineTotal ?? item.unitPrice * item.quantity,
                          currentQuote?.currency || quoted?.currency || item.currency || store.currency,
                        )}
                      </b>
                    </div>
                  </article>
                )
              })}
            </div>
            <label className="checkout-coupon">
              <span>Coupon code <small>Optional</small></span>
              <input
                autoComplete="off"
                name="couponCode"
                value={form.couponCode}
                onChange={updateField}
                maxLength={60}
              />
            </label>
            {quoteLoading && (
              <p className="checkout-quote-state" role="status" aria-live="polite">
                Confirming current prices, availability, delivery charges, and payment methods…
              </p>
            )}
            {quoteError && (
              <div className="checkout-error checkout-error--compact" role="alert">
                <span>{quoteError}</span>
                <button type="button" onClick={() => setQuoteRetry((value) => value + 1)}>
                  Retry quote
                </button>
              </div>
            )}
            {currentQuote && (
              <dl className="checkout-totals">
                <div><dt>Subtotal</dt><dd>{formatPrice(currentQuote.totals.subtotal, currentQuote.currency || store.currency)}</dd></div>
                <div><dt>Discount</dt><dd>−{formatPrice(currentQuote.totals.discount, currentQuote.currency || store.currency)}</dd></div>
                {currentQuote.coupon && <div className="checkout-coupon-applied"><dt>Applied</dt><dd>{currentQuote.coupon.code}</dd></div>}
                <div><dt>Shipping</dt><dd>{formatPrice(currentQuote.totals.shipping, currentQuote.currency || store.currency)}</dd></div>
                {deliveryEstimate && (
                  <div>
                    <dt>Estimated delivery</dt>
                    <dd>
                      {deliveryEstimate.minimumDays !== null && deliveryEstimate.maximumDays !== null
                        ? `${deliveryEstimate.minimumDays}–${deliveryEstimate.maximumDays} days`
                        : deliveryEstimate.minimumDays !== null
                          ? `${deliveryEstimate.minimumDays}+ days`
                          : `Up to ${deliveryEstimate.maximumDays} days`}
                    </dd>
                  </div>
                )}
                <div className="checkout-totals__grand"><dt>Total · {currentQuote.currency || store.currency}</dt><dd>{formatPrice(currentQuote.totals.total, currentQuote.currency || store.currency)}</dd></div>
              </dl>
            )}
            {!form.city.trim() || !form.region.trim() ? (
              <p className="checkout-quote-state">Enter your city and region to see delivery charges.</p>
            ) : null}
          </aside>
        </div>
      )}
    </main>
  )
}

export default CheckoutPage
