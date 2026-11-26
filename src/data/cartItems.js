import { getVariantImage } from './productVariants.js'
import { PRODUCT_IMAGE_FALLBACK } from '../services/catalogApi.js'

export function makeCartItem(product, variant, quantity = 1) {
  const variantImage = getVariantImage(product, variant)
  const isCatalogProduct = product.source === 'catalog-api'
  const hasOtherColorImages = product.images?.some((image) =>
    image.colorId != null || image.colorName,
  )
  const image = variantImage?.src ?? (
    hasOtherColorImages ? PRODUCT_IMAGE_FALLBACK : product.image ?? PRODUCT_IMAGE_FALLBACK
  )
  return {
    id: `${product.id}:${variant.sku}`,
    productId: isCatalogProduct ? String(product.databaseId ?? product.id) : product.id,
    productSlug: product.slug ?? product.id,
    source: isCatalogProduct ? 'catalog-api' : 'demo',
    productName: product.name,
    productSku: product.sku,
    currency: product.currency ?? 'PKR',
    imageSrc: image,
    imageAlt: variantImage?.alt ?? (
      hasOtherColorImages
        ? `No product image is available for ${variant.color}`
        : product.imageAlt ?? `${product.name} product image`
    ),
    ...(variant.variantId || variant.id
      ? { variantId: String(variant.variantId ?? variant.id) }
      : {}),
    ...(variant.colorId == null ? {} : { colorId: String(variant.colorId) }),
    variantSku: variant.sku,
    size: variant.size,
    color: variant.color,
    quantity,
    unitPrice: product.price,
    availableStock: variant.stock,
    notes: '',
  }
}
