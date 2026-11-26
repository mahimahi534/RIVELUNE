import { PRODUCT_IMAGE_FALLBACK } from '../services/catalogApi.js'

function ProductGallery({ product, activeImage, onSelectImage }) {
  const hasImages = product.images.length > 0
  const images = hasImages
    ? product.images
    : [{
        src: PRODUCT_IMAGE_FALLBACK,
        alt: `No product image is available for ${product.selectedColor ?? 'this colour'}`,
      }]
  const selectedImage = images[activeImage] ?? images[0]

  return (
    <div className="product-gallery">
      {hasImages && (
        <div className="product-gallery__thumbnails" aria-label="Product image thumbnails">
          {images.map((image, index) => (
          <button
            className={`product-gallery__thumbnail${index === activeImage ? ' product-gallery__thumbnail--active' : ''}`}
            type="button"
            aria-label={`View product image ${index + 1}`}
            aria-pressed={index === activeImage}
            onClick={() => onSelectImage(index)}
            key={image.id ?? image.src}
          >
            <img
              src={image.src}
              alt=""
              loading="lazy"
              onError={(event) => {
                event.currentTarget.onerror = null
                event.currentTarget.src = PRODUCT_IMAGE_FALLBACK
              }}
            />
          </button>
          ))}
        </div>
      )}
      <figure className="product-gallery__main">
        <img
          src={selectedImage.src}
          alt={selectedImage.alt}
          fetchPriority="high"
          onError={(event) => {
            event.currentTarget.onerror = null
            event.currentTarget.src = PRODUCT_IMAGE_FALLBACK
          }}
        />
        <figcaption>
          {!hasImages
            ? `No images are available for ${product.selectedColor ?? 'this colour'} yet.`
            : product.source === 'catalog-api'
              ? 'Store product photography'
              : 'Illustrative demo photography'}
        </figcaption>
      </figure>
    </div>
  )
}

export default ProductGallery
