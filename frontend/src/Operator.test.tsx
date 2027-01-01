import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import * as authApi from './auth/authApi'
import AuthProvider from './auth/AuthProvider'
import CartProvider from './cart/CartProvider'
import * as ordersApi from './operator/ordersApi'

vi.mock('./auth/authApi')
vi.mock('./operator/ordersApi')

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

const order: ordersApi.OperatorOrder = {
  id: 9,
  status: 'paid',
  student: '2021ucs1234',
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
    user: { id: 2, full_name: 'Operator', email: 'op@example.com', role: 'operator' },
    csrf_token: 'token',
  })
})

describe('operator orders', () => {
  it('lists the queue', async () => {
    vi.mocked(ordersApi.getQueue).mockResolvedValue({
      items: [{ id: 9, status: 'paid', student: '2021ucs1234', total: '126.00', item_count: 3, has_print_jobs: true, paid_at: null, pickup_estimate: null }],
    })
    open('/operator')
    expect(await screen.findByText('Order 9, 2021ucs1234')).toBeInTheDocument()
  })

  it('moves an order to preparing', async () => {
    const preparing: ordersApi.OperatorOrder = { ...order, status: 'preparing' }
    vi.mocked(ordersApi.getOperatorOrder).mockResolvedValueOnce(order).mockResolvedValue(preparing)
    vi.mocked(ordersApi.setOrderStatus).mockResolvedValue(preparing)
    open('/operator/orders/9')
    fireEvent.click(await screen.findByRole('button', { name: 'Start preparing' }))
    expect(await screen.findByRole('button', { name: 'Mark ready' })).toBeInTheDocument()
    expect(ordersApi.setOrderStatus).toHaveBeenCalledWith(9, 'preparing')
  })
})
