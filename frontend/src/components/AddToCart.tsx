import { useCart, type CartProduct } from '../cart/context'

export default function AddToCart({ product, available }: { product: CartProduct; available: boolean }) {
  const { items, add } = useCart()
  const inCart = items.find((item) => item.id === product.id)?.quantity ?? 0
  const full = inCart >= product.stock_quantity
  const label = !available ? 'Out of stock' : full ? 'All stock in cart' : 'Add to cart'

  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        className="btn-primary disabled:opacity-50"
        disabled={!available || full}
        onClick={() => add(product)}
        aria-label={`${label}: ${product.name}`}
      >
        {label}
      </button>
      {inCart > 0 && <span className="text-sm text-muted">{inCart} in cart</span>}
    </div>
  )
}
