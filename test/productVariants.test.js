import assert from 'node:assert/strict'
import test from 'node:test'
import { makeCartItem } from '../src/data/cartItems.js'
import {
  getAvailableColor,
  getColorImages,
  getColorVariants,
  getSelectedVariant,
} from '../src/data/productVariants.js'

const product = {
  id: 'real-shirt',
  databaseId: '12',
  source: 'catalog-api',
  name: 'Real Shirt',
  sku: 'RL-SHIRT-01',
  image: 'https://images.example.test/default.jpg',
  imageAlt: 'Default shirt',
  price: 12900,
  colors: [{ id: '5', name: 'Oat' }, { id: '6', name: 'Ink' }],
  images: [
    { src: 'https://images.example.test/default.jpg', alt: 'Default shirt' },
    { src: 'https://images.example.test/oat.jpg', alt: 'Oat shirt', colorId: '5', colorName: 'Oat' },
  ],
  variants: [
    { id: '21', variantId: '21', colorId: '5', sku: 'RL-SHIRT-OAT-S', size: 'S', color: 'Oat', stock: 3 },
    { id: '22', variantId: '22', colorId: '5', sku: 'RL-SHIRT-OAT-M', size: 'M', color: 'Oat', stock: 0 },
    { id: '23', variantId: '23', colorId: '6', sku: 'RL-SHIRT-INK-M', size: 'M', color: 'Ink', stock: 2 },
  ],
}

test('colour selection filters sizes by colour and rejects unavailable variants', () => {
  assert.equal(getAvailableColor(product).id, '5')
  assert.deepEqual(getColorVariants(product, product.colors[1]).map(({ size }) => size), ['M'])
  assert.equal(getSelectedVariant(product, product.colors[0], 'M'), null)
  assert.equal(getSelectedVariant(product, product.colors[1], 'S'), null)
  assert.equal(getSelectedVariant(product, product.colors[0], 'S').sku, 'RL-SHIRT-OAT-S')
})

test('colour gallery uses only matching colour images and general images when available', () => {
  assert.deepEqual(getColorImages(product, product.colors[0]).map(({ src }) => src), [
    'https://images.example.test/oat.jpg',
  ])
  assert.deepEqual(getColorImages(product, product.colors[1]).map(({ src }) => src), [
    'https://images.example.test/default.jpg',
  ])
})

test('colour gallery does not show another colour when no matching or general image exists', () => {
  const taggedOnly = { ...product, images: [product.images[1]] }
  assert.deepEqual(getColorImages(taggedOnly, product.colors[1]), [])
})

test('four colour galleries stay separate and the matching image follows the cart variant', () => {
  const colors = [
    { id: '11', name: 'Burgundy' },
    { id: '12', name: 'Black' },
    { id: '13', name: 'Cream' },
    { id: '14', name: 'Pink' },
  ]
  const productWithColorImages = {
    ...product,
    colors,
    images: colors.map((color) => ({
      src: `https://images.example.test/${color.name.toLowerCase()}.jpg`,
      alt: `${color.name} dress`,
      colorId: color.id,
      colorName: color.name,
      isColorPrimary: true,
    })),
    variants: colors.map((color, index) => ({
      id: String(31 + index),
      variantId: String(31 + index),
      colorId: color.id,
      sku: `RL-DRESS-${color.name.toUpperCase()}-S`,
      size: 'S',
      color: color.name,
      stock: 3,
    })),
  }

  for (const [index, color] of colors.entries()) {
    const gallery = getColorImages(productWithColorImages, color)
    assert.deepEqual(gallery.map((image) => image.src), [
      `https://images.example.test/${color.name.toLowerCase()}.jpg`,
    ])
    const variant = getSelectedVariant(productWithColorImages, color, 'S')
    assert.equal(variant.colorId, color.id)
    assert.equal(makeCartItem(productWithColorImages, variant).imageSrc, gallery[0].src)
    assert.equal(getColorVariants(productWithColorImages, colors[(index + 1) % colors.length]).length, 1)
  }
})

test('cart snapshot persists selected colour, size, SKU, and its matching image', () => {
  const cartItem = makeCartItem(product, product.variants[0], 2)
  const restored = JSON.parse(JSON.stringify(cartItem))

  assert.equal(restored.productId, '12')
  assert.equal(restored.productSlug, 'real-shirt')
  assert.equal(restored.color, 'Oat')
  assert.equal(restored.colorId, '5')
  assert.equal(restored.size, 'S')
  assert.equal(restored.variantId, '21')
  assert.equal(restored.variantSku, 'RL-SHIRT-OAT-S')
  assert.equal(restored.imageSrc, 'https://images.example.test/oat.jpg')
  assert.equal(restored.quantity, 2)
})
