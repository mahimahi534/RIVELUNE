import { getStoreRequestHeaders } from './storeContext.js'

const DEFAULT_API_BASE_URL = '/api'
const configuredApiBaseUrl = import.meta.env?.VITE_API_BASE_URL

export const CATALOG_API_BASE_URL = (
  typeof configuredApiBaseUrl === 'string' && configuredApiBaseUrl.trim()
    ? configuredApiBaseUrl.trim()
    : DEFAULT_API_BASE_URL
).replace(/\/+$/, '')

export const PRODUCT_IMAGE_FALLBACK =
  'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 600 760%22%3E%3Crect width=%22600%22 height=%22760%22 fill=%22%23eeece5%22/%3E%3Cpath d=%22M220 310h160l35 250H185z%22 fill=%22%23d8d4c9%22/%3E%3Cpath d=%22M245 310c0-45 20-75 55-75s55 30 55 75%22 fill=%22none%22 stroke=%22%23b9b3a5%22 stroke-width=%2212%22/%3E%3Ctext x=%22300%22 y=%22630%22 text-anchor=%22middle%22 fill=%22%236b6b61%22 font-family=%22serif%22 font-size=%2224%22%3ERIVELUNE%3C/text%3E%3C/svg%3E'

export class CatalogApiError extends Error {
  constructor(message, { status, code, cause } = {}) {
    super(message, { cause })
    this.name = 'CatalogApiError'
    this.status = status
    this.code = code
  }
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function toPrice(value, field) {
  const price = Number(value)
  if (!Number.isFinite(price) || price < 0) {
    throw new CatalogApiError(`Catalogue response contains an invalid ${field}.`)
  }
  return price
}

function normalizeImages(product) {
  const images = Array.isArray(product.images)
    ? product.images
        .filter((image) => isRecord(image) && typeof image.url === 'string' && image.url)
        .map((image) => ({
          src: image.url,
          alt: typeof image.altText === 'string' && image.altText
            ? image.altText
            : `${product.name} product image`,
          ...(image.colorId == null ? {} : { colorId: String(image.colorId) }),
          ...(typeof image.colorName === 'string' ? { colorName: image.colorName } : {}),
          ...(image.colorSortOrder === undefined
            ? {}
            : { colorSortOrder: Number(image.colorSortOrder) }),
          ...(image.isColorPrimary === undefined
            ? {}
            : { isColorPrimary: Boolean(image.isColorPrimary) }),
          ...(image.sortOrder === undefined ? {} : { sortOrder: Number(image.sortOrder) }),
          ...(image.isPrimary === undefined ? {} : { isPrimary: Boolean(image.isPrimary) }),
        }))
    : []

  if (images.length > 0) return images
  if (typeof product.image === 'string' && product.image) {
    return [{ src: product.image, alt: `${product.name} product image` }]
  }
  return [{ src: PRODUCT_IMAGE_FALLBACK, alt: `${product.name} product image` }]
}

export function normalizeCatalogProduct(product) {
  if (
    !isRecord(product) ||
    typeof product.slug !== 'string' ||
    typeof product.name !== 'string' ||
    typeof product.sku !== 'string'
  ) {
    throw new CatalogApiError('Catalogue service returned an invalid product.')
  }

  const price = toPrice(product.price, 'product price')
  const images = normalizeImages(product)
  const category = isRecord(product.category) ? product.category : null
  const variants = Array.isArray(product.variants)
    ? product.variants.map((variant) => {
        if (
          !isRecord(variant) ||
          typeof variant.sku !== 'string' ||
          typeof variant.size !== 'string' ||
          typeof variant.color !== 'string'
        ) {
          throw new CatalogApiError('Catalogue service returned an invalid product variant.')
        }
        const stock = Number(variant.stock)
        if (!Number.isInteger(stock) || stock < 0) {
          throw new CatalogApiError('Catalogue service returned an invalid stock quantity.')
        }
        return {
          ...variant,
          id: String(variant.id ?? variant.sku),
          variantId: String(variant.variantId ?? variant.id ?? variant.sku),
          colorId: variant.colorId == null ? null : String(variant.colorId),
          stock,
          size: variant.size,
          color: variant.color,
          available: stock > 0,
        }
      })
    : []
  const totalStock = Number.isFinite(Number(product.stock))
    ? Number(product.stock)
    : variants.reduce((total, variant) => total + variant.stock, 0)
  const availability = ['in-stock', 'low-stock', 'out-of-stock'].includes(product.availability)
    ? product.availability
    : totalStock === 0
      ? 'out-of-stock'
      : totalStock <= 6
        ? 'low-stock'
        : 'in-stock'

  const attributes = isRecord(product.attributes) ? product.attributes : {}
  const colors = Array.isArray(product.colors)
    ? product.colors
        .filter((color) => isRecord(color) && typeof color.name === 'string')
        .map((color) => ({
          ...(color.id === undefined ? {} : { id: String(color.id) }),
          name: color.name,
          hex: typeof color.hex === 'string' ? color.hex : null,
          ...(color.available === undefined
            ? {}
            : { available: Boolean(color.available) }),
          ...(color.stock === undefined ? {} : { stock: Number(color.stock) }),
        }))
    : []
  const sizes = Array.isArray(product.sizes)
    ? product.sizes.filter((size) => typeof size === 'string')
    : []

  return {
    id: product.slug,
    databaseId: product.id === undefined ? null : String(product.id),
    slug: product.slug,
    source: 'catalog-api',
    name: product.name,
    sku: product.sku,
    description: typeof product.description === 'string' ? product.description : '',
    category: category?.name ?? null,
    categorySlug: category?.slug ?? null,
    label: category?.name ? category.name.toUpperCase() : 'RIVELUNE COLLECTION',
    tag: '',
    price,
    regularPrice: product.regularPrice == null
      ? null
      : toPrice(product.regularPrice, 'regular price'),
    salePrice: product.salePrice == null ? null : toPrice(product.salePrice, 'sale price'),
    compareAtPrice: product.compareAtPrice == null
      ? null
      : toPrice(product.compareAtPrice, 'comparison price'),
    currency: typeof product.currency === 'string' ? product.currency : 'PKR',
    stock: totalStock,
    availability,
    image: images[0].src,
    imageAlt: images[0].alt,
    images,
    sizes,
    colors,
    variants,
    fabric: typeof attributes.fabric === 'string' ? attributes.fabric : '',
    fit: typeof attributes.fit === 'string' ? attributes.fit : '',
    pattern: typeof attributes.pattern === 'string' ? attributes.pattern : '',
    season: typeof attributes.season === 'string' ? attributes.season : '',
    occasion: typeof attributes.occasion === 'string' ? attributes.occasion : '',
    care: typeof attributes.careInstructions === 'string'
      ? attributes.careInstructions
      : '',
    sizeGuide: typeof attributes.sizeGuide === 'string' ? attributes.sizeGuide : '',
    createdAt: product.createdAt ?? '',
  }
}

async function requestJson(path, { query, signal, fetchImpl = fetch } = {}) {
  const searchParams = new URLSearchParams()
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== '') {
      searchParams.set(key, String(value))
    }
  }
  const search = searchParams.toString()
  const url = `${CATALOG_API_BASE_URL}${path}${search ? `?${search}` : ''}`
  let response

  try {
    response = await fetchImpl(url, {
      headers: { Accept: 'application/json', ...getStoreRequestHeaders() },
      credentials: 'include',
      signal,
    })
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    throw new CatalogApiError(
      'The product catalogue could not be reached. Check your connection and try again.',
      { code: 'NETWORK_ERROR', cause: error },
    )
  }

  let payload
  try {
    payload = await response.json()
  } catch (error) {
    throw new CatalogApiError('The product catalogue returned an invalid response.', {
      status: response.status,
      code: 'INVALID_RESPONSE',
      cause: error,
    })
  }

  if (!isRecord(payload)) {
    throw new CatalogApiError('The product catalogue returned an invalid response.', {
      status: response.status,
      code: 'INVALID_RESPONSE',
    })
  }

  if (!response.ok) {
    const message = isRecord(payload.error) && typeof payload.error.message === 'string'
      ? payload.error.message
      : 'The product catalogue request could not be completed.'
    const code = isRecord(payload.error) && typeof payload.error.code === 'string'
      ? payload.error.code
      : 'API_ERROR'
    throw new CatalogApiError(message, { status: response.status, code })
  }

  return payload
}

