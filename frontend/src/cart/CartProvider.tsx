import { useEffect, useState, type ReactNode } from 'react'
import { toPaise } from '../products/money'
import { CartContext, type Cart, type CartItem } from './context'

const KEY = 'sac-cart'

function savedItems(): CartItem[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(saved) ? (saved as CartItem[]) : []
  } catch {
    return []
  }
}

const clamp = (quantity: number, stock: number) => Math.max(1, Math.min(quantity, stock))

export default function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>(savedItems)

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(items))
    } catch {
      // the cart still works for this visit
    }
  }, [items])

  const cart: Cart = {
    items,
    count: items.reduce((sum, item) => sum + item.quantity, 0),
    totalPaise: items.reduce((sum, item) => sum + toPaise(item.price) * item.quantity, 0),
    add: ({ id, name, price, stock_quantity }) => {
      if (stock_quantity < 1) return
      setItems((old) => {
        const existing = old.find((item) => item.id === id)
        const quantity = clamp((existing?.quantity ?? 0) + 1, stock_quantity)
        const next = { id, name, price, stock_quantity, quantity }
        return existing ? old.map((item) => (item.id === id ? next : item)) : [...old, next]
      })
    },
    setQuantity: (id, quantity) =>
      setItems((old) =>
        old.map((item) => (item.id === id ? { ...item, quantity: clamp(quantity, item.stock_quantity) } : item)),
      ),
    remove: (id) => setItems((old) => old.filter((item) => item.id !== id)),
  }

  return <CartContext.Provider value={cart}>{children}</CartContext.Provider>
}
