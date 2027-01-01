import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { createCounterSale, listOperatorProducts, toApiError } from '../api/client'
import type { ApiError, CounterSale as CounterSaleResult, OperatorProduct } from '../api/client'
import ApiErrorNotice from '../components/ApiErrorNotice'

export default function CounterSale() {
  const [products, setProducts] = useState<OperatorProduct[]>([])
  const [quantities, setQuantities] = useState<Record<number, number>>({})
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'upi'>('cash')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const [receipt, setReceipt] = useState<CounterSaleResult | null>(null)

  const fetchProducts = useCallback(
    () => listOperatorProducts({ active: true, page: 1, page_size: 100 }),
    [],
  )

  useEffect(() => {
    let active = true
    async function run() {
      try {
        const result = await fetchProducts()
        if (!active) return
        setError(null)
        setProducts(result.items)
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
  }, [fetchProducts])

  async function load() {
    try {
      const result = await fetchProducts()
      setError(null)
      setProducts(result.items)
    } catch (caught) {
      setError(toApiError(caught))
    } finally {
      setLoading(false)
    }
  }

  const items = useMemo(
    () =>
      products
        .map((product) => ({ product, quantity: quantities[product.id] ?? 0 }))
        .filter((entry) => entry.quantity > 0),
    [products, quantities],
  )

  const previewTotal = items.reduce(
    (sum, entry) => sum + Number(entry.product.price) * entry.quantity,
    0,
  )

  function setQuantity(productId: number, value: number, max: number) {
    const safe = Math.max(0, Math.min(99, max, Number.isFinite(value) ? value : 0))
    setQuantities((current) => ({ ...current, [productId]: safe }))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setReceipt(null)
    try {
      const sale = await createCounterSale({
        payment_method: paymentMethod,
        items: items.map((entry) => ({ product_id: entry.product.id, quantity: entry.quantity })),
      })
      setReceipt(sale)
      setQuantities({})
      await load()
    } catch (caught) {
      setError(toApiError(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl">Counter sale</h1>
        <Link to="/operator/sales" className="btn border border-line bg-surface">Today&apos;s sales</Link>
      </div>

      <ApiErrorNotice error={error} />
      {receipt && (
        <div role="status" className="card bg-soft flex flex-col gap-1">
          <p className="font-semibold">Counter sale #{receipt.id} recorded — ₹{receipt.total} ({receipt.payment_method.toUpperCase()})</p>
          <ul className="text-sm">
            {receipt.items.map((item) => (
              <li key={item.product_id}>{item.name} × {item.quantity} — ₹{item.line_total}</li>
            ))}
          </ul>
        </div>
      )}

      {loading && <p>Loading products...</p>}
      {!loading && products.length === 0 && <p className="card">No active products available.</p>}

      <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
        {products.length > 0 && (
          <ul className="flex flex-col gap-3">
            {products.map((product) => {
              const max = Math.min(99, product.stock_quantity)
              const value = quantities[product.id] ?? 0
              return (
                <li key={product.id} className="card flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <p className="font-semibold">{product.name}</p>
                    <p className="text-sm text-muted">₹{product.price} · stock {product.stock_quantity}</p>
                  </div>
                  <label className="flex flex-col gap-1">
                    Quantity
                    <input
                      className="min-h-11 w-24 rounded-xl border border-line bg-surface px-4"
                      type="number"
                      min={0}
                      max={max}
                      disabled={product.stock_quantity <= 0}
                      aria-label={`Quantity of ${product.name}`}
                      value={value}
                      onChange={(event) => setQuantity(product.id, Number(event.target.value), max)}
                    />
                  </label>
                </li>
              )
            })}
          </ul>
        )}

        <div className="card flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            Payment method
            <select
              className="min-h-11 rounded-xl border border-line bg-surface px-4"
              value={paymentMethod}
              onChange={(event) => setPaymentMethod(event.target.value as 'cash' | 'upi')}
            >
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
            </select>
          </label>
          <p>Estimated total: <strong>₹{previewTotal.toFixed(2)}</strong> ({items.reduce((sum, entry) => sum + entry.quantity, 0)} item(s))</p>
          {paymentMethod === 'upi' && (
            <p className="text-xs text-muted">
              UPI sales record the method only; confirm the amount was received before submitting.
            </p>
          )}
          <button className="btn btn-primary self-start" type="submit" disabled={busy || items.length === 0}>
            {busy ? 'Recording sale...' : 'Record counter sale'}
          </button>
        </div>
      </form>
    </section>
  )
}
