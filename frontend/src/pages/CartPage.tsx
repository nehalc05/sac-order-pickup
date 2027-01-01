import { useState } from 'react'
import { Link } from 'react-router-dom'
import { readError } from '../api/client'
import { useAuth } from '../auth/context'
import { useCart } from '../cart/context'
import LoadState from '../components/LoadState'
import { formatPrice } from '../products/money'

export default function CartPage() {
  const { user, status } = useAuth()
  const { data, loadError, retry, busy, setQuantity, remove } = useCart()
  const [error, setError] = useState('')

  async function run(action: Promise<void>) {
    setError('')
    try {
      await action
    } catch (e) {
      setError(readError(e).message)
    }
  }

  function content() {
    if (status === 'loading') return <p role="status">Loading…</p>
    if (!user) {
      return (
        <div className="card flex flex-col items-start gap-3">
          <p>Log in to see your cart.</p>
          <Link to="/login" state={{ from: '/cart' }} className="btn-primary">Log in</Link>
        </div>
      )
    }
    if (user.role !== 'student') return <div className="card">Only student accounts have a cart.</div>
    if (!data) return <LoadState error={loadError} retry={retry} />
    if (data.items.length === 0) {
      return (
        <div className="card bg-soft flex flex-col items-start gap-3">
          <p>Your cart is empty.</p>
          <Link to="/shop" className="btn-primary">Browse products</Link>
          <Link to="/checkout" className="btn underline">Pay for print jobs</Link>
        </div>
      )
    }

    return (
      <>
        <ul className="flex flex-col gap-3">
          {data.items.map((item) => (
            <li key={item.product_id} className="card flex flex-col gap-2">
              <div className="flex justify-between gap-3">
                <span className="font-semibold">{item.name}</span>
                <span className="font-bold">{formatPrice(item.line_total)}</span>
              </div>
              <p className="text-sm text-muted">{formatPrice(item.unit_price)} each</p>
              {!item.is_available && <p className="text-danger">Out of stock. Remove it before checkout.</p>}
              {item.is_available && item.quantity > item.stock_quantity && (
                <p className="text-danger">Only {item.stock_quantity} in stock. Reduce the quantity.</p>
              )}
              <div className="flex items-center gap-2">
                <button type="button" className="btn border border-line disabled:opacity-40" disabled={busy || item.quantity <= 1} onClick={() => run(setQuantity(item.product_id, item.quantity - 1))} aria-label={`Decrease ${item.name}`}>−</button>
                <span aria-label={`Quantity of ${item.name}`} className="min-w-8 text-center">{item.quantity}</span>
                <button type="button" className="btn border border-line disabled:opacity-40" disabled={busy || item.quantity >= Math.min(item.stock_quantity, 99)} onClick={() => run(setQuantity(item.product_id, item.quantity + 1))} aria-label={`Increase ${item.name}`}>+</button>
                <button type="button" className="btn ml-auto underline" disabled={busy} onClick={() => run(remove(item.product_id))} aria-label={`Remove ${item.name}`}>Remove</button>
              </div>
            </li>
          ))}
        </ul>
        <div className="card bg-soft">
          <p className="flex justify-between text-xl font-bold">
            <span>Total</span>
            <span data-testid="cart-total">{formatPrice(data.total)}</span>
          </p>
          <p className="text-sm">Print jobs are added at checkout.</p>
        </div>
        <Link to="/checkout" className="btn-primary">Go to checkout</Link>
      </>
    )
  }

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-3xl">Your cart</h1>
      {error && <p role="alert" className="text-danger">{error}</p>}
      {content()}
    </section>
  )
}
