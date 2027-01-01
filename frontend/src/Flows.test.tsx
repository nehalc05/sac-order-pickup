import { act, fireEvent, render, screen } from '@testing-library/react'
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
import * as ordersApi from './operator/ordersApi'
import * as stockApi from './operator/stockApi'
import * as printApi from './print/printApi'
import * as productsApi from './products/productsApi'

vi.mock('./auth/authApi')
vi.mock('./cart/cartApi')
vi.mock('./checkout/checkoutApi')
vi.mock('./checkout/razorpay')
vi.mock('./operator/ordersApi')
vi.mock('./operator/stockApi')
vi.mock('./print/printApi')
vi.mock('./products/productsApi')

const apiError = (status: number, code: string, message: string, details: unknown[] = []) =>
  new AxiosError(message, undefined, undefined, undefined, {
    status,
    data: { error: { code, message, details } },
  } as AxiosResponse)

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

const as = (role: authApi.User['role']) =>
  vi.mocked(authApi.getMe).mockResolvedValue({
    user: { id: 1, full_name: 'Test', email: 'test@mail.jiit.ac.in', role },
    csrf_token: 'token',
  })

const click = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }))
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })

const bill: checkoutApi.Checkout = {
  order: { id: 9, status: 'pending_payment', total: '110.00', reserved_until: '2099-01-01T00:00:00+00:00' },
  payment: { razorpay_order_id: 'order_test', currency: 'INR', key_id: 'rzp_test' },
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(authApi.getMe).mockRejectedValue(apiError(401, 'NOT_AUTHENTICATED', 'Not logged in.'))
  vi.mocked(cartApi.getCart).mockResolvedValue({
    items: [{ product_id: 12, name: 'A4 Notebook', unit_price: '55.00', quantity: 2, line_total: '110.00', stock_quantity: 5, is_available: true }],
    item_count: 2,
    total: '110.00',
  })
  vi.mocked(printApi.getPrintJobs).mockResolvedValue({ items: [], total: '0.00' })
  vi.mocked(stockApi.getInventory).mockResolvedValue({ items: [], low_stock_count: 0 })
  vi.mocked(stockApi.getTodaysSales).mockResolvedValue([])
})

describe('form validation', () => {
  it('rejects a short login code', async () => {
    open('/login')
    await screen.findByLabelText('College email')
    type('College email', 'test@mail.jiit.ac.in')
    await click('Send code')
    await screen.findByLabelText('Code')
    type('Code', '123')
    await click('Log in')
    expect(await screen.findByText('Enter the 6-digit code.')).toBeInTheDocument()
    expect(authApi.verifyOtp).not.toHaveBeenCalled()
  })

  it('asks the operator for an email and password', async () => {
    open('/operator/login')
    await click('Log in')
    expect(await screen.findByText('Enter your password.')).toBeInTheDocument()
    expect(screen.getByText('Enter a valid email address.')).toBeInTheDocument()
    expect(authApi.login).not.toHaveBeenCalled()
  })

  it('only uploads PDF files', async () => {
    as('student')
    open('/upload')
    const input = await screen.findByLabelText('PDF file')
    fireEvent.change(input, { target: { files: [new File(['x'], 'notes.txt', { type: 'text/plain' })] } })
    await click('Upload PDF')
    expect(await screen.findByText('Only PDF files can be printed.')).toBeInTheDocument()
    expect(printApi.uploadPrintJob).not.toHaveBeenCalled()
  })
})

describe('cart', () => {
  it('shows the server message when a quantity change is refused', async () => {
    as('student')
    vi.mocked(cartApi.updateItem).mockRejectedValue(apiError(409, 'CONFLICT', 'Only 2 in stock.'))
    open('/cart')
    await click('Increase A4 Notebook')
    expect(await screen.findByRole('alert')).toHaveTextContent('Only 2 in stock.')
    expect(screen.getByTestId('cart-total')).toHaveTextContent('₹110')
  })
})

