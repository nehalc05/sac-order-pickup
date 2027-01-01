import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import AuthProvider from './auth/AuthProvider'
import { ApiError, fetchMe, listOperatorOrders, listProducts } from './api/client'

vi.mock('./api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api/client')>()
  return {
    ...actual,
    fetchMe: vi.fn(),
    listProducts: vi.fn(),
    listOperatorOrders: vi.fn(),
  }
})

const fetchMeMock = vi.mocked(fetchMe)
const listProductsMock = vi.mocked(listProducts)
const listOperatorOrdersMock = vi.mocked(listOperatorOrders)

beforeEach(() => {
  vi.clearAllMocks()
  fetchMeMock.mockRejectedValue(new ApiError('NOT_AUTHENTICATED', 'Not logged in.'))
  listProductsMock.mockResolvedValue({ items: [], page: 1, page_size: 20, total: 0 })
  listOperatorOrdersMock.mockResolvedValue({ items: [] })
})

const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  )

describe('app shell', () => {
  it('shows the student area at /', () => {
    open('/')
    expect(screen.getByRole('heading', { name: 'Products' })).toBeInTheDocument()
  })

  it('sends anonymous visitors from /operator to operator log in', async () => {
    open('/operator')
    expect(await screen.findByRole('heading', { name: 'Operator log in' })).toBeInTheDocument()
  })

  it('shows the operator queue for an authenticated operator', async () => {
    fetchMeMock.mockResolvedValue({
      user: { id: 1, full_name: 'Counter Operator', email: 'operator@example.com', role: 'operator' },
      csrf_token: 'opaque-token',
      must_change_password: false,
    })
    open('/operator')
    expect(await screen.findByRole('heading', { name: 'Order queue' })).toBeInTheDocument()
  })

  it('navigates between student login and create account pages', () => {
    open('/')
    fireEvent.click(screen.getByRole('link', { name: 'Log in' }))
    expect(screen.getByRole('heading', { name: 'Student log in' })).toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('link', { name: 'Create account' })[0])
    expect(screen.getByRole('heading', { name: 'Create account' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('link', { name: 'Already have an account? Log in' }))
    expect(screen.getByRole('heading', { name: 'Student log in' })).toBeInTheDocument()
  })

  it('switches between light and dark', () => {
    open('/')
    fireEvent.click(screen.getByRole('button', { name: 'Switch to dark theme' }))
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('shows the role-selection page and routes to each login page', () => {
    open('/welcome')
    expect(screen.getByRole('heading', { name: 'Welcome to SAC Order & Pickup' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('link', { name: 'Student Login' }))
    expect(screen.getByRole('heading', { name: 'Student log in' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('link', { name: 'Back to role selection' }))
    expect(screen.getByRole('heading', { name: 'Welcome to SAC Order & Pickup' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('link', { name: 'Operator Login' }))
    expect(screen.getByRole('heading', { name: 'Operator log in' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('link', { name: 'Back to role selection' }))
    expect(screen.getByRole('heading', { name: 'Welcome to SAC Order & Pickup' })).toBeInTheDocument()
  })
})
