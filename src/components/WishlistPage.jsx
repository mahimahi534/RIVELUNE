import { useState } from 'react'
import { Link } from 'react-router-dom'
import CatalogMessage from './CatalogMessage.jsx'
import { useShopping } from '../context/useShopping.js'
import { useCatalogProductsBySlugs } from '../hooks/useCatalogProductsBySlugs.js'
import {
  allProducts,
  formatPrice,
} from '../data/demoProducts.js'
import { getAvailableColor, getColorVariants } from '../data/productVariants.js'
import { PRODUCT_IMAGE_FALLBACK } from '../services/catalogApi.js'
import RecentlyViewedShelf from './RecentlyViewedShelf.jsx'

function WishlistItem({ product }) {
  const { moveWishlistToCart, removeFromWishlist } = useShopping()
  const [selectedSize, setSelectedSize] = useState('')
  const [selectedColor, setSelectedColor] = useState(() => getAvailableColor(product))
  const [message, setMessage] = useState('')
  const variant = product.variants.find(
    (item) => item.size === selectedSize && item.color === selectedColor,
  )
  const colorVariants = getColorVariants(product, selectedColor)
  const canMoveToCart = Boolean(variant && variant.stock > 0)

  function handleMoveToCart() {
    const result = moveWishlistToCart(product, variant)
    setMessage(result.message)
  }

  return (
    <article className="wishlist-item">
      <Link className="wishlist-item__image" to={`/products/${product.slug}`}>
        <img
          src={product.image}
          alt={product.imageAlt}
          onError={(event) => {
            event.currentTarget.onerror = null
            event.currentTarget.src = PRODUCT_IMAGE_FALLBACK
          }}
        />
      </Link>
      <div className="wishlist-item__details">
        <div className="wishlist-item__heading">
          <div>
            <p className="eyebrow">{product.sku}</p>
            <h2>
              <Link to={`/products/${product.slug}`}>{product.name}</Link>
            </h2>
            <p>
              {formatPrice(product.price, product.currency)}
              {product.source === 'catalog-api' ? ' · current catalogue price' : ' · demo price'}
            </p>
          </div>
          <button
            className="text-button"
            type="button"
            aria-label={`Remove ${product.name} from wishlist`}
            onClick={() => removeFromWishlist(product.id)}
          >
            Remove
          </button>
        </div>
        {product.colors.length > 0 && product.sizes.length > 0 ? (
          <>
            <div className="wishlist-item__selectors">
              <label>
                Colour
                <select
                  value={selectedColor}
                  onChange={(event) => {
                    setSelectedColor(event.target.value)
                    setSelectedSize('')
                  }}
                >
                  <option value="">Choose colour</option>
                  {product.colors.map((color) => (
                    <option value={color.name} key={color.name}>
                      {color.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Size
                <select
                  value={selectedSize}
                  onChange={(event) => setSelectedSize(event.target.value)}
                >
                  <option value="">Choose size</option>
                  {colorVariants.filter((item) => item.stock > 0).map((item) => (
                    <option value={item.size} key={item.sku}>
                      {item.size} · {item.stock} available
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="wishlist-item__availability" aria-live="polite">
              {variant
                ? variant.stock > 0
                  ? product.source === 'catalog-api'
                    ? `${variant.stock} available in the live catalogue.`
                    : `${variant.stock} available in illustrative demo stock.`
                  : product.source === 'catalog-api'
                    ? 'This variant is currently out of stock.'
                    : 'This illustrative demo variant is out of stock.'
                : 'Choose a colour and size to check variant availability.'}
            </p>
            <button
              className="button button--dark wishlist-item__move"
              type="button"
              disabled={!canMoveToCart}
              onClick={handleMoveToCart}
            >
              Move to bag
            </button>
          </>
        ) : (
          <p className="wishlist-item__availability">
            No available variants are currently listed for this product.
          </p>
        )}
        {message && (
          <p className="shopping-feedback" aria-live="polite">
            {message}
          </p>
        )}
      </div>
    </article>
  )
}

function UnavailableWishlistItem({ slug, onRemove }) {
  return (
    <article className="wishlist-unavailable">
      <p className="eyebrow">Saved product</p>
      <p>This product is no longer published or available in the live catalogue.</p>
      <button className="text-button" type="button" onClick={() => onRemove(slug)}>
        Remove from wishlist
      </button>
    </article>
  )
}

function WishlistPage() {
  const { wishlist, removeFromWishlist } = useShopping()
  const {
    products,
    unavailableSlugs,
    loading,
    error,
    retry,
  } = useCatalogProductsBySlugs(wishlist)
  const productsBySlug = new Map(
    products.map((product) => [product.slug, product]),
  )
  const demoProducts = unavailableSlugs.flatMap((slug) => {
    const savedDemo = allProducts.find((product) => product.slug === slug)
    if (!savedDemo) return []
    const product = { ...savedDemo, source: 'demo' }
    productsBySlug.set(slug, product)
    return [product]
  })
  const visibleProducts = wishlist.flatMap((slug) => {
    const product = productsBySlug.get(slug)
    return product ? [product] : []
  })
  const unavailableProductSlugs = unavailableSlugs.filter(
    (slug) => !demoProducts.some((product) => product.slug === slug),
  )

  return (
    <main className="shopping-page">
      <section className="section-shell shopping-page__intro">
        <p className="eyebrow">Saved for another day</p>
        <h1>Your wishlist<span>.</span></h1>
        <p>Saved pieces stay in this browser; product details refresh from the live catalogue.</p>
      </section>

      {error ? (
        <section className="section-shell">
          <CatalogMessage
            eyebrow="Wishlist unavailable"
            title="We couldn’t refresh your saved pieces."
            description={error.message}
            role="alert"
            onRetry={retry}
          />
        </section>
      ) : loading ? (
        <section className="section-shell">
          <CatalogMessage
            eyebrow="Saved for another day"
            title="Refreshing your wishlist."
            description="Checking current catalogue details and availability."
          />
        </section>
      ) : visibleProducts.length > 0 || unavailableProductSlugs.length > 0 ? (
        <section className="section-shell wishlist-items" aria-label="Saved products">
          {visibleProducts.map((product) => (
            <WishlistItem key={product.id} product={product} />
          ))}
          {unavailableProductSlugs.map((slug) => (
            <UnavailableWishlistItem
              key={slug}
              slug={slug}
              onRemove={removeFromWishlist}
            />
          ))}
        </section>
      ) : (
        <section className="section-shell cart-empty">
          <p className="eyebrow">Keep the pieces you love close</p>
          <h2>Your wishlist is ready when you are.</h2>
          <p>Use the heart on a live product card or product page to save a piece here.</p>
          <Link className="button button--dark" to="/shop">
            Explore the collection
          </Link>
        </section>
      )}

      <RecentlyViewedShelf className="shopping-page__shelf" />
    </main>
  )
}

export default WishlistPage
