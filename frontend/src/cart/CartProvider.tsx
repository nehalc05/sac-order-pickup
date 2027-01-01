import { useEffect, useState, type ReactNode } from 'react'
import { readError } from '../api/client'
import { useAuth } from '../auth/context'
import * as cartApi from './cartApi'
import { CartContext, type Cart } from './context'

type State = { userId: number; data?: cartApi.CartData; loadError?: string }

export default function CartProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const userId = user?.role === 'student' ? user.id : undefined
  const [state, setState] = useState<State>()
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (userId === undefined) return
    let cancelled = false
    cartApi
      .getCart()
      .then((data) => {
        if (!cancelled) setState({ userId, data })
      })
      .catch((error) => {
        if (!cancelled) setState({ userId, loadError: readError(error).message })
      })
    return () => {
      cancelled = true
      // never show one login's cart to the next
      setState(undefined)
    }
  }, [userId, attempt])

  async function change(request: () => Promise<cartApi.CartData>) {
    if (userId === undefined) return
    setBusy(true)
    try {
      const data = await request()
      setState({ userId, data })
    } catch (error) {
      // the item may have changed elsewhere, so reload the cart
      if (readError(error).code === 'NOT_FOUND') setAttempt((n) => n + 1)
      throw error
    } finally {
      setBusy(false)
    }
  }

  const current = state && state.userId === userId ? state : undefined
  const cart: Cart = {
    data: current?.data,
    loadError: current?.loadError,
    retry: () => {
      setState(undefined)
      setAttempt((n) => n + 1)
    },
    busy,
    add: (id) => change(() => cartApi.addItem(id, 1)),
    setQuantity: (id, quantity) => change(() => cartApi.updateItem(id, quantity)),
    remove: (id) => change(() => cartApi.removeItem(id)),
  }

  return <CartContext.Provider value={cart}>{children}</CartContext.Provider>
}
