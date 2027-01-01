import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import axios from 'axios'
import { readError } from '../api/client'
import { useCart } from '../cart/context'
import { startCheckout, verifyPayment, type Checkout, type PaymentResult } from '../checkout/checkoutApi'
import { openRazorpay } from '../checkout/razorpay'
import LoadState from '../components/LoadState'
import { getPrintJobs } from '../print/printApi'
import { formatPrice } from '../products/money'
import { useFetch } from '../products/useFetch'

type Shortage = { product_id: number; name: string; requested: number; available: number }
type ShortageBody = { error?: { details?: Shortage[] } }

export default function CheckoutPage() {
  const cart = useCart()
  const prints = useFetch('checkout-prints', getPrintJobs)
  const navigate = useNavigate()
  const [bill, setBill] = useState<Checkout>()
  const [now, setNow] = useState(() => Date.now())
  const [busy, setBusy] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [error, setError] = useState('')
  const [shortages, setShortages] = useState<Shortage[]>([])
  const failed = useRef(false)

  useEffect(() => {
    if (!bill) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [bill])

  const secondsLeft = bill ? Math.max(0, Math.floor((Date.parse(bill.order.reserved_until) - now) / 1000)) : 0
  const clock = `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`

  async function getBill() {
    setBusy(true)
    setError('')
    setShortages([])
    try {
      const next = await startCheckout()
      if (!next.payment?.key_id?.trim()) {
        setBill(undefined)
        setError('Payment is unavailable: the Razorpay Key ID is missing from the checkout response.')
        return
      }
      failed.current = false
      setNow(Date.now())
      setBill(next)
    } catch (e) {
      setBill(undefined)
      setError(readError(e).message)
      if (axios.isAxiosError<ShortageBody>(e) && e.response?.status === 409) {
        setShortages(e.response.data?.error?.details ?? [])
      }
    } finally {
      setBusy(false)
    }
  }

  async function confirm(orderId: number, result: PaymentResult) {
    setProcessing(true)
    try {
      await verifyPayment(result)
    } catch {
      // The order page reads the real status. Verification is never sent twice.
    }
    navigate(`/orders/${orderId}`, { state: { justPaid: true } })
  }

  async function pay(current: Checkout) {
    setBusy(true)
    setError('')
    try {
      await openRazorpay(current.payment, {
        onSuccess: (result) => void confirm(current.order.id, result),
        onFailed: () => {
          failed.current = true
          setBill(undefined)
          setBusy(false)
          setError('Payment failed. Get a new bill to try again.')
        },
        onClosed: () => {
          setBusy(false)
          if (!failed.current) setError('Payment cancelled. You can try again before the timer ends.')
        },
      })
    } catch (e) {
      setBusy(false)
      setError(
        e instanceof Error && e.message.includes('Razorpay Key ID is missing')
          ? e.message
          : 'Couldn’t open the payment window. Check your connection and try again.',
      )
    }
  }

  function content() {
    if (processing) return <p role="status" className="card">Processing payment. Keep this page open.</p>

    if (bill) {
      return (
        <div className="card bg-soft flex flex-col gap-3">
          <p className="flex justify-between text-xl font-bold">
            <span>Amount to pay</span>
            <span data-testid="bill-total">{formatPrice(bill.order.total)}</span>
          </p>
          {secondsLeft > 0 ? (
            <>
              <p>Your items are held for {clock}.</p>
              <button type="button" className="btn-primary" disabled={busy} onClick={() => pay(bill)}>
                {busy ? 'Payment window open…' : `Pay ${formatPrice(bill.order.total)}`}
              </button>
            </>
          ) : (
            <>
              <p>The hold on your items has ended.</p>
              <button type="button" className="btn-primary" disabled={busy} onClick={getBill}>Get a new bill</button>
            </>
          )}
        </div>
      )
    }

    if (!cart.data) return <LoadState error={cart.loadError} retry={cart.retry} />
    if (!prints.data) return <LoadState error={prints.error} retry={prints.retry} />
    if (cart.data.items.length === 0 && prints.data.items.length === 0) {
      return (
        <div className="card bg-soft flex flex-col items-start gap-3">
          <p>There’s nothing to pay for yet.</p>
          <Link to="/shop" className="btn-primary">Browse products</Link>
          <Link to="/upload" className="btn underline">Print a PDF</Link>
        </div>
      )
    }

    return (
      <>
        <ul className="card flex flex-col gap-2">
          {cart.data.items.map((item) => (
            <li key={`p${item.product_id}`} className="flex justify-between gap-3">
              <span>{item.name}, quantity {item.quantity}</span>
              <span>{formatPrice(item.line_total)}</span>
            </li>
          ))}
          {prints.data.items.map((job) => (
            <li key={`j${job.id}`} className="flex justify-between gap-3">
              <span className="min-w-0 break-words">{job.original_filename}, copies {job.copies}</span>
              <span>{formatPrice(job.charge)}</span>
            </li>
          ))}
        </ul>
        <p className="text-sm text-muted">The next step shows the final amount and holds your items for 10 minutes.</p>
        <button type="button" className="btn-primary" disabled={busy} onClick={getBill}>
          {busy ? 'Getting your bill…' : 'Get final bill'}
        </button>
      </>
    )
  }

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-3xl">Checkout</h1>
      {error && !processing && <p role="alert" className="text-danger">{error}</p>}
      {shortages.length > 0 && (
        <div className="card flex flex-col items-start gap-2">
          <ul>
            {shortages.map((s) => (
              <li key={s.product_id}>{s.name}: you want {s.requested}, available {s.available}</li>
            ))}
          </ul>
          <Link to="/cart" className="btn-primary">Fix your cart</Link>
        </div>
      )}
      {content()}
    </section>
  )
}
