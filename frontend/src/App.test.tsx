import { fireEvent, render, screen } from '@testing-library/react'
import { AxiosError, type AxiosResponse } from 'axios'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import * as authApi from './auth/authApi'
import AuthProvider from './auth/AuthProvider'

vi.mock('./auth/authApi')

const apiError = (status: number, code: string, message: string) =>
  new AxiosError(message, undefined, undefined, undefined, {
    status,
    data: { error: { code, message, details: [] } },
  } as AxiosResponse)

const session = (role: authApi.User['role']): authApi.Session => ({
  user: { id: 1, full_name: 'Test User', email: 'test@example.com', role },
  csrf_token: 'token',
})

const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  )

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(authApi.getMe).mockRejectedValue(apiError(401, 'NOT_AUTHENTICATED', 'Not logged in.'))
})

describe('login and register', () => {
  it('validates the register form before calling the API', async () => {
    open('/register')
    press('Create account')
    expect(await screen.findByText('Enter at least 2 characters.')).toBeInTheDocument()
    expect(screen.getByText('Use at least 8 characters.')).toBeInTheDocument()
    expect(authApi.register).not.toHaveBeenCalled()
  })

  it('validates the login form', async () => {
    open('/login')
    press('Log in')
    expect(await screen.findByText('Enter your password.')).toBeInTheDocument()
    expect(authApi.login).not.toHaveBeenCalled()
  })

  it('shows a duplicate email next to the email field', async () => {
    vi.mocked(authApi.register).mockRejectedValue(apiError(409, 'CONFLICT', 'That email is already registered.'))
    open('/register')
    type('Full name', 'Test User')
    type('Email', 'test@example.com')
    type('Password', 'password123')
    press('Create account')
    expect(await screen.findByText('That email is already registered.')).toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true')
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

  it('lets an operator in', async () => {
    vi.mocked(authApi.getMe).mockResolvedValue(session('operator'))
    open('/operator')
    expect(await screen.findByRole('heading', { name: 'Order queue' })).toBeInTheDocument()
  })
})

describe('theme', () => {
  it('switches between light and dark', () => {
    open('/')
    press('Switch to dark theme')
    expect(document.documentElement.dataset.theme).toBe('dark')
  })
})
