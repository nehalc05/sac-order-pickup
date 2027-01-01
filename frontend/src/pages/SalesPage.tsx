import { useState } from 'react'
import Field from '../components/Field'
import LoadState from '../components/LoadState'
import { time } from '../operator/labels'
import { getSalesReport, type CounterSale } from '../operator/stockApi'
import { usePolled } from '../operator/usePolled'
import { formatPaise, formatPrice, toPaise } from '../products/money'

// en-CA writes dates as YYYY-MM-DD
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())

const sum = (sales: CounterSale[]) => sales.reduce((total, s) => total + toPaise(s.total), 0)

function byProduct(sales: CounterSale[]) {
  const rows = new Map<number, { id: number; name: string; quantity: number; paise: number }>()
  for (const item of sales.flatMap((s) => s.items)) {
    const row = rows.get(item.product_id) ?? { id: item.product_id, name: item.name, quantity: 0, paise: 0 }
    row.quantity += item.quantity
    row.paise += toPaise(item.line_total)
    rows.set(item.product_id, row)
  }
  return [...rows.values()].sort((a, b) => b.paise - a.paise)
}

export default function SalesPage() {
  const [picked, setPicked] = useState('')
  const date = picked || today()
  const sales = usePolled(`sales:${date}`, () => getSalesReport(date))
  const counterSales = sales.data?.counter_sales
  const onlineOrders = sales.data?.online_orders
  const data = sales.data && [...sales.data.counter_sales, ...sales.data.online_orders]
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))

  const totals = data && [
    { id: 'total', label: 'Total sales', paise: sum(data) },
    { id: 'counter', label: 'Counter sales', paise: sum(counterSales ?? []) },
    { id: 'online', label: 'Online sales', paise: sum(onlineOrders ?? []) },
    { id: 'cash', label: 'Cash', paise: sum((counterSales ?? []).filter((s) => s.payment_method === 'cash')) },
    { id: 'upi', label: 'UPI', paise: sum((counterSales ?? []).filter((s) => s.payment_method === 'upi')) },
  ]

  return (
    <section className="flex max-w-3xl flex-col gap-4">
      <h1 className="text-3xl">Sales</h1>
      <p className="text-muted">Paid online orders and counter sales for the selected day.</p>
      <div className="self-start">
        <Field id="sales-date" type="date" label="Date" value={date} max={today()} onChange={(e) => setPicked(e.target.value)} />
      </div>

      {!data || !totals ? (
        <LoadState error={sales.error} retry={sales.refresh} />
      ) : (
        <>
          {sales.error && <p role="alert" className="text-danger">Not updating: {sales.error}</p>}
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {totals.map((t) => (
              <div key={t.id} className="card bg-soft">
                <dt>{t.label}</dt>
                <dd className="text-2xl font-bold" data-testid={`sales-${t.id}`}>{formatPaise(t.paise)}</dd>
              </div>
            ))}
          </dl>

          {data.length === 0 ? (
            <p className="text-muted">No sales on this day.</p>
          ) : (
            <>
              <h2 className="text-xl">By product</h2>
              <ul className="card flex flex-col gap-2">
                {byProduct(data).map((p) => (
                  <li key={p.id} className="flex justify-between gap-3">
                    <span>{p.name}, sold {p.quantity}</span>
                    <span>{formatPaise(p.paise)}</span>
                  </li>
                ))}
              </ul>

              <h2 className="text-xl">Transactions ({data.length})</h2>
              <ul className="card flex flex-col gap-2">
                {data.map((s) => (
                  <li key={s.id} className="flex justify-between gap-3">
                    <span>
                      {time(s.created_at)}, {s.source === 'online' ? 'Online · Razorpay' : s.payment_method === 'upi' ? 'Counter · UPI' : 'Counter · cash'}
                      <span className="block text-sm text-muted">
                        {s.items.map((i) => `${i.name} × ${i.quantity}`).join(', ')}
                      </span>
                    </span>
                    <span>{formatPrice(s.total)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  )
}
