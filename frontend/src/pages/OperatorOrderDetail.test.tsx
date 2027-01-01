import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import AuthProvider from '../auth/AuthProvider'
import { changeOrderStatus, fetchMe, getOperatorOrder } from '../api/client'

vi.mock('../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/client')>()
  return {
    ...actual,
    fetchMe: vi.fn(),
    getOperatorOrder: vi.fn(),
    changeOrderStatus: vi.fn(),
  }
})

const fetchMeMock = vi.mocked(fetchMe)
const getOperatorOrderMock = vi.mocked(getOperatorOrder)
const changeOrderStatusMock = vi.mocked(changeOrderStatus)

const BASE_ORDER = {
  id: 9,
  status: 'paid',
  student: '2021ucs1234',
  items: [
    {
      product_id: 12,
      name: 'A4 Notebook',
      unit_price: '55.00',
      quantity: 2,
      line_total: '110.00',
    },
  ],
  print_jobs: [
    {
      id: 5,
      original_filename: 'notes.pdf',
      copies: 2,
      colour: false,
      charge: '16.00',
      file_url: '/api/print-jobs/5/file',
    },
  ],
  total: '126.00',
  reserved_until: null,
  pickup_estimate: '2026-12-31T10:15:00+00:00',
  created_at: '2026-12-31T10:00:00+00:00',
}

beforeEach(() => {
  vi.clearAllMocks()
  fetchMeMock.mockResolvedValue({
    user: { id: 1, full_name: 'Counter Operator', email: 'operator@example.com', role: 'operator' },
    csrf_token: 'opaque-token',
    must_change_password: false,
  })
  getOperatorOrderMock.mockResolvedValue(BASE_ORDER)
  changeOrderStatusMock.mockResolvedValue({ ...BASE_ORDER, status: 'preparing' })
})

describe('OperatorOrderDetail', () => {
  it('shows order, print file link, and transitions to preparing', async () => {
    render(
      <MemoryRouter initialEntries={['/operator/orders/9']}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </MemoryRouter>,
    )

    expect(await screen.findByRole('heading', { name: 'Order details' })).toBeInTheDocument()
    expect(await screen.findByText('A4 Notebook × 2 (₹55.00 each)')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open PDF' })).toHaveAttribute('href', '/api/print-jobs/5/file')

    fireEvent.click(screen.getByRole('button', { name: 'Start preparing' }))
    await waitFor(() => expect(changeOrderStatusMock).toHaveBeenCalledWith(9, 'preparing'))
    expect(await screen.findByRole('status')).toHaveTextContent('Order marked preparing.')
  })
})
