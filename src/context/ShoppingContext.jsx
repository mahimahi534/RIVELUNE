import { useCallback, useMemo, useRef, useState } from 'react'
import { ShoppingContext } from './shoppingContext.js'
import { makeCartItem } from '../data/cartItems.js'
import { getShoppingStorageKey } from '../data/shoppingStorage.js'
import { useStore } from './StoreContext.jsx'

const RECENTLY_VIEWED_LIMIT = 6
const emptyShopping = { cart: [], wishlist: [], recentlyViewed: [] }

function isCartItem(item) {
  return (
    item &&
    typeof item.id === 'string' &&
    typeof item.productId === 'string' &&
    (item.productSlug === undefined || typeof item.productSlug === 'string') &&
    typeof item.productName === 'string' &&
    typeof item.productSku === 'string' &&
    (item.currency === undefined || /^[A-Z]{3}$/.test(item.currency)) &&
    typeof item.imageSrc === 'string' &&
    typeof item.variantSku === 'string' &&
    typeof item.size === 'string' &&
    typeof item.color === 'string' &&
    (item.variantId === undefined || typeof item.variantId === 'string') &&
    (item.colorId === undefined || item.colorId === null || typeof item.colorId === 'string') &&
    Number.isInteger(item.quantity) &&
    item.quantity > 0 &&
    Number.isInteger(item.availableStock) &&
    item.availableStock >= item.quantity &&
    Number.isFinite(item.unitPrice) &&
    item.unitPrice >= 0 &&
    typeof item.notes === 'string'
  )
}

function loadShopping(storageKey) {
  try {
    const saved = window.localStorage.getItem(storageKey)
    if (!saved) return { data: emptyShopping, error: '' }

    const parsed = JSON.parse(saved)
    if (
      !parsed ||
      !Array.isArray(parsed.cart) ||
      !Array.isArray(parsed.wishlist) ||
      !Array.isArray(parsed.recentlyViewed) ||
      !parsed.cart.every(isCartItem) ||
      !parsed.wishlist.every((id) => typeof id === 'string') ||
      !parsed.recentlyViewed.every((id) => typeof id === 'string')
    ) {
      throw new Error('Saved shopping data has an unexpected format.')
    }

    return {
      data: {
        cart: parsed.cart,
        wishlist: [...new Set(parsed.wishlist)],
        recentlyViewed: [...new Set(parsed.recentlyViewed)].slice(0, RECENTLY_VIEWED_LIMIT),
      },
      error: '',
    }
  } catch (error) {
    console.error('Unable to load RIVELUNE shopping data from local storage.', error)
    return {
      data: emptyShopping,
      error: 'Saved shopping data could not be loaded. Changes may not persist in this browser.',
    }
  }
}

function getValidVariant(product, variant) {
  if (!product || !variant || !Array.isArray(product.variants)) return null
  const selected = product.variants.find(
    (item) =>
      item.sku === variant.sku &&
      item.size === variant.size &&
      item.color === variant.color &&
      (variant.variantId === undefined || item.id === variant.id) &&
      (variant.colorId === undefined || item.colorId === variant.colorId),
  )
  return selected && selected.stock > 0 ? selected : null
}

