import { zodResolver } from '@hookform/resolvers/zod'
import axios from 'axios'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { readError } from '../api/client'
import Field from '../components/Field'
import LoadState from '../components/LoadState'
import { time } from '../operator/labels'
import { createSale, getTodaysSales } from '../operator/stockApi'
import { usePolled } from '../operator/usePolled'
import { formatPaise, formatPrice, toPaise } from '../products/money'
import { getProducts, type Product } from '../products/productsApi'

const schema = z.object({ payment_method: z.enum(['cash', 'upi'], { error: 'Choose Cash or UPI.' }) })
type Line = { product: Product; quantity: number }
type Shortage = { product_id: number; available: number }

export default function CounterSalePage() {
  const [search, setSearch] = useState('')
  const [lines, setLines] = useState<Line[]>([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const products = usePolled(`sale:${search}`, () => getProducts({ search: search || undefined, page_size: 100 }))
  const sales = usePolled('sales-today', getTodaysSales)
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(schema) })

  const total = lines.reduce((sum, l) => sum + toPaise(l.product.price) * l.quantity, 0)
  const limit = (p: Product) => Math.min(p.stock_quantity, 99)

  function setQuantity(product: Product, quantity: number) {
    setNotice('')
    setLines((old) => {
      if (quantity <= 0) return old.filter((l) => l.product.id !== product.id)
      if (!old.some((l) => l.product.id === product.id)) return [...old, { product, quantity }]
      return old.map((l) => (l.product.id === product.id ? { product, quantity } : l))
    })
  }

  const onSubmit = handleSubmit(async ({ payment_method }) => {
    setError('')
    setNotice('')
    try {
      const sale = await createSale(
        payment_method,
        lines.map((l) => ({ product_id: l.product.id, quantity: l.quantity })),
      )
      setNotice(`Sale recorded: ${formatPrice(sale.total)}.`)
      setLines([])
      reset()
      products.refresh()
      sales.refresh()
    } catch (e) {
      let message = readError(e).message
      if (axios.isAxiosError<{ error?: { details?: Shortage[] } }>(e) && e.response?.status === 409) {
        for (const s of e.response.data?.error?.details ?? []) {
          const line = lines.find((l) => l.product.id === s.product_id)
          if (line) message += ` ${line.product.name}: ${s.available} available.`
        }
        products.refresh()
      }
      setError(message)
    }
  })

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-3xl">Counter sale</h1>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="flex flex-col gap-3">
          <Field id="product-search" type="search" label="Find a product" value={search} maxLength={100} onChange={(e) => setSearch(e.target.value)} />
          {!products.data ? (
            <LoadState error={products.error} retry={products.refresh} />
          ) : (
            <ul className="flex flex-col gap-2">
              {products.data.items.map((p) => {
                const inSale = lines.find((l) => l.product.id === p.id)?.quantity ?? 0
                return (
                  <li key={p.id} className="card flex items-center justify-between gap-3">
                    <span>
                      <span className="font-semibold">{p.name}</span>
                      <span className="block text-sm text-muted">{formatPrice(p.price)}, stock {p.stock_quantity}</span>
                    </span>
                    <button type="button" className="btn border border-line disabled:opacity-40" disabled={inSale >= limit(p)} onClick={() => setQuantity(p, inSale + 1)} aria-label={`Add ${p.name}`}>Add</button>
                  </li>
                )
              })}
              {products.data.items.length === 0 && <li className="text-muted">No products match.</li>}
            </ul>
          )}
        </div>

        <form onSubmit={onSubmit} noValidate className="card bg-soft flex flex-col gap-3">
          <h2 className="text-xl">This sale</h2>
          {lines.length === 0 && <p>Add a product to start.</p>}
          {lines.map(({ product, quantity }) => (
            <div key={product.id} className="flex items-center gap-2">
              <span className="min-w-0 flex-1">{product.name}</span>
              <button type="button" className="btn border border-line" onClick={() => setQuantity(product, quantity - 1)} aria-label={`Decrease ${product.name}`}>−</button>
              <span aria-label={`Quantity of ${product.name}`} className="min-w-8 text-center">{quantity}</span>
              <button type="button" className="btn border border-line disabled:opacity-40" disabled={quantity >= limit(product)} onClick={() => setQuantity(product, quantity + 1)} aria-label={`Increase ${product.name}`}>+</button>
            </div>
          ))}
          <p className="flex justify-between text-xl font-bold">
            <span>Total</span>
            <span data-testid="sale-total">{formatPaise(total)}</span>
          </p>
          <fieldset className="flex gap-6">
            <legend className="font-semibold">Paid by</legend>
            <label className="flex min-h-11 items-center gap-2"><input type="radio" value="cash" {...register('payment_method')} />Cash</label>
            <label className="flex min-h-11 items-center gap-2"><input type="radio" value="upi" {...register('payment_method')} />UPI</label>
          </fieldset>
          {errors.payment_method && <p className="text-danger">{errors.payment_method.message}</p>}
          <p className="text-sm">For UPI, check the money has arrived before recording.</p>
          {error && <p role="alert" className="text-danger">{error}</p>}
          {notice && <p role="status">{notice}</p>}
          <button type="submit" className="btn-primary disabled:opacity-50" disabled={isSubmitting || lines.length === 0}>
            {isSubmitting ? 'Recording…' : 'Record sale'}
          </button>
        </form>
      </div>

      <h2 className="text-xl">Today’s counter sales</h2>
      {!sales.data ? (
        <LoadState error={sales.error} retry={sales.refresh} />
      ) : sales.data.length === 0 ? (
        <p className="text-muted">No counter sales yet today.</p>
      ) : (
        <ul className="card flex flex-col gap-2">
          {sales.data.map((s) => (
            <li key={s.id} className="flex justify-between gap-3">
              <span>{time(s.created_at)}, {s.payment_method === 'upi' ? 'UPI' : 'cash'}</span>
              <span>{formatPrice(s.total)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
