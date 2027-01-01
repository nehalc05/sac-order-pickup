import { fireEvent, render, screen } from '@testing-library/react'
import { AxiosError, type AxiosResponse } from 'axios'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import * as cartApi from './cart/cartApi'
import CartProvider from './cart/CartProvider'
import * as productsApi from './products/productsApi'
import * as authApi from './auth/authApi'
import AuthProvider from './auth/AuthProvider'

vi.mock('./auth/authApi')
vi.mock('./cart/cartApi')
vi.mock('./products/productsApi')

const apiError = (status: number, code: string, message: string) =>
  new AxiosError(message, undefined, undefined, undefined, {
    status,
    data: { error: { code, message, details: [] } },
  } as AxiosResponse)

const session = (role: authApi.User['role']): authApi.Session => ({
  user: { id: 1, full_name: 'Test User', email: 'test@example.com', role },
  csrf_token: 'token',
})

const notebook: productsApi.Product = {
  id: 12,
  name: 'A4 Notebook',
  category: { id: 3, name: 'Notebooks' },
  price: '55.00',
  stock_quantity: 2,
  is_available: true,
}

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

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(cartApi.getCart).mockResolvedValue({ items: [], item_count: 0, total: '0.00' })
  localStorage.clear()
  vi.mocked(productsApi.getProducts).mockResolvedValue({ items: [notebook], page: 1, page_size: 20, total: 1 })
  vi.mocked(authApi.getMe).mockRejectedValue(apiError(401, 'NOT_AUTHENTICATED', 'Not logged in.'))
})

describe('login', () => {
  it('only accepts college emails', async () => {
    open('/login')
    type('College email', 'someone@example.com')
    press('Send code')
    expect(await screen.findByText('Use your @mail.jiit.ac.in email.')).toBeInTheDocument()
    expect(authApi.requestOtp).not.toHaveBeenCalled()
  })

  it('logs a student in with a code', async () => {
    vi.mocked(authApi.verifyOtp).mockResolvedValue(session('student'))
    open('/login')
    type('College email', 'Test@mail.jiit.ac.in')
    press('Send code')
    await screen.findByLabelText('Code')
    type('Code', '123456')
    press('Log in')
    expect(await screen.findByRole('heading', { name: 'Products' })).toBeInTheDocument()
    expect(authApi.verifyOtp).toHaveBeenCalledWith({ email: 'test@mail.jiit.ac.in', code: '123456' })
  })

  it('shows the server message for a wrong code', async () => {
    vi.mocked(authApi.verifyOtp).mockRejectedValue(apiError(401, 'NOT_AUTHENTICATED', 'Invalid or expired code.'))
    open('/login')
    type('College email', 'test@mail.jiit.ac.in')
    press('Send code')
    await screen.findByLabelText('Code')
    type('Code', '000000')
    press('Log in')
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid or expired code.')
  })
})

describe('route protection', () => {
  it('sends a logged-out visitor to the operator login', async () => {
    open('/operator')
    expect(await screen.findByRole('heading', { name: 'Operator log in' })).toBeInTheDocument()
  })

  it('keeps students out of operator pages', async () => {
    vi.mocked(authApi.getMe).mockResolvedValue(session('student'))
    open('/operator/sales')
    expect(await screen.findByText('Your account can’t open this page.')).toBeInTheDocument()
  })

  it('makes a new operator change their password first', async () => {
    vi.mocked(authApi.getMe).mockResolvedValue({ ...session('operator'), must_change_password: true })
    open('/operator/sales')
    expect(await screen.findByRole('heading', { name: 'Change password' })).toBeInTheDocument()
  })

  it('lets an operator in', async () => {
    vi.mocked(authApi.getMe).mockResolvedValue(session('operator'))
    open('/operator')
    expect(await screen.findByRole('heading', { name: 'Order queue' })).toBeInTheDocument()
  })
})

describe('theme', () => {
  it('switches between light and dark', () => {
    open('/shop')
    press('Switch to dark theme')
    expect(document.documentElement.dataset.theme).toBe('dark')
  })
})

describe('products and cart', () => {
  it('adds a product and shows the totals from the server', async () => {
    const cartOf = (quantity: number): cartApi.CartData => ({
      items: quantity
        ? [{ product_id: 12, name: 'A4 Notebook', unit_price: '55.00', quantity, line_total: `${55 * quantity}.00`, stock_quantity: 2, is_available: true }]
        : [],
      item_count: quantity,
      total: `${55 * quantity}.00`,
    })
    vi.mocked(authApi.getMe).mockResolvedValue(session('student'))
    vi.mocked(cartApi.getCart).mockResolvedValue(cartOf(0))
    vi.mocked(cartApi.addItem).mockResolvedValue(cartOf(1))
    vi.mocked(cartApi.updateItem).mockResolvedValue(cartOf(2))
    vi.mocked(cartApi.removeItem).mockResolvedValue(cartOf(0))

    open('/shop')
    fireEvent.click(await screen.findByRole('button', { name: 'Add to cart: A4 Notebook' }))
    await screen.findByText('1 in cart')
    fireEvent.click(screen.getByRole('link', { name: 'Cart' }))
    expect(screen.getByTestId('cart-total')).toHaveTextContent('₹55')
    press('Increase A4 Notebook')
    expect(await screen.findByText('₹110', { selector: '[data-testid="cart-total"]' })).toBeInTheDocument()
    expect(cartApi.updateItem).toHaveBeenCalledWith(12, 2)
    press('Remove A4 Notebook')
    expect(await screen.findByText('Your cart is empty.')).toBeInTheDocument()
  })

  it('asks a logged-out visitor to log in before adding', async () => {
    open('/shop')
    expect(await screen.findByRole('link', { name: 'Log in to add' })).toBeInTheDocument()
    expect(cartApi.addItem).not.toHaveBeenCalled()
  })

  it('shows an error with a retry button when products fail to load', async () => {
    vi.mocked(productsApi.getProducts).mockRejectedValue(apiError(500, 'INTERNAL_ERROR', 'Something went wrong.'))
    open('/shop')
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong.')
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })
})

describe('welcome and role selection', () => {
  it('starts at the welcome page and offers student and operator login', async () => {
    open('/')
    expect(screen.getByRole('heading', { name: 'Welcome to SAC Order & Pickup' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('link', { name: 'Student Login' }))
    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('link', { name: 'Create account' }))
    expect(await screen.findByRole('heading', { name: 'Create account' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('link', { name: 'Back to role selection' }))
    expect(await screen.findByRole('heading', { name: 'Welcome to SAC Order & Pickup' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('link', { name: 'Operator Login' }))
    expect(await screen.findByRole('heading', { name: 'Operator log in' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('link', { name: 'Back to role selection' }))
    expect(await screen.findByRole('heading', { name: 'Welcome to SAC Order & Pickup' })).toBeInTheDocument()
  })
})
