import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { OrderStatus } from '../checkout/checkoutApi'
import LoadState from '../components/LoadState'
import { statusLabels, time } from '../operator/labels'
import { getQueue } from '../operator/ordersApi'
import { usePolled } from '../operator/usePolled'
import { formatPrice } from '../products/money'

const filters: (OrderStatus | undefined)[] = [undefined, 'paid', 'preparing', 'ready', 'refund_required']

export default function QueuePage() {
  const [status, setStatus] = useState<OrderStatus>()
  const queue = usePolled(`queue:${status ?? 'all'}`, () => getQueue(status))

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-3xl">Order queue</h1>
      <div className="flex flex-wrap gap-2">
        {filters.map((f) => (
          <button key={f ?? 'all'} type="button" aria-pressed={status === f} className={`btn border border-line ${status === f ? 'bg-brand' : ''}`} onClick={() => setStatus(f)}>
            {f ? statusLabels[f] : 'All'}
          </button>
        ))}
      </div>

      {!queue.data ? (
        <LoadState error={queue.error} retry={queue.refresh} />
      ) : (
        <>
          {queue.error && <p role="alert" className="text-danger">Not updating: {queue.error}</p>}
          {queue.data.items.length === 0 && <p className="text-muted">No orders here. New paid orders appear on their own.</p>}
          <ul className="grid gap-3 lg:grid-cols-2">
            {queue.data.items.map((order) => (
              <li key={order.id}>
                <Link to={`/operator/orders/${order.id}`} className="card flex h-full flex-col gap-1">
                  <span className="flex justify-between gap-3 font-bold">
                    <span>Order {order.id}, {order.student}</span>
                    <span>{formatPrice(order.total)}</span>
                  </span>
                  <span className={order.status === 'refund_required' ? 'font-semibold text-danger' : 'font-semibold'}>
                    {statusLabels[order.status]}
                  </span>
                  <span className="text-sm text-muted">
                    Items: {order.item_count}
                    {order.has_print_jobs && ', includes printing'}
                    {order.pickup_estimate && `, pickup by ${time(order.pickup_estimate)}`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
