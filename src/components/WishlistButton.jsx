import { useShopping } from '../context/useShopping.js'

function WishlistButton({ product, className = '' }) {
  const { wishlist, addToWishlist, removeFromWishlist } = useShopping()
  const isSaved = wishlist.includes(product.id)

  return (
    <button
      className={`wishlist-toggle ${className}`.trim()}
      type="button"
      aria-label={`${isSaved ? 'Remove' : 'Add'} ${product.name} ${isSaved ? 'from' : 'to'} wishlist`}
      aria-pressed={isSaved}
      onClick={() =>
        isSaved ? removeFromWishlist(product.id) : addToWishlist(product)
      }
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M20.8 4.7a5.5 5.5 0 0 0-7.8 0L12 5.8l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.4 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z" />
      </svg>
    </button>
  )
}

export default WishlistButton
