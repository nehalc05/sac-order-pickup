import { render, screen } from '@testing-library/react'
import { AxiosError, type AxiosResponse } from 'axios'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import * as authApi from './auth/authApi'
import AuthProvider from './auth/AuthProvider'
import * as cartApi from './cart/cartApi'
import CartProvider from './cart/CartProvider'
import * as checkoutApi from './checkout/checkoutApi'

vi.mock('./auth/authApi')
vi.mock('./cart/cartApi')
vi.mock('./checkout/checkoutApi')

const open = () =>
  render(
    <MemoryRouter initialEntries={['/orders/current']}>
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
    user: { id: 1, full_name: 'Test', email: 'test@mail.jiit.ac.in', role: 'student' },
    csrf_token: 'token',
  })
  vi.mocked(cartApi.getCart).mockResolvedValue({ items: [], item_count: 0, total: '0.00' })
})

describe('current order', () => {
  it('says when the order is ready for pickup', async () => {
    vi.mocked(checkoutApi.getCurrentOrder).mockResolvedValue({
      id: 9,
      status: 'ready',
      items: [],
      print_jobs: [],
      total: '126.00',
      reserved_until: null,
      pickup_estimate: null,
      created_at: '2026-12-30T10:00:00+00:00',
    })
    open()
    expect(await screen.findByText('Ready for pickup.')).toBeInTheDocument()
  })

  it('says when there is no current order', async () => {
    vi.mocked(checkoutApi.getCurrentOrder).mockRejectedValue(
      new AxiosError('not found', undefined, undefined, undefined, {
        status: 404,
        data: { error: { code: 'NOT_FOUND', message: 'No current order.', details: [] } },
      } as AxiosResponse),
    )
    open()
    expect(await screen.findByText('You have no current order.')).toBeInTheDocument()
  })
})
