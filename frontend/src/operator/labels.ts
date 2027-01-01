import type { OrderStatus } from '../checkout/checkoutApi'

export const statusLabels: Record<OrderStatus, string> = {
  pending_payment: 'Awaiting payment',
  payment_failed: 'Payment failed',
  cancelled: 'Cancelled',
  paid: 'Paid',
  refund_required: 'Refund required',
  preparing: 'Preparing',
  ready: 'Ready',
  collected: 'Collected',
}

export const time = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
