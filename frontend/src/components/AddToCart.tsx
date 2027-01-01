import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { readError } from '../api/client'
import { useAuth } from '../auth/context'
import { useCart } from '../cart/context'

type Props = { product: { id: number; name: string; stock_quantity: number }; available: boolean }

export default function AddToCart({ product, available }: Props) {
  const { user } = useAuth()
  const { data, busy, add } = useCart()
  const { pathname } = useLocation()
  const [error, setError] = useState('')

  if (!available) return <p className="text-muted">Out of stock</p>
  if (!user) {
    return <Link to="/login" state={{ from: pathname }} className="btn-primary self-start">Log in to add</Link>
  }
  if (user.role !== 'student') return null

  const inCart = data?.items.find((item) => item.product_id === product.id)?.quantity ?? 0
  const full = inCart >= product.stock_quantity
  const label = full ? 'All stock in cart' : 'Add to cart'

  async function handleClick() {
    setError('')
    try {
      await add(product.id)
    } catch (e) {
      setError(readError(e).message)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className="btn-primary disabled:opacity-50" disabled={busy || full} onClick={handleClick} aria-label={`${label}: ${product.name}`}>
        {label}
      </button>
      {inCart > 0 && <span className="text-sm text-muted">{inCart} in cart</span>}
      {error && <span role="alert" className="text-sm text-danger">{error}</span>}
    </div>
  )
}
