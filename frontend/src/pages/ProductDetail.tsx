import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ApiError, addCartItem, getProduct, toApiError } from '../api/client'
import type { ProductDetail as ProductDetailData } from '../api/client'
import ApiErrorNotice from '../components/ApiErrorNotice'
import { useAuth } from '../auth/useAuth'

export default function ProductDetail() {
  const { id } = useParams()
  const productId = Number(id)
  const navigate = useNavigate()
  const { user } = useAuth()
  const [product, setProduct] = useState<ProductDetailData | null>(null)
  const [quantity, setQuantity] = useState(1)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const fetchProduct = useCallback(async () => {
    if (!Number.isInteger(productId)) {
      throw new ApiError('NOT_FOUND', 'Product not found.')
    }
    return getProduct(productId)
  }, [productId])

  useEffect(() => {
    let active = true
    async function run() {
      try {
        const result = await fetchProduct()
        if (!active) return
        setError(null)
        setProduct(result)
      } catch (caught) {
        if (active) setError(toApiError(caught))
      } finally {
        if (active) setLoading(false)
      }
    }
    void run()
    return () => {
      active = false
    }
  }, [fetchProduct])

  async function handleAdd() {
    if (!user || user.role !== 'student') {
      navigate('/login', { state: { from: `/products/${productId}` } })
      return
    }
    if (!product) return
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const cart = await addCartItem(product.id, quantity)
      setNotice(`Added ${quantity} × ${product.name}. Cart now has ${cart.item_count} item(s).`)
    } catch (caught) {
      setError(toApiError(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <Link to="/" className="text-sm underline">Back to products</Link>
      <h1 className="text-3xl">Product details</h1>
      <ApiErrorNotice error={error} />
      {notice && <p role="status" className="card bg-soft">{notice}</p>}
      {loading && <p>Loading product...</p>}
      {product && (
        <article className="card flex flex-col gap-3">
          <h2 className="text-2xl">{product.name}</h2>
          <p className="text-sm text-muted">{product.category.name}</p>
          {product.description && <p>{product.description}</p>}
          <p className="text-xl font-semibold">₹{product.price}</p>
          <p className="text-sm text-muted">
            {product.is_available ? `${product.stock_quantity} in stock` : 'Currently unavailable'}
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1">
              Quantity
              <input
                className="min-h-11 w-24 rounded-xl border border-line bg-surface px-4"
                type="number"
                min={1}
                max={Math.max(1, Math.min(99, product.stock_quantity))}
                value={quantity}
                onChange={(event) => setQuantity(Math.max(1, Math.min(99, Number(event.target.value) || 1)))}
              />
            </label>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!product.is_available || busy}
              onClick={() => void handleAdd()}
            >
              {busy ? 'Adding...' : 'Add to cart'}
            </button>
          </div>
        </article>
      )}
    </section>
  )
}
