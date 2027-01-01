import { Link } from 'react-router-dom'
import { useCart } from '../cart/context'
import { formatPaise, formatPrice, toPaise } from '../products/money'

export default function CartPage() {
  const { items, totalPaise, setQuantity, remove } = useCart()

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-3xl">Your cart</h1>
      {items.length === 0 ? (
        <div className="card bg-soft flex flex-col items-start gap-3">
          <p>Your cart is empty.</p>
          <Link to="/" className="btn-primary">Browse products</Link>
        </div>
      ) : (
        <>
          <ul className="flex flex-col gap-3">
            {items.map((item) => (
              <li key={item.id} className="card flex flex-col gap-2">
                <div className="flex justify-between gap-3">
                  <span className="font-semibold">{item.name}</span>
                  <span className="font-bold">{formatPaise(toPaise(item.price) * item.quantity)}</span>
                </div>
                <p className="text-sm text-muted">{formatPrice(item.price)} each</p>
                <div className="flex items-center gap-2">
                  <button type="button" className="btn border border-line disabled:opacity-40" disabled={item.quantity <= 1} onClick={() => setQuantity(item.id, item.quantity - 1)} aria-label={`Decrease ${item.name}`}>−</button>
                  <span aria-label={`Quantity of ${item.name}`} className="min-w-8 text-center">{item.quantity}</span>
                  <button type="button" className="btn border border-line disabled:opacity-40" disabled={item.quantity >= item.stock_quantity} onClick={() => setQuantity(item.id, item.quantity + 1)} aria-label={`Increase ${item.name}`}>+</button>
                  <button type="button" className="btn ml-auto underline" onClick={() => remove(item.id)} aria-label={`Remove ${item.name}`}>Remove</button>
                </div>
              </li>
            ))}
          </ul>
          <div className="card bg-soft">
            <p className="flex justify-between text-xl font-bold">
              <span>Estimated total</span>
              <span data-testid="cart-total">{formatPaise(totalPaise)}</span>
            </p>
            <p className="text-sm">The final amount is confirmed at checkout.</p>
          </div>
        </>
      )}
    </section>
  )
}
