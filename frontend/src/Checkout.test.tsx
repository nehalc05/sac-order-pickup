import { fireEvent, render, screen } from '@testing-library/react'
import { AxiosError, type AxiosResponse } from 'axios'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import * as authApi from './auth/authApi'
import AuthProvider from './auth/AuthProvider'
import * as cartApi from './cart/cartApi'
import CartProvider from './cart/CartProvider'
import * as checkoutApi from './checkout/checkoutApi'
import * as razorpay from './checkout/razorpay'
import * as printApi from './print/printApi'

vi.mock('./auth/authApi')
vi.mock('./cart/cartApi')
vi.mock('./checkout/checkoutApi')
vi.mock('./checkout/razorpay')
vi.mock('./print/printApi')

const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <CartProvider>
          <App />
        </CartProvider>
      </AuthProvider>
    </MemoryRouter>,
  )

const bill: checkoutApi.Checkout = {
  order: { id: 9, status: 'pending_payment', total: '126.00', reserved_until: '2099-01-01T00:00:00+00:00' },
  payment: { razorpay_order_id: 'order_test', currency: 'INR', key_id: 'rzp_test' },
}

const order: checkoutApi.Order = {
  id: 9,
  status: 'paid',
  items: [],
  print_jobs: [],
  total: '126.00',
  reserved_until: null,
  pickup_estimate: null,
  created_at: '2026-12-30T10:00:00+00:00',
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(authApi.getMe).mockResolvedValue({
    user: { id: 1, full_name: 'Test', email: 'test@mail.jiit.ac.in', role: 'student' },
    csrf_token: 'token',
  })
  vi.mocked(cartApi.getCart).mockResolvedValue({
    items: [{ product_id: 12, name: 'A4 Notebook', unit_price: '55.00', quantity: 2, line_total: '110.00', stock_quantity: 5, is_available: true }],
    item_count: 2,
    total: '110.00',
  })
  vi.mocked(printApi.getPrintJobs).mockResolvedValue({ items: [], total: '0.00' })
})

describe('print upload', () => {
  it('asks for a file before uploading', async () => {
    open('/upload')
    fireEvent.click(await screen.findByRole('button', { name: 'Upload PDF' }))
    expect(await screen.findByText('Choose a PDF.')).toBeInTheDocument()
    expect(printApi.uploadPrintJob).not.toHaveBeenCalled()
  })
})

describe('checkout', () => {
  it('shows the backend bill, then the status the backend reports after payment', async () => {
    vi.mocked(checkoutApi.startCheckout).mockResolvedValue(bill)
    vi.mocked(checkoutApi.getOrder).mockResolvedValue(order)
    vi.mocked(razorpay.openRazorpay).mockImplementation(async (_payment, handlers) => {
      handlers.onSuccess({ razorpay_order_id: 'order_test', razorpay_payment_id: 'pay_test', razorpay_signature: 'sig' })
    })
    open('/checkout')
    fireEvent.click(await screen.findByRole('button', { name: 'Get final bill' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Pay ₹126' }))
    expect(await screen.findByText('Paid. The shop has your order.')).toBeInTheDocument()
    expect(checkoutApi.verifyPayment).toHaveBeenCalledTimes(1)
  })

  it('lists what is short when the cart has changed', async () => {
    vi.mocked(checkoutApi.startCheckout).mockRejectedValue(
      new AxiosError('conflict', undefined, undefined, undefined, {
        status: 409,
        data: {
          error: {
            code: 'CONFLICT',
            message: 'Your cart has changed. Please review it.',
            details: [{ product_id: 12, name: 'A4 Notebook', requested: 2, available: 1 }],
          },
        },
      } as AxiosResponse),
    )
    open('/checkout')
    fireEvent.click(await screen.findByRole('button', { name: 'Get final bill' }))
    expect(await screen.findByText('A4 Notebook: you want 2, available 1')).toBeInTheDocument()
    expect(razorpay.openRazorpay).not.toHaveBeenCalled()
  })
})

describe('payment configuration errors', () => {
  it('shows a clear error when the checkout response has no Razorpay Key ID', async () => {
    vi.mocked(checkoutApi.startCheckout).mockResolvedValue({
      ...bill,
      payment: { ...bill.payment, key_id: '' },
    })
    open('/checkout')
    fireEvent.click(await screen.findByRole('button', { name: 'Get final bill' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Razorpay Key ID is missing')
    expect(screen.queryByRole('button', { name: /^Pay/ })).not.toBeInTheDocument()
    expect(razorpay.openRazorpay).not.toHaveBeenCalled()
  })
})
