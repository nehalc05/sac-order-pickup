import { createContext, useContext } from 'react'
import type { CartData } from './cartApi'

export type Cart = {
  // undefined while loading, after a failed load, or when no student is logged in
  data?: CartData
  loadError?: string
  retry: () => void
  busy: boolean
  add: (productId: number) => Promise<void>
  setQuantity: (productId: number, quantity: number) => Promise<void>
  remove: (productId: number) => Promise<void>
}

export const CartContext = createContext<Cart | null>(null)

export function useCart() {
  const cart = useContext(CartContext)
  if (!cart) throw new Error('useCart must be used inside CartProvider')
  return cart
}
