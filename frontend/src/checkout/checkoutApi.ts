import { api } from '../api/client'

export type OrderStatus =
  | 'pending_payment'
  | 'payment_failed'
  | 'cancelled'
  | 'paid'
  | 'refund_required'
  | 'preparing'
  | 'ready'
  | 'collected'

export type Checkout = {
  order: { id: number; status: OrderStatus; total: string; reserved_until: string }
  payment: { razorpay_order_id: string; currency: string; key_id: string }
}

export type Order = {
  id: number
  status: OrderStatus
  items: { product_id: number; name: string; unit_price: string; quantity: number; line_total: string }[]
  print_jobs: { id: number; original_filename: string; copies: number; colour: boolean; charge: string }[]
  total: string
  reserved_until: string | null
  pickup_estimate: string | null
  created_at: string
}

export type PaymentResult = {
  razorpay_order_id: string
  razorpay_payment_id: string
  razorpay_signature: string
}

export const startCheckout = async () => (await api.post<Checkout>('/checkout', {})).data
export const verifyPayment = async (result: PaymentResult) => {
  await api.post('/payments/verify', result)
}
export const getOrder = async (id: number) => (await api.get<Order>(`/orders/${id}`)).data
export const getCurrentOrder = async () => (await api.get<Order>('/orders/current')).data
