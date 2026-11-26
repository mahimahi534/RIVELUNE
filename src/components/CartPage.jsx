import { Link } from 'react-router-dom'
import { useShopping } from '../context/useShopping.js'
import { formatPrice } from '../data/demoProducts.js'
import { PRODUCT_IMAGE_FALLBACK } from '../services/catalogApi.js'
import RecentlyViewedShelf from './RecentlyViewedShelf.jsx'

function CartPage() {
  const { cart, itemCount, removeFromCart, updateNotes, updateQuantity } = useShopping()
  const subtotal = cart.reduce((total, item) => total + item.unitPrice * item.quantity, 0)

  return (
    <main className="shopping-page">
      <section className="section-shell shopping-page__intro">
        <p className="eyebrow">Your considered edit</p>
        <h1>Your bag<span>.</span></h1>
        <p>
          {itemCount} {itemCount === 1 ? 'piece' : 'pieces'} · Saved in this browser. Your bag is
          not an order.
        </p>
      </section>

      {cart.length > 0 ? (
        <div className="section-shell cart-layout">
          <section className="cart-items" aria-label="Items in your cart">
            {cart.map((item) => (
              <article className="cart-item" key={item.id}>
                <Link className="cart-item__image" to={`/products/${item.productSlug ?? item.productId}`}>
                  <img
                    src={item.imageSrc || PRODUCT_IMAGE_FALLBACK}
                    alt={item.imageAlt || `${item.productName} product image`}
                    onError={(event) => {
                      event.currentTarget.onerror = null
                      event.currentTarget.src = PRODUCT_IMAGE_FALLBACK
                    }}
                  />
                </Link>
                <div className="cart-item__details">
                  <div className="cart-item__heading">
                    <div>
                      <p className="eyebrow">{item.productSku}</p>
                      <h2>
                        <Link to={`/products/${item.productSlug ?? item.productId}`}>{item.productName}</Link>
                      </h2>
                    </div>
                    <button
                      className="text-button cart-item__remove"
                      type="button"
                      aria-label={`Remove ${item.productName}, ${item.color} ${item.size}, from bag`}
                      onClick={() => removeFromCart(item.id)}
                    >
                      Remove
                    </button>
                  </div>
                  <p className="cart-item__variant">
                    {item.color} · {item.size} <span>Variant {item.variantSku}</span>
                  </p>
                  <div className="cart-item__pricing">
                    <span>
                      {formatPrice(item.unitPrice, item.currency)} each
                      {item.source === 'catalog-api' ? '' : ' · demo'}
                    </span>
                    <strong>{formatPrice(item.unitPrice * item.quantity, item.currency)}</strong>
                  </div>
                  <div
                    className="quantity-control"
                    role="group"
                    aria-label={`Quantity for ${item.productName}, ${item.color} ${item.size}`}
                  >
                    <button
                      type="button"
                      aria-label={`Decrease ${item.productName} quantity`}
                      disabled={item.quantity <= 1}
                      onClick={() => updateQuantity(item.id, item.quantity - 1)}
                    >
                      −
                    </button>
                    <output aria-live="polite">{item.quantity}</output>
                    <button
                      type="button"
                      aria-label={`Increase ${item.productName} quantity`}
                      disabled={item.quantity >= item.availableStock}
                      onClick={() => updateQuantity(item.id, item.quantity + 1)}
                    >
                      +
                    </button>
                    <span>
                      {item.source === 'catalog-api' ? 'Stock snapshot' : 'Demo stock'}: {item.availableStock}
                    </span>
                  </div>
                  <label className="cart-item__note">
                    <span>Optional note for this piece</span>
                    <textarea
                      value={item.notes}
                      maxLength={500}
                      rows={2}
                      placeholder="Add an optional note for this item"
                      onChange={(event) => updateNotes(item.id, event.target.value)}
                    />
                  </label>
                </div>
              </article>
            ))}
          </section>

          <aside className="cart-summary" aria-label="Cart summary">
            <p className="eyebrow">Order summary</p>
            <div className="cart-summary__row">
              <span>Subtotal · {itemCount} {itemCount === 1 ? 'piece' : 'pieces'}</span>
              <strong>{formatPrice(subtotal, cart[0]?.currency)}</strong>
            </div>
            <p className="cart-summary__note">
              Final prices, discounts, shipping, and availability are confirmed securely at checkout.
            </p>
            <Link className="button button--dark" to="/checkout">
              Continue to checkout
            </Link>
          </aside>
        </div>
      ) : (
        <section className="section-shell cart-empty">
          <p className="eyebrow">A little room for something lovely</p>
          <h2>Your bag is taking a breather.</h2>
          <p>Add an available variant from a published product page to see it here.</p>
          <Link className="button button--dark" to="/shop">
            Explore the collection
          </Link>
        </section>
      )}

      <RecentlyViewedShelf className="shopping-page__shelf" />
    </main>
  )
}

export default CartPage
