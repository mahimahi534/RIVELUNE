import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import CatalogMessage from './CatalogMessage.jsx'
import { useShopping } from '../context/useShopping.js'
import {
  allProducts,
  formatPrice,
  getVariantAvailability,
} from '../data/demoProducts.js'
import {
  getAvailableColor,
  getColorImages,
  getColorVariants,
  getSelectedVariant,
} from '../data/productVariants.js'
import { CatalogApiError, getCatalogProduct } from '../services/catalogApi.js'
import ProductGallery from './ProductGallery.jsx'
import ProductRecommendations from './ProductRecommendations.jsx'
import RecentlyViewedShelf from './RecentlyViewedShelf.jsx'
import WishlistButton from './WishlistButton.jsx'
import { useStore } from '../context/StoreContext.jsx'

const availabilityCopy = {
  'in-stock': 'In stock · live catalogue stock',
  'low-stock': 'Low stock · live catalogue stock',
  'out-of-stock': 'Out of stock',
}

function ProductDetailPage() {
  const store = useStore()
  const { slug } = useParams()
  const [retryToken, setRetryToken] = useState(0)
  const [response, setResponse] = useState({ key: '', product: null, error: null })
  const requestKey = JSON.stringify([slug, retryToken])

  useEffect(() => {
    const controller = new AbortController()

    getCatalogProduct(slug, { signal: controller.signal })
      .then((product) => {
        setResponse({ key: requestKey, product, error: null })
      })
      .catch((requestError) => {
        if (requestError?.name === 'AbortError') return
        if (requestError instanceof CatalogApiError && requestError.status === 404) {
          const savedDemoProduct = allProducts.find((item) => item.slug === slug)
          if (savedDemoProduct) {
            setResponse({
              key: requestKey,
              product: { ...savedDemoProduct, source: 'demo' },
              error: null,
            })
            return
          }
        }
        setResponse({ key: requestKey, product: null, error: requestError })
      })

    return () => controller.abort()
  }, [requestKey, slug])

  const responseIsCurrent = response.key === requestKey
  const product = responseIsCurrent ? response.product : null
  const error = responseIsCurrent ? response.error : null
  const loading = !responseIsCurrent
  if (loading) {
    return (
      <main className="product-detail-page section-shell">
        <CatalogMessage
          eyebrow={`${store.storeName} catalogue`}
          title="Loading this piece."
          description="Product details and current variant availability are loading."
        />
      </main>
    )
  }

  if (error instanceof CatalogApiError && error.status === 404) {
    return (
      <main className="product-not-found section-shell">
        <CatalogMessage
          eyebrow="A missing piece"
          title="This product isn’t currently available."
          description="It may be unpublished or no longer part of the live catalogue."
        />
        <Link className="button button--dark" to="/shop">
          Return to shop all
        </Link>
      </main>
    )
  }

  if (error) {
    return (
      <main className="product-not-found section-shell">
        <CatalogMessage
          eyebrow="Catalogue unavailable"
          title="We couldn’t load this piece."
          description={error.message}
          role="alert"
          onRetry={() => setRetryToken((current) => current + 1)}
        />
        <Link className="text-link product-detail__back-link" to="/shop">
          Return to shop all
        </Link>
      </main>
    )
  }

  if (!product) return null
  return <ProductDetail key={product.slug} product={product} />
}

