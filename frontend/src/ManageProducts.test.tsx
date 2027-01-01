import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import * as authApi from './auth/authApi'
import AuthProvider from './auth/AuthProvider'
import CartProvider from './cart/CartProvider'
import * as adminApi from './operator/productAdminApi'
import * as stockApi from './operator/stockApi'

vi.mock('./auth/authApi')
vi.mock('./operator/productAdminApi')
vi.mock('./operator/stockApi')

const open = () =>
  render(
    <MemoryRouter initialEntries={['/operator/products']}>
      <AuthProvider>
        <CartProvider>
          <App />
        </CartProvider>
      </AuthProvider>
    </MemoryRouter>,
  )

const notebook: adminApi.AdminProduct = {
  id: 12,
  name: 'A4 Notebook',
  category: { id: 3, name: 'Notebooks' },
  price: '55.00',
  stock_quantity: 24,
  is_active: true,
  low_stock: false,
}

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(authApi.getMe).mockResolvedValue({
    user: { id: 2, full_name: 'Operator', email: 'op@example.com', role: 'operator' },
    csrf_token: 'token',
  })
  vi.mocked(stockApi.getInventory).mockResolvedValue({ items: [], low_stock_count: 0 })
  vi.mocked(adminApi.getAdminProducts).mockResolvedValue({ items: [notebook], page: 1, page_size: 20, total: 1 })
})

describe('product management', () => {
  it('adds a product with a two-decimal price', async () => {
    vi.mocked(adminApi.createProduct).mockResolvedValue({ ...notebook, id: 13, name: 'A5 Notebook' })
    open()
    await screen.findByText('A4 Notebook')
    fireEvent.click(screen.getByRole('button', { name: 'New product' }))
    type('Name', 'A5 Notebook')
    type('Category', '3')
    type('Price in rupees', '40')
    fireEvent.click(screen.getByRole('button', { name: 'Add product' }))
    expect(await screen.findByText('Added A5 Notebook. It has no stock yet; add it in Inventory.')).toBeInTheDocument()
    expect(adminApi.createProduct).toHaveBeenCalledWith({
      name: 'A5 Notebook',
      description: '',
      category_id: 3,
      price: '40.00',
      is_active: true,
    })
  })

  it('records starting stock as a restock', async () => {
    vi.mocked(adminApi.createProduct).mockResolvedValue({ ...notebook, id: 13, name: 'Eraser' })
    open()
    await screen.findByText('A4 Notebook')
    fireEvent.click(screen.getByRole('button', { name: 'New product' }))
    type('Name', 'Eraser')
    type('Category', '3')
    type('Price in rupees', '5')
    type('Starting stock (optional)', '20')
    fireEvent.click(screen.getByRole('button', { name: 'Add product' }))
    expect(await screen.findByText('Added Eraser with stock 20.')).toBeInTheDocument()
    expect(stockApi.adjustStock).toHaveBeenCalledWith({ product_id: 13, change: 20, reason: 'restock' })
  })

  it('does not add the product twice when saving stock fails', async () => {
    vi.mocked(adminApi.createProduct).mockResolvedValue({ ...notebook, id: 13, name: 'Eraser' })
    vi.mocked(stockApi.adjustStock).mockRejectedValue(new Error('offline'))
    open()
    await screen.findByText('A4 Notebook')
    fireEvent.click(screen.getByRole('button', { name: 'New product' }))
    type('Name', 'Eraser')
    type('Category', '3')
    type('Price in rupees', '5')
    type('Starting stock (optional)', '20')
    fireEvent.click(screen.getByRole('button', { name: 'Add product' }))
    expect(await screen.findByText(/its stock wasn’t saved/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add product' })).not.toBeInTheDocument()
    expect(adminApi.createProduct).toHaveBeenCalledTimes(1)
  })

  it('takes a product off sale', async () => {
    vi.mocked(adminApi.updateProduct).mockResolvedValue({ ...notebook, is_active: false })
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Deactivate A4 Notebook' }))
    expect(await screen.findByText('A4 Notebook is no longer on sale.')).toBeInTheDocument()
    expect(adminApi.updateProduct).toHaveBeenCalledWith(12, { is_active: false })
  })
})
