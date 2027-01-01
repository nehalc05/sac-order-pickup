import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { readError } from '../api/client'
import { useCart } from '../cart/context'
import { getCurrentOrder, getOrder, type Order, type OrderStatus } from '../checkout/checkoutApi'
import LoadState from '../components/LoadState'
import { formatPrice } from '../products/money'

const POLL_MS = 2000
const MAX_READS = 15
// How often to look for a new status while the shop is working on the order
const REFRESH_MS = 15000
const active: OrderStatus[] = ['paid', 'preparing', 'ready']

const messages: Record<OrderStatus, string> = {
  pending_payment: 'Waiting for payment.',
  payment_failed: 'Payment failed. You can check out again.',
  cancelled: 'This order was cancelled. You can check out again.',
  paid: 'Paid. The shop has your order.',
  refund_required: 'We received your payment but can’t fill this order. The shop will contact you.',
  preparing: 'Your order is being prepared.',
  ready: 'Ready for pickup.',
  collected: 'Collected.',
}

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })

export default function OrderPage() {
  const { id } = useParams()
  const justPaid = Boolean(useLocation().state?.justPaid)
  const { retry: reloadCart } = useCart()
  const [order, setOrder] = useState<Order>()
  const [error, setError] = useState('')
  const [reads, setReads] = useState(0)
  const [attempt, setAttempt] = useState(0)
  // No id means the student's current order
  const [none, setNone] = useState(false)

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>
    let count = 0
    let cartReloaded = false
    let last: Order | undefined

    async function read() {
      try {
        const next = id ? await getOrder(Number(id)) : await getCurrentOrder()
        if (cancelled) return
        count += 1
        last = next
        setOrder(next)
        setNone(false)
        setReads(count)
        setError('')
        if (justPaid && next.status === 'paid' && !cartReloaded) {
          cartReloaded = true
          reloadCart() // the backend has emptied it
        }
        if (justPaid && next.status === 'pending_payment' && count < MAX_READS) timer = setTimeout(read, POLL_MS)
        else if (active.includes(next.status)) timer = setTimeout(read, REFRESH_MS)
      } catch (e) {
        if (cancelled) return
        const { code, message } = readError(e)
        if (!id && code === 'NOT_FOUND') {
          setNone(true)
          return
        }
        setError(message)
        // keep watching an order that was already on screen
        if (last && active.includes(last.status)) timer = setTimeout(read, REFRESH_MS)
      }
    }

    void read()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // reloadCart is a new function on every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, justPaid, attempt])

  const checkAgain = () => {
    setError('')
    setNone(false)
    setReads(0)
    setAttempt((n) => n + 1)
  }

  if (!id && none) {
    return (
      <section className="flex flex-col gap-4">
        <h1 className="text-3xl">My order</h1>
        <div className="card bg-soft flex flex-col items-start gap-3">
          <p>You have no current order.</p>
          <Link to="/shop" className="btn-primary">Browse products</Link>
        </div>
      </section>
    )
  }

  const current = order && (!id || order.id === Number(id)) ? order : undefined
  if (!current) return <LoadState error={error} retry={checkAgain} />

  const pending = current.status === 'pending_payment'
  const processing = justPaid && pending && reads < MAX_READS && !error

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-3xl">Order {current.id}</h1>
      <div className="card bg-soft flex flex-col items-start gap-3">
        <p role="status" className="text-xl font-bold">
          {processing
            ? 'Processing payment.'
            : justPaid && pending
              ? 'We haven’t received confirmation yet. Don’t pay again; check once more in a minute.'
              : messages[current.status]}
        </p>
        {current.pickup_estimate && ['paid', 'preparing'].includes(current.status) && (
          <p>Estimated pickup: {time(current.pickup_estimate)}</p>
        )}
        {error && <p role="alert" className="text-danger">{error}</p>}
        {!processing && current.status !== 'collected' && (
          <button type="button" className="btn border border-line" onClick={checkAgain}>Check again</button>
        )}
        {(['payment_failed', 'cancelled'].includes(current.status) || (pending && !justPaid)) && (
          <Link to="/checkout" className="btn-primary">Go to checkout</Link>
        )}
      </div>
      <ul className="card flex flex-col gap-2">
        {current.items.map((item) => (
          <li key={`p${item.product_id}`} className="flex justify-between gap-3">
            <span>{item.name}, quantity {item.quantity}</span>
            <span>{formatPrice(item.line_total)}</span>
          </li>
        ))}
        {current.print_jobs.map((job) => (
          <li key={`j${job.id}`} className="flex justify-between gap-3">
            <span className="min-w-0 break-words">{job.original_filename}, copies {job.copies}</span>
            <span>{formatPrice(job.charge)}</span>
          </li>
        ))}
        <li className="flex justify-between gap-3 border-t border-line pt-2 font-bold">
          <span>Total</span>
          <span>{formatPrice(current.total)}</span>
        </li>
      </ul>
    </section>
  )
}
