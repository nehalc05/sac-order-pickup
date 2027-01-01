import type { Checkout, PaymentResult } from './checkoutApi'

const SCRIPT = 'https://checkout.razorpay.com/v1/checkout.js'

type Options = {
  key: string
  order_id: string
  name: string
  retry: { enabled: boolean }
  handler: (result: PaymentResult) => void
  modal: { ondismiss: () => void }
}

declare global {
  interface Window {
    Razorpay?: new (options: Options) => {
      open: () => void
      on: (event: 'payment.failed', handler: () => void) => void
    }
  }
}

function loadScript() {
  if (window.Razorpay) return Promise.resolve()
  return new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = SCRIPT
    script.onload = () => resolve()
    script.onerror = () => {
      script.remove()
      reject(new Error('Razorpay did not load'))
    }
    document.body.append(script)
  })
}

type Handlers = {
  onSuccess: (result: PaymentResult) => void
  onFailed: () => void
  onClosed: () => void
}

// No amount is passed: Razorpay reads it from the order the backend created
export async function openRazorpay(payment: Checkout['payment'], { onSuccess, onFailed, onClosed }: Handlers) {
  await loadScript()
  if (!window.Razorpay) throw new Error('Razorpay did not load')
  const checkout = new window.Razorpay({
    key: payment.key_id,
    order_id: payment.razorpay_order_id,
    name: 'SAC Order & Pickup',
    // A failed payment ends the order, so a retry has to start a new checkout
    retry: { enabled: false },
    handler: onSuccess,
    modal: { ondismiss: onClosed },
  })
  checkout.on('payment.failed', onFailed)
  checkout.open()
}
