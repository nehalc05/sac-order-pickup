import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import * as authApi from './auth/authApi'
import AuthProvider from './auth/AuthProvider'
import CartProvider from './cart/CartProvider'
import * as stockApi from './operator/stockApi'

vi.mock('./auth/authApi')
vi.mock('./operator/stockApi')

const open = () =>
  render(
    <MemoryRouter initialEntries={['/operator/sales']}>
      <AuthProvider>
        <CartProvider>
          <App />
        </CartProvider>
      </AuthProvider>
    </MemoryRouter>,
  )

const sale = (id: number, payment_method: 'cash' | 'upi', quantity: number): stockApi.CounterSale => ({
  id,
  payment_method,
  total: `${15 * quantity}.00`,
  items: [{ product_id: 5, name: 'Gel Pen', unit_price: '15.00', quantity, line_total: `${15 * quantity}.00` }],
  created_at: '2026-12-31T10:30:00+00:00',
})

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(authApi.getMe).mockResolvedValue({
    user: { id: 2, full_name: 'Operator', email: 'op@example.com', role: 'operator' },
    csrf_token: 'token',
  })
  vi.mocked(stockApi.getInventory).mockResolvedValue({ items: [], low_stock_count: 0 })
})

describe('sales', () => {
  it('includes online orders alongside counter sales', async () => {
    vi.mocked(stockApi.getSalesReport).mockResolvedValue({
      counter_sales: [sale(1, 'cash', 2), sale(2, 'upi', 3)],
      online_orders: [{
        ...sale(3, 'upi', 1),
        source: 'online',
      }],
    })
    open()
    expect(await screen.findByTestId('sales-total')).toHaveTextContent('₹90')
    expect(screen.getByTestId('sales-counter')).toHaveTextContent('₹75')
    expect(screen.getByTestId('sales-online')).toHaveTextContent('₹15')
    expect(screen.getByTestId('sales-cash')).toHaveTextContent('₹30')
    expect(screen.getByTestId('sales-upi')).toHaveTextContent('₹45')
    expect(screen.getByText('Gel Pen, sold 6')).toBeInTheDocument()
  })

  it('loads the chosen day', async () => {
    vi.mocked(stockApi.getSalesReport).mockResolvedValue({ counter_sales: [], online_orders: [] })
    open()
    await screen.findByText('No sales on this day.')
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-31' } })
    await vi.waitFor(() => expect(stockApi.getSalesReport).toHaveBeenLastCalledWith('2026-12-31'))
  })
})