export async function getCatalogCategories(options = {}) {
  const payload = await requestJson('/categories', options)
  if (!Array.isArray(payload.categories)) {
    throw new CatalogApiError('The product catalogue returned invalid categories.', {
      code: 'INVALID_RESPONSE',
    })
  }
  return payload.categories.map((category) => {
    if (
      !isRecord(category) ||
      typeof category.name !== 'string' ||
      typeof category.slug !== 'string'
    ) {
      throw new CatalogApiError('The product catalogue returned an invalid category.', {
        code: 'INVALID_RESPONSE',
      })
    }
    return {
      id: String(category.id ?? category.slug),
      name: category.name,
      slug: category.slug,
      description: typeof category.description === 'string' ? category.description : '',
      productCount: Number(category.productCount) || 0,
    }
  })
}

export async function getCatalogProducts(query = {}, options = {}) {
  const payload = await requestJson('/products', { ...options, query })
  const pagination = payload.pagination
  if (
    !Array.isArray(payload.items) ||
    !isRecord(pagination) ||
    !Number.isInteger(Number(pagination.page)) ||
    !Number.isInteger(Number(pagination.limit)) ||
    !Number.isInteger(Number(pagination.total)) ||
    !Number.isInteger(Number(pagination.totalPages))
  ) {
    throw new CatalogApiError('The product catalogue returned an invalid listing.', {
      code: 'INVALID_RESPONSE',
    })
  }
  return {
    items: payload.items.map(normalizeCatalogProduct),
    pagination: {
      page: Number(pagination.page),
      limit: Number(pagination.limit),
      total: Number(pagination.total),
      totalPages: Number(pagination.totalPages),
    },
  }
}

export async function getCatalogProduct(slug, options = {}) {
  const payload = await requestJson(`/products/${encodeURIComponent(slug)}`, options)
  if (!isRecord(payload.product)) {
    throw new CatalogApiError('The product catalogue returned an invalid product.', {
      code: 'INVALID_RESPONSE',
    })
  }
  return normalizeCatalogProduct(payload.product)
}

