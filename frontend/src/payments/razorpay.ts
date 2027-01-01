export interface RazorpayPaymentResult {
  razorpay_order_id: string
  razorpay_payment_id: string
  razorpay_signature: string
}

export interface RazorpayOptions {
  key: string
  order_id: string
  currency: string
  name: string
  description?: string
  handler: (response: RazorpayPaymentResult) => void
  modal?: { ondismiss?: () => void }
}

interface RazorpayInstance {
  open: () => void
}

interface RazorpayConstructor {
  new (options: RazorpayOptions): RazorpayInstance
}

declare global {
  interface Window {
    Razorpay?: RazorpayConstructor
  }
}

const SCRIPT_URL = 'https://checkout.razorpay.com/v1/checkout.js'

export function loadRazorpay(): Promise<RazorpayConstructor> {
  if (window.Razorpay) {
    return Promise.resolve(window.Razorpay)
  }
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_URL}"]`)
    if (existing) {
      existing.addEventListener('load', () => {
        if (window.Razorpay) resolve(window.Razorpay)
        else reject(new Error('Razorpay Checkout did not load.'))
      })
      existing.addEventListener('error', () => reject(new Error('Razorpay Checkout could not load.')))
      return
    }
    const script = document.createElement('script')
    script.src = SCRIPT_URL
    script.async = true
    script.addEventListener('load', () => {
      if (window.Razorpay) resolve(window.Razorpay)
      else reject(new Error('Razorpay Checkout did not load.'))
    })
    script.addEventListener('error', () => reject(new Error('Razorpay Checkout could not load.')))
    document.body.appendChild(script)
  })
}

export async function openRazorpayCheckout(options: RazorpayOptions): Promise<void> {
  const key = typeof options.key === 'string' ? options.key.trim() : ''
  if (!key) {
    throw new Error(
      'Razorpay Key ID is missing. Add RAZORPAY_KEY_ID to backend/.env and restart the backend.',
    )
  }
  const Razorpay = await loadRazorpay()
  const instance = new Razorpay({ ...options, key })
  instance.open()
}
