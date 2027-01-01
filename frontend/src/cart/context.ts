import { createContext, useContext } from 'react'

export type CartProduct = { id: number; name: string; price: string; stock_quantity: number }
export type CartItem = CartProduct & { quantity: number }

export type Cart = {
  items: CartItem[]
  count: number
  totalPaise: number
  add: (product: CartProduct) => void
  setQuantity: (id: number, quantity: number) => void
  remove: (id: number) => void
}

export const CartContext = createContext<Cart | null>(null)

export function useCart() {
  const cart = useContext(CartContext)
  if (!cart) throw new Error('useCart must be used inside CartProvider')
  return cart
}
