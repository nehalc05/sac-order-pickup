import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ApiError,
  checkout,
  getCart,
  getOrder,
  listPrintJobs,
  removeCartItem,
  setCartQuantity,
  toApiError,
  verifyPayment,
} from '../api/client'
import type { CartResponse, CheckoutResponse, PrintJobList } from '../api/client'
import ApiErrorNotice from '../components/ApiErrorNotice'
import { openRazorpayCheckout } from '../payments/razorpay'
import type { RazorpayPaymentResult } from '../payments/razorpay'
import { formatCountdown, secondsRemaining } from '../utils/format'

export default function Cart() {
  const navigate = useNavigate()
  const [cart, setCart] = useState<CartResponse | null>(null)
  const [jobs, setJobs] = useState<PrintJobList | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [checkoutData, setCheckoutData] = useState<CheckoutResponse | null>(null)
  const [now, setNow] = useState(() => Date.now())

  const fetchCartData = useCallback(
    () => Promise.all([getCart(), listPrintJobs()]),
    [],
  )

  useEffect(() => {
    let active = true
    async function run() {
      try {
        const [cartResult, jobsResult] = await fetchCartData()
        if (!active) return
        setError(null)
        setCart(cartResult)
        setJobs(jobsResult)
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
  }, [fetchCartData])

  async function reload() {
    try {
      const [cartResult, jobsResult] = await fetchCartData()
      setCart(cartResult)
      setJobs(jobsResult)
    } catch (caught) {
      setError(toApiError(caught))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!checkoutData) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [checkoutData])

  async function updateQuantity(productId: number, quantity: number) {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      setCart(await setCartQuantity(productId, quantity))
      setCheckoutData(null)
    } catch (caught) {
      setError(toApiError(caught))
    } finally {
      setBusy(false)
    }
  }

  async function removeItem(productId: number) {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      setCart(await removeCartItem(productId))
      setCheckoutData(null)
    } catch (caught) {
      setError(toApiError(caught))
    } finally {
      setBusy(false)
    }
  }

  async function startCheckout() {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const data = await checkout()
      if (!data.payment?.key_id?.trim()) {
        setError(
          new ApiError(
            'PAYMENT_CONFIGURATION_ERROR',
            'Payment is unavailable: the Razorpay Key ID is missing from the checkout response.',
          ),
        )
        return
      }
      setCheckoutData(data)
      setNow(Date.now())
    } catch (caught) {
      const apiError = toApiError(caught)
      setError(apiError)
      if (apiError.code === 'CONFLICT') {
        await reload()
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleVerified(response: RazorpayPaymentResult) {
    setProcessing(true)
    setError(null)
    try {
      const verified = await verifyPayment({
        razorpay_order_id: response.razorpay_order_id,
        razorpay_payment_id: response.razorpay_payment_id,
        razorpay_signature: response.razorpay_signature,
      })
      let current = await getOrder(verified.order.id)
      for (let attempt = 0; attempt < 3 && current.status === 'pending_payment'; attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 1000))
        current = await getOrder(verified.order.id)
      }
      navigate(`/orders/${current.id}`)
    } catch (caught) {
      setError(toApiError(caught))
      setProcessing(false)
    }
  }

  async function openPayment() {
    if (!checkoutData) return
    const keyId = checkoutData.payment.key_id?.trim()
    if (!keyId) {
      setError(
        new ApiError(
          'PAYMENT_CONFIGURATION_ERROR',
          'Payment is unavailable: the Razorpay Key ID is missing from the checkout response.',
        ),
      )
      return
    }
    setError(null)
    setNotice(null)
    try {
      await openRazorpayCheckout({
        key: keyId,
        order_id: checkoutData.payment.razorpay_order_id,
        currency: checkoutData.payment.currency,
        name: 'SAC Order & Pickup',
        description: `Order #${checkoutData.order.id}`,
        handler: (response) => {
          void handleVerified(response)
        },
        modal: {
          ondismiss: () => {
            setNotice('Payment window closed. You can try again before the hold expires.')
          },
        },
      })
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'Could not open Razorpay Checkout.'
      setError(new ApiError('PAYMENT_LOAD_ERROR', message))
    }
  }

  const remaining = checkoutData ? secondsRemaining(checkoutData.order.reserved_until, now) : 0
  const cartTotal = Number(cart?.total ?? '0')
  const printTotal = Number(jobs?.total ?? '0')
  const previewTotal = (cartTotal + printTotal).toFixed(2)
  const hasLines = (cart?.items.length ?? 0) > 0
  const hasJobs = (jobs?.items.length ?? 0) > 0
  const hasAnything = hasLines || hasJobs

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-3xl">Your cart</h1>
      <ApiErrorNotice error={error} />
      {notice && <p role="status" className="card bg-soft">{notice}</p>}
      {loading && <p>Loading cart...</p>}

      {!loading && cart && (
        <>
          {cart.items.length === 0 ? (
            <p className="card">Your cart is empty.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {cart.items.map((line) => (
                <li key={line.product_id} className="card flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <Link to={`/products/${line.product_id}`} className="font-semibold underline">
                        {line.name}
                      </Link>
                      <p className="text-sm text-muted">₹{line.unit_price} each</p>
                      {!line.is_available && <p className="text-sm font-semibold">Unavailable — remove or reduce it</p>}
                    </div>
                    <p className="font-semibold">₹{line.line_total}</p>
                  </div>
                  <p className="text-sm text-muted">{line.stock_quantity} in stock</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="btn border border-line bg-surface"
                      disabled={busy || line.quantity <= 1}
                      onClick={() => void updateQuantity(line.product_id, line.quantity - 1)}
                    >
                      −
                    </button>
                    <span aria-label={`Quantity of ${line.name}`}>{line.quantity}</span>
                    <button
                      type="button"
                      className="btn border border-line bg-surface"
                      disabled={busy || line.quantity >= 99}
                      onClick={() => void updateQuantity(line.product_id, line.quantity + 1)}
                    >
                      +
                    </button>
                    <button
                      type="button"
                      className="btn border border-line bg-surface"
                      disabled={busy}
                      onClick={() => void removeItem(line.product_id)}
                    >
                      Remove
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div className="card flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <h2 className="text-xl">Print jobs</h2>
              <Link to="/upload" className="text-sm underline">Manage print jobs</Link>
            </div>
            {hasJobs && jobs ? (
              <>
                <ul className="flex flex-col gap-1 text-sm">
                  {jobs.items.map((job) => (
                    <li key={job.id} className="flex justify-between gap-3">
                      <span>{job.original_filename} ({job.copies} × {job.colour ? 'colour' : 'B&W'})</span>
                      <span>₹{job.charge}</span>
                    </li>
                  ))}
                </ul>
                <p className="font-semibold">Print total: ₹{jobs.total}</p>
              </>
            ) : (
              <p className="text-sm text-muted">No print jobs added.</p>
            )}
          </div>

          <div className="card flex flex-col gap-2">
            <p>Items total: ₹{cart.total} ({cart.item_count} item(s))</p>
            <p>Print total: ₹{jobs?.total ?? '0.00'}</p>
            <p className="text-lg font-semibold">Estimated total: ₹{previewTotal}</p>
            <p className="text-xs text-muted">The backend calculates the final amount at checkout.</p>
            {!checkoutData && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={!hasAnything || busy}
                onClick={() => void startCheckout()}
              >
                {busy ? 'Starting checkout...' : 'Checkout'}
              </button>
            )}
            {!hasAnything && <p className="text-sm text-muted">Add a cart item or print job to check out.</p>}
          </div>

          {checkoutData && (
            <div className="card bg-soft flex flex-col gap-2">
              <h2 className="text-xl">Complete payment</h2>
              <p>Order #{checkoutData.order.id} — total ₹{checkoutData.order.total}</p>
              {processing ? (
                <p role="status">Processing payment...</p>
              ) : remaining > 0 ? (
                <>
                  <p>
                    Stock is held for you for <strong>{formatCountdown(remaining)}</strong>. Pay before the hold ends.
                  </p>
                  <button type="button" className="btn btn-primary" onClick={() => void openPayment()}>
                    Pay now with Razorpay
                  </button>
                </>
              ) : (
                <>
                  <p>The stock hold has expired. Start checkout again to refresh your reservation.</p>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy}
                    onClick={() => void startCheckout()}
                  >
                    Start checkout again
                  </button>
                </>
              )}
            </div>
          )}
        </>
      )}

      {!loading && !cart && !error && (
        <Link to="/" className="btn btn-primary">Back to products</Link>
      )}
    </section>
  )
}