export function ShoppingProvider({ children }) {
  const store = useStore()
  const storageKey = getShoppingStorageKey(store.subdomain)
  const [initialState] = useState(() => loadShopping(storageKey))
  const [shopping, setShopping] = useState(initialState.data)
  const [storageError, setStorageError] = useState(initialState.error)
  const shoppingRef = useRef(initialState.data)

  const commit = useCallback((update) => {
    const next = update(shoppingRef.current)
    if (!next || next === shoppingRef.current) return false

    shoppingRef.current = next
    setShopping(next)
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next))
      setStorageError('')
    } catch (error) {
      console.error('Unable to save RIVELUNE shopping data to local storage.', error)
      setStorageError('Shopping changes are available in this tab but could not be saved.')
    }
    return true
  }, [storageKey])

  const addToCart = useCallback(
    (product, variant, quantity = 1) => {
      const selected = getValidVariant(product, variant)
      if (!selected || !Number.isInteger(quantity) || quantity < 1) {
        return { ok: false, message: 'Choose an available size and colour before adding this piece.' }
      }

      const item = makeCartItem(product, selected, quantity)
      const existing = shoppingRef.current.cart.find((line) => line.id === item.id)
      if (existing && existing.quantity + quantity > selected.stock) {
        return {
          ok: false,
          message: `Only ${selected.stock} of this variant are currently available.`,
        }
      }

      commit((current) => ({
        ...current,
        cart: existing
          ? current.cart.map((line) =>
              line.id === item.id ? { ...line, quantity: line.quantity + quantity } : line,
            )
          : [...current.cart, item],
      }))
      return {
        ok: true,
        message: product.source === 'catalog-api'
          ? `${product.name} was added to your bag. Stock will be checked again before an order is placed.`
          : `${product.name} was added to your demo cart.`,
      }
    },
    [commit],
  )

  const updateQuantity = useCallback(
    (itemId, quantity) => {
      if (!Number.isInteger(quantity) || quantity < 1) return
      commit((current) => ({
        ...current,
        cart: current.cart.map((item) =>
          item.id === itemId
            ? { ...item, quantity: Math.min(quantity, item.availableStock) }
            : item,
        ),
      }))
    },
    [commit],
  )

  const updateNotes = useCallback(
    (itemId, notes) => {
      commit((current) => ({
        ...current,
        cart: current.cart.map((item) =>
          item.id === itemId ? { ...item, notes: notes.slice(0, 500) } : item,
        ),
      }))
    },
    [commit],
  )

  const removeFromCart = useCallback(
    (itemId) => {
      commit((current) => ({
        ...current,
        cart: current.cart.filter((item) => item.id !== itemId),
      }))
    },
    [commit],
  )

  const clearCart = useCallback(() => {
    commit((current) => current.cart.length > 0
      ? { ...current, cart: [] }
      : current)
  }, [commit])

  const addToWishlist = useCallback(
    (product) => {
      if (!product?.id) return
      commit((current) =>
        current.wishlist.includes(product.id)
          ? current
          : { ...current, wishlist: [...current.wishlist, product.id] },
      )
    },
    [commit],
  )

  const removeFromWishlist = useCallback(
    (productId) => {
      commit((current) => ({
        ...current,
        wishlist: current.wishlist.filter((id) => id !== productId),
      }))
    },
    [commit],
  )

  const moveWishlistToCart = useCallback(
    (product, variant) => {
      const result = addToCart(product, variant)
      if (result.ok) removeFromWishlist(product.id)
      return result
    },
    [addToCart, removeFromWishlist],
  )

  const recordRecentlyViewed = useCallback(
    (productId) => {
      if (!productId) return
      commit((current) => {
        const recentlyViewed = [
          productId,
          ...current.recentlyViewed.filter((id) => id !== productId),
        ].slice(0, RECENTLY_VIEWED_LIMIT)
        if (
          recentlyViewed.length === current.recentlyViewed.length &&
          recentlyViewed.every((id, index) => id === current.recentlyViewed[index])
        ) {
          return current
        }
        return { ...current, recentlyViewed }
      })
    },
    [commit],
  )

  const itemCount = shopping.cart.reduce((total, item) => total + item.quantity, 0)
  const value = useMemo(
    () => ({
      cart: shopping.cart,
      wishlist: shopping.wishlist,
      recentlyViewed: shopping.recentlyViewed,
      itemCount,
      storageError,
      addToCart,
      updateQuantity,
      updateNotes,
      removeFromCart,
      clearCart,
      addToWishlist,
      removeFromWishlist,
      moveWishlistToCart,
      recordRecentlyViewed,
    }),
    [
      shopping,
      itemCount,
      storageError,
      addToCart,
      updateQuantity,
      updateNotes,
      removeFromCart,
      clearCart,
      addToWishlist,
      removeFromWishlist,
      moveWishlistToCart,
      recordRecentlyViewed,
    ],
  )

  return <ShoppingContext.Provider value={value}>{children}</ShoppingContext.Provider>
}
