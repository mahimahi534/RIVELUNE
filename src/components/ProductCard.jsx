import { Link } from 'react-router-dom'
import {
  formatPrice,
  getProductAvailability,
} from '../data/demoProducts.js'
import { PRODUCT_IMAGE_FALLBACK } from '../services/catalogApi.js'
import WishlistButton from './WishlistButton.jsx'

const availabilityLabels = {
  'in-stock': 'In stock',
  'low-stock': 'Low stock',
  'out-of-stock': 'Out of stock',
}

function ProductCard({ product }) {
  const availability = product.source === 'catalog-api'
    ? product.availability
    : getProductAvailability(product)
  const availabilityLabel = product.source === 'catalog-api'
    ? availabilityLabels[availability]
    : `${availabilityLabels[availability]} · demo`

  return (
    <article className="product-card">
      <Link
        className="product-card__link"
        to={`/products/${product.slug}`}
        aria-label={`${product.name}, ${formatPrice(product.price, product.currency)}. View details.`}
      >
        <div className="product-card__image-wrap">
          <img
            src={product.image}
            alt={product.imageAlt}
            className="product-card__image"
            loading="lazy"
            decoding="async"
            onError={(event) => {
              event.currentTarget.onerror = null
              event.currentTarget.src = PRODUCT_IMAGE_FALLBACK
            }}
          />
          {product.tag && <span className="product-card__tag">{product.tag}</span>}
          <span className={`stock-badge stock-badge--${availability}`}>
            {availabilityLabel}
          </span>
        </div>
        <div className="product-card__details">
          <p className="product-card__category">{product.label}</p>
          <div className="product-card__name-row">
            <h3>{product.name}</h3>
            <span className="product-card__price">{formatPrice(product.price, product.currency)}</span>
          </div>
        </div>
      </Link>
      <WishlistButton product={product} className="product-card__wishlist" />
    </article>
  )
}

export default ProductCard