describe('checkout states', () => {
  beforeEach(() => {
    as('student')
    vi.mocked(checkoutApi.startCheckout).mockResolvedValue(bill)
  })

  const payWith = async (outcome: 'fail' | 'close') => {
    vi.mocked(razorpay.openRazorpay).mockImplementation(async (_payment, handlers) => {
      act(() => (outcome === 'fail' ? handlers.onFailed() : handlers.onClosed()))
    })
    open('/checkout')
    await click('Get final bill')
    await click('Pay ₹110')
  }

  it('shows that the bill is loading', async () => {
    vi.mocked(checkoutApi.startCheckout).mockReturnValue(new Promise(() => {}))
    open('/checkout')
    await click('Get final bill')
    expect(screen.getByRole('button', { name: 'Getting your bill…' })).toBeDisabled()
  })

  it('needs a new bill after a failed payment', async () => {
    await payWith('fail')
    expect(await screen.findByRole('alert')).toHaveTextContent('Payment failed.')
    expect(screen.getByRole('button', { name: 'Get final bill' })).toBeInTheDocument()
  })

  it('lets the student retry after closing the payment window', async () => {
    await payWith('close')
    expect(await screen.findByRole('alert')).toHaveTextContent('Payment cancelled.')
    expect(screen.getByRole('button', { name: 'Pay ₹110' })).toBeEnabled()
  })

  it('says when the payment window can’t open', async () => {
    vi.mocked(razorpay.openRazorpay).mockRejectedValue(new Error('offline'))
    open('/checkout')
    await click('Get final bill')
    await click('Pay ₹110')
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t open the payment window.')
  })

  it('offers a new bill once the hold has ended', async () => {
    vi.mocked(checkoutApi.startCheckout).mockResolvedValue({
      ...bill,
      order: { ...bill.order, reserved_until: '2000-01-01T00:00:00+00:00' },
    })
    open('/checkout')
    await click('Get final bill')
    expect(await screen.findByText('The hold on your items has ended.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Pay ₹110' })).not.toBeInTheDocument()
  })
})

describe('operator', () => {
  const order = (status: ordersApi.OperatorOrder['status']): ordersApi.OperatorOrder => ({
    id: 9,
    status,
    student: '2021ucs1234',
    items: [],
    print_jobs: [],
    total: '110.00',
    reserved_until: null,
    pickup_estimate: null,
    created_at: '2026-12-30T10:00:00+00:00',
  })

  beforeEach(() => as('operator'))

  it.each([
    ['preparing', 'Mark ready', 'ready'],
    ['ready', 'Mark collected', 'collected'],
  ] as const)('moves a %s order with “%s”', async (from, button, to) => {
    vi.mocked(ordersApi.getOperatorOrder).mockResolvedValueOnce(order(from)).mockResolvedValue(order(to))
    vi.mocked(ordersApi.setOrderStatus).mockResolvedValue(order(to))
    open('/operator/orders/9')
    await click(button)
    await vi.waitFor(() => expect(screen.queryByRole('button', { name: button })).not.toBeInTheDocument())
    expect(ordersApi.setOrderStatus).toHaveBeenCalledWith(9, to)
  })

  it('keeps the sale and shows what is available when stock is short', async () => {
    vi.mocked(productsApi.getProducts).mockResolvedValue({
      items: [{ id: 12, name: 'A4 Notebook', category: { id: 3, name: 'Notebooks' }, price: '55.00', stock_quantity: 3, is_available: true }],
      page: 1,
      page_size: 100,
      total: 1,
    })
    vi.mocked(stockApi.createSale).mockRejectedValue(
      apiError(409, 'CONFLICT', 'Not enough stock.', [{ product_id: 12, available: 0 }]),
    )
    open('/operator/counter-sale')
    await click('Add A4 Notebook')
    fireEvent.click(screen.getByLabelText('UPI'))
    await click('Record sale')
    expect(await screen.findByRole('alert')).toHaveTextContent('Not enough stock. A4 Notebook: 0 available.')
    expect(screen.getByTestId('sale-total')).toHaveTextContent('₹55')
  })
})
