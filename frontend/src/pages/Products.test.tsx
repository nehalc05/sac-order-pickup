import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AuthProvider from '../auth/AuthProvider'
import Products from './Products'
import { addCartItem, fetchMe, listProducts } from '../api/client'

vi.mock('../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/client')>()
  return {
    ...actual,
    fetchMe: vi.fn(),
    listProducts: vi.fn(),
    addCartItem: vi.fn(),
  }
})

const fetchMeMock = vi.mocked(fetchMe)
const listProductsMock = vi.mocked(listProducts)
const addCartItemMock = vi.mocked(addCartItem)

beforeEach(() => {
  vi.clearAllMocks()
  fetchMeMock.mockResolvedValue({
    user: { id: 3, full_name: '2021ucs1234', email: '2021ucs1234@mail.jiit.ac.in', role: 'student' },
    csrf_token: 'opaque-token',
    must_change_password: false,
  })
  listProductsMock.mockResolvedValue({
    items: [
      {
        id: 12,
        name: 'A4 Notebook',
        category: { id: 3, name: 'Notebooks' },
        price: '55.00',
        stock_quantity: 24,
        is_available: true,
      },
    ],
    page: 1,
    page_size: 20,
    total: 1,
  })
  addCartItemMock.mockResolvedValue({
    items: [
      {
        product_id: 12,
        name: 'A4 Notebook',
        unit_price: '55.00',
        quantity: 1,
        line_total: '55.00',
        stock_quantity: 24,
        is_available: true,
      },
    ],
    item_count: 1,
    total: '55.00',
  })
})

describe('Products', () => {
  it('lists products from the API and adds one to the cart with snake_case payload', async () => {
    render(
      <MemoryRouter>
        <AuthProvider>
          <Products />
        </AuthProvider>
      </MemoryRouter>,
    )

    expect(await screen.findByText('A4 Notebook')).toBeInTheDocument()
    expect(listProductsMock).toHaveBeenCalledWith({
      search: undefined,
      in_stock: undefined,
      page: 1,
      page_size: 20,
    })

    fireEvent.click(screen.getByRole('button', { name: 'Add to cart' }))
    await waitFor(() => expect(addCartItemMock).toHaveBeenCalledWith(12, 1))
    expect(await screen.findByRole('status')).toHaveTextContent('Added A4 Notebook')
  })
})
