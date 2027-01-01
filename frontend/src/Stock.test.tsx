import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import * as authApi from './auth/authApi'
import AuthProvider from './auth/AuthProvider'
import CartProvider from './cart/CartProvider'
import * as stockApi from './operator/stockApi'
import * as productsApi from './products/productsApi'

vi.mock('./auth/authApi')
vi.mock('./operator/stockApi')
vi.mock('./products/productsApi')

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

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(authApi.getMe).mockResolvedValue({
    user: { id: 2, full_name: 'Operator', email: 'op@example.com', role: 'operator' },
    csrf_token: 'token',
  })
  vi.mocked(stockApi.getInventory).mockResolvedValue({
    items: [{ product_id: 12, name: 'A4 Notebook', stock_quantity: 3, low_stock: true }],
    low_stock_count: 1,
  })
  vi.mocked(stockApi.getTodaysSales).mockResolvedValue([])
  vi.mocked(productsApi.getProducts).mockResolvedValue({
    items: [{ id: 12, name: 'A4 Notebook', category: { id: 3, name: 'Notebooks' }, price: '55.00', stock_quantity: 3, is_available: true }],
    page: 1,
    page_size: 100,
    total: 1,
  })
})

describe('counter sale', () => {
  it('totals the sale and records it with the payment method', async () => {
    vi.mocked(stockApi.createSale).mockResolvedValue({
      id: 4, payment_method: 'cash', total: '110.00', items: [], created_at: '2026-12-31T10:30:00+00:00',
    })
    open('/operator/counter-sale')
    const add = await screen.findByRole('button', { name: 'Add A4 Notebook' })
    fireEvent.click(add)
    fireEvent.click(add)
    expect(screen.getByTestId('sale-total')).toHaveTextContent('₹110')
    fireEvent.click(screen.getByLabelText('Cash'))
    fireEvent.click(screen.getByRole('button', { name: 'Record sale' }))
    expect(await screen.findByText('Sale recorded: ₹110.')).toBeInTheDocument()
    expect(stockApi.createSale).toHaveBeenCalledWith('cash', [{ product_id: 12, quantity: 2 }])
  })
})

describe('inventory', () => {
  it('flags low stock', async () => {
    open('/operator/inventory')
    expect(await screen.findByText('Low stock')).toBeInTheDocument()
    expect(screen.getByLabelText('1 low on stock')).toBeInTheDocument()
  })
})
