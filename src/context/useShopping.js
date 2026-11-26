import { useContext } from 'react'
import { ShoppingContext } from './shoppingContext.js'

export function useShopping() {
  const context = useContext(ShoppingContext)
  if (!context) {
    throw new Error('useShopping must be used inside a ShoppingProvider.')
  }
  return context
}
