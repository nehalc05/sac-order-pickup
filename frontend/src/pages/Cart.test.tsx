import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import AuthProvider from '../auth/AuthProvider'
import { ApiError, checkout, fetchMe, getCart, listPrintJobs } from '../api/client'
import { openRazorpayCheckout } from '../payments/razorpay'

vi.mock('../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/client')>()
  return {
    ...actual,
    fetchMe: vi.fn(),
    getCart: vi.fn(),
    listPrintJobs: vi.fn(),
    checkout: vi.fn(),
  }
})

vi.mock('../payments/razorpay', () => ({
  openRazorpayCheckout: vi.fn(),
}))

const fetchMeMock = vi.mocked(fetchMe)
const getCartMock = vi.mocked(getCart)
const listPrintJobsMock = vi.mocked(listPrintJobs)
const checkoutMock = vi.mocked(checkout)
const openRazorpayCheckoutMock = vi.mocked(openRazorpayCheckout)

const CART = {
  items: [
    {
      product_id: 12,
      name: 'A4 Notebook',
      unit_price: '55.00',
      quantity: 2,
      line_total: '110.00',
      stock_quantity: 24,
      is_available: true,
    },
  ],
  item_count: 2,
  total: '110.00',
}

function openCart() {
  return render(
    <MemoryRouter initialEntries={['/cart']}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  fetchMeMock.mockResolvedValue({
    user: { id: 3, full_name: '2021ucs1234', email: '2021ucs1234@mail.jiit.ac.in', role: 'student' },
    csrf_token: 'opaque-token',
    must_change_password: false,
  })
  getCartMock.mockResolvedValue(CART)
  listPrintJobsMock.mockResolvedValue({
    items: [
      {
        id: 5,
        original_filename: 'notes.pdf',
        page_count: 3,
        copies: 2,
        colour: false,
        unit_rate: '2.00',
        charge: '12.00',
        created_at: '2026-12-30T10:00:00+00:00',
      },
    ],
    total: '12.00',
  })
})

describe('Cart checkout', () => {
  it('shows backend conflict details and reloads the cart when stock changed', async () => {
    checkoutMock.mockRejectedValue(
      new ApiError('CONFLICT', 'Your cart has changed. Please review it.', [
        { product_id: 12, name: 'A4 Notebook', requested: 2, available: 1 },
      ]),
    )
    openCart()

    expect(await screen.findByText('A4 Notebook')).toBeInTheDocument()
    await waitFor(() => expect(getCartMock).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('button', { name: 'Checkout' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Your cart has changed. Please review it.')
    expect(alert).toHaveTextContent('A4 Notebook: requested 2, available 1')
    await waitFor(() => expect(getCartMock).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('button', { name: /Pay now with Razorpay/ })).not.toBeInTheDocument()
  })

  it('shows the stock hold countdown and payment action after checkout succeeds', async () => {
    const reservedUntil = new Date(Date.now() + 10 * 60 * 1000).toISOString()
    checkoutMock.mockResolvedValue({
      order: { id: 9, status: 'pending_payment', total: '122.00', reserved_until: reservedUntil },
      payment: { razorpay_order_id: 'order_TEST', currency: 'INR', key_id: 'rzp_test_KEY' },
    })
    openCart()

    expect(await screen.findByText('A4 Notebook')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Checkout' }))

    expect(await screen.findByRole('heading', { name: 'Complete payment' })).toBeInTheDocument()
    expect(screen.getByText(/Stock is held for you for/)).toBeInTheDocument()
    const payButton = screen.getByRole('button', { name: 'Pay now with Razorpay' })
    expect(payButton).toBeInTheDocument()
    expect(checkoutMock).toHaveBeenCalledTimes(1)

    fireEvent.click(payButton)
    await waitFor(() => expect(openRazorpayCheckoutMock).toHaveBeenCalledTimes(1))
    const options = openRazorpayCheckoutMock.mock.calls[0][0]
    expect(options.key).toBe('rzp_test_KEY')
    expect(options.order_id).toBe('order_TEST')
    expect(options.currency).toBe('INR')
    expect(options).not.toHaveProperty('key_id')
  })

  it('shows a clear error and no payment action when the checkout response has no Key ID', async () => {
    const reservedUntil = new Date(Date.now() + 10 * 60 * 1000).toISOString()
    checkoutMock.mockResolvedValue({
      order: { id: 9, status: 'pending_payment', total: '122.00', reserved_until: reservedUntil },
      payment: { razorpay_order_id: 'order_TEST', currency: 'INR', key_id: '' },
    })
    openCart()

    expect(await screen.findByText('A4 Notebook')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Checkout' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Razorpay Key ID is missing')
    expect(screen.queryByRole('button', { name: 'Pay now with Razorpay' })).not.toBeInTheDocument()
    expect(openRazorpayCheckoutMock).not.toHaveBeenCalled()
  })
})
