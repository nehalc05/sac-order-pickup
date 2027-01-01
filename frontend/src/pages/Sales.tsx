import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { listCounterSales, toApiError } from '../api/client'
import type { ApiError, CounterSaleList } from '../api/client'
import ApiErrorNotice from '../components/ApiErrorNotice'
import { formatDateTime } from '../utils/format'

export default function Sales() {
  const [dateInput, setDateInput] = useState('')
  const [appliedDate, setAppliedDate] = useState('')
  const [data, setData] = useState<CounterSaleList | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<ApiError | null>(null)

  const fetchSales = useCallback(
    () => listCounterSales(appliedDate || undefined),
    [appliedDate],
  )

  useEffect(() => {
    let active = true
    async function run() {
      try {
        const result = await fetchSales()
        if (!active) return
        setError(null)
        setData(result)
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
  }, [fetchSales])

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setAppliedDate(dateInput)
  }

  const grandTotal = data
    ? data.items.reduce((sum, sale) => sum + Number(sale.total), 0).toFixed(2)
    : '0.00'

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-3xl">Sales</h1>
      <form className="card flex flex-wrap items-end gap-3" onSubmit={handleSubmit}>
        <label className="flex flex-col gap-1">
          Date (Asia/Kolkata; empty means today)
          <input
            className="min-h-11 rounded-xl border border-line bg-surface px-4"
            type="date"
            value={dateInput}
            onChange={(event) => setDateInput(event.target.value)}
          />
        </label>
        <button className="btn btn-primary" type="submit">View sales</button>
        {appliedDate && (
          <button
            type="button"
            className="btn border border-line bg-surface"
            onClick={() => {
              setDateInput('')
              setAppliedDate('')
            }}
          >
            Clear date
          </button>
        )}
      </form>

      <ApiErrorNotice error={error} />
      {loading && <p>Loading sales...</p>}
      {!loading && data && data.items.length === 0 && (
        <p className="card">No counter sales recorded{appliedDate ? ` on ${appliedDate}` : ' today'}.</p>
      )}
      {data && data.items.length > 0 && (
        <>
          <p className="font-semibold">
            {data.items.length} sale(s) · Total ₹{grandTotal}
          </p>
          <ul className="flex flex-col gap-3">
            {data.items.map((sale) => (
              <li key={sale.id} className="card flex flex-col gap-2">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="font-semibold">Sale #{sale.id}</span>
                  <span className="font-semibold">₹{sale.total}</span>
                </div>
                <p className="text-sm">
                  {sale.payment_method.toUpperCase()} · {sale.operator ?? 'Unknown operator'}
                </p>
                <p className="text-sm text-muted">{formatDateTime(sale.created_at)}</p>
                <ul className="text-sm">
                  {sale.items.map((item) => (
                    <li key={item.product_id}>
                      {item.name} × {item.quantity} (₹{item.unit_price} each) — ₹{item.line_total}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