function ProductDetail({ product }) {
  const [selectedSize, setSelectedSize] = useState('')
  const [selectedColor, setSelectedColor] = useState(() => getAvailableColor(product))
  const [activeImage, setActiveImage] = useState(0)
  const [cartFeedback, setCartFeedback] = useState('')
  const { addToCart, recordRecentlyViewed } = useShopping()
  const store = useStore()

  const selectedVariant = getSelectedVariant(product, selectedColor, selectedSize)
  const colorVariants = getColorVariants(product, selectedColor)
  const colorImages = getColorImages(product, selectedColor)
  const visibleColors = product.colors.length > 0
    ? product.colors
    : [...new Map(product.variants.map((variant) => [
        variant.color,
        { name: variant.color, hex: variant.colorHex, id: variant.colorId },
      ])).values()]
  const availability = selectedVariant
    ? selectedVariant.availability ?? getVariantAvailability(selectedVariant)
    : 'choose'

  useEffect(() => {
    recordRecentlyViewed(product.id)
  }, [product.id, recordRecentlyViewed])

  function handleAddToCart() {
    const result = addToCart(product, selectedVariant)
    setCartFeedback(result.message)
  }

  const specifications = [
    ['Fabric', product.fabric],
    ['Fit', product.fit],
    ['Pattern', product.pattern],
    ['Season', product.season],
    ['Occasion', product.occasion],
    ['Care', product.care],
    ['Size guide', product.sizeGuide],
    ['Selected variant SKU', selectedVariant?.sku ?? 'Choose an available variant'],
  ].filter(([, value]) => value)

  return (
    <main className="product-detail-page">
      <div className="section-shell product-detail-shell">
        <nav className="catalogue-breadcrumbs product-detail__breadcrumbs" aria-label="Breadcrumb">
          <Link to="/">Home</Link>
          <span aria-hidden="true">/</span>
          <Link to="/shop">Shop all</Link>
          <span aria-hidden="true">/</span>
          {product.category ? (
            <>
              <span>{product.category}</span>
              <span aria-hidden="true">/</span>
            </>
          ) : null}
          <span>{product.name}</span>
        </nav>

        <div className="product-detail">
          <ProductGallery
            product={{
              ...product,
              images: colorImages,
              selectedColor: selectedColor?.name,
            }}
            activeImage={activeImage}
            onSelectImage={setActiveImage}
          />

          <section className="product-detail__information" aria-labelledby="product-name">
            <p className="eyebrow">{product.label}</p>
            <h1 id="product-name">{product.name}</h1>
            <p className="product-detail__price">
              {formatPrice(product.price, product.currency || store.currency)}
              {product.compareAtPrice !== null && product.compareAtPrice !== undefined && (
                <span className="product-detail__compare-price">
                  {formatPrice(product.compareAtPrice, product.currency || store.currency)}
                </span>
              )}
            </p>
            <p className="product-detail__description">{product.description}</p>
            <p className="product-detail__sku">
              Product SKU <span>{product.sku}</span>
            </p>

            <div className={`detail-stock detail-stock--${availability}`} aria-live="polite">
              <span className="detail-stock__dot" aria-hidden="true" />
              <span>
                {selectedVariant
                  ? product.source === 'demo'
                    ? `${availabilityCopy[availability]?.replace(' · live catalogue stock', '') ?? availability} · illustrative demo stock`
                    : availabilityCopy[availability] ?? 'Variant availability unavailable'
                  : 'Choose a colour and size to check current availability.'}
                {selectedVariant && selectedVariant.stock > 0
                  ? ` · ${selectedVariant.stock} available`
                  : ''}
              </span>
            </div>

            {visibleColors.length > 0 && (
              <fieldset className="variant-group">
                <legend>
                  Colour <span>{selectedColor?.name ?? ''}</span>
                </legend>
                <div className="variant-colors">
                  {visibleColors.map((colorValue) => {
                    const color = typeof colorValue === 'string'
                      ? { name: colorValue }
                      : colorValue
                    const colorAvailable = color.available !== false &&
                      getColorVariants(product, color).some((variant) => variant.stock > 0)
                    const isColorSelected = color.id != null
                      ? String(color.id) === String(selectedColor?.id)
                      : color.name === selectedColor?.name
                    return (
                    <button
                      className={`variant-color${isColorSelected ? ' variant-color--selected' : ''}`}
                      type="button"
                      aria-label={`Select ${color.name} colour`}
                      aria-pressed={isColorSelected}
                      disabled={!colorAvailable}
                      key={color.name}
                      onClick={() => {
                        setSelectedColor(color)
                        setSelectedSize((currentSize) =>
                          getColorVariants(product, color).some((variant) =>
                            variant.size === currentSize && variant.stock > 0,
                          )
                            ? currentSize
                            : '',
                        )
                        setActiveImage(0)
                      }}
                    >
                      <span
                        className="variant-color__swatch"
                        style={{ backgroundColor: color.hex ?? '#d8d4c9' }}
                      />
                      <span>{color.name}</span>
                    </button>
                    )
                  })}
                </div>
              </fieldset>
            )}

              {colorVariants.length > 0 && (
              <fieldset className="variant-group variant-group--size">
                <legend>Size</legend>
                <div className="variant-sizes">
                    {colorVariants.map((variant) => (
                      <button
                        className={`variant-size${variant.size === selectedSize ? ' variant-size--selected' : ''}`}
                        type="button"
                        aria-label={`${variant.size}, ${variant.stock} available in ${selectedColor?.name ?? 'selected colour'}`}
                        aria-pressed={variant.size === selectedSize}
                        disabled={variant.stock <= 0}
                        key={variant.sku}
                        onClick={() => setSelectedSize(variant.size)}
                      >
                        {variant.size}
                        <small>{variant.stock > 0 ? `${variant.stock} left` : 'Sold out'}</small>
                      </button>
                    ))}
                </div>
              </fieldset>
            )}

              {colorVariants.length === 0 && visibleColors.length === 0 && (
              <p className="product-detail__demo-note">
                No variants are currently available for this product.
              </p>
            )}

            <p className="product-detail__demo-note">
              {product.source === 'demo'
                ? 'DEMO PREVIEW · This saved example is not available in the live catalogue. Its images, price, sizes and stock are illustrative only.'
                : 'Catalogue prices and stock are current snapshots. Adding to this browser cart does not reserve inventory or create an order.'}
            </p>

            <div className="product-detail__shopping-actions">
              <button
                className="button button--dark product-detail__add"
                type="button"
                disabled={!selectedVariant || selectedVariant.stock <= 0}
                onClick={handleAddToCart}
              >
                {!selectedVariant
                  ? 'Choose size & colour'
                  : selectedVariant.stock <= 0
                    ? 'Unavailable'
                    : 'Add to bag'}
              </button>
              <WishlistButton product={product} className="product-detail__wishlist" />
            </div>
            {cartFeedback && (
              <p className="shopping-feedback" aria-live="polite">
                {cartFeedback}
              </p>
            )}

            <dl className="product-specifications">
              {specifications.map(([title, value]) => (
                <div key={title}>
                  <dt>{title}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>

            <Link className="text-link product-detail__back-link" to="/shop">
              Continue exploring <span aria-hidden="true">→</span>
            </Link>
          </section>
        </div>
      </div>
      <ProductRecommendations product={product} />
      <RecentlyViewedShelf
        excludeId={product.id}
        className="product-detail__recently-viewed"
      />
    </main>
  )
}

export default ProductDetailPage
