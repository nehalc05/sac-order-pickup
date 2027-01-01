import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, fetchMe, requestOtp, verifyOtp } from '../api/client'
import AuthProvider from '../auth/AuthProvider'
import StudentEntry from './StudentEntry'

vi.mock('../api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/client')>()
  return {
    ...actual,
    fetchMe: vi.fn(),
    requestOtp: vi.fn(),
    verifyOtp: vi.fn(),
  }
})

const fetchMeMock = vi.mocked(fetchMe)
const requestOtpMock = vi.mocked(requestOtp)
const verifyOtpMock = vi.mocked(verifyOtp)
const EMAIL = '2021ucs1234@mail.jiit.ac.in'

function openEntry(mode: 'login' | 'register') {
  return render(
    <MemoryRouter initialEntries={[`/${mode}`]}>
      <AuthProvider>
        <Routes>
          <Route path={`/${mode}`} element={<StudentEntry mode={mode} />} />
          <Route path="/" element={<div>Products</div>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  fetchMeMock.mockRejectedValue(new ApiError('NOT_AUTHENTICATED', 'Not logged in.'))
})

describe('StudentEntry', () => {
  it('requests an OTP then verifies the code and continues to the student area', async () => {
    requestOtpMock.mockResolvedValue({ status: 'sent' })
    verifyOtpMock.mockResolvedValue({
      user: { id: 3, full_name: '2021ucs1234', email: EMAIL, role: 'student' },
      csrf_token: 'opaque-token',
    })
    openEntry('login')

    fireEvent.change(screen.getByLabelText('College email'), { target: { value: EMAIL } })
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }))

    await waitFor(() => expect(requestOtpMock).toHaveBeenCalledWith(EMAIL))
    fireEvent.change(await screen.findByLabelText('Login code'), { target: { value: '482915' } })
    fireEvent.click(screen.getByRole('button', { name: 'Verify code' }))

    await waitFor(() => expect(verifyOtpMock).toHaveBeenCalledWith(EMAIL, '482915'))
    expect(await screen.findByText('Products')).toBeInTheDocument()
  })

  it('uses the same OTP flow from the create account page', async () => {
    requestOtpMock.mockResolvedValue({ status: 'sent' })
    openEntry('register')

    fireEvent.change(screen.getByLabelText('College email'), { target: { value: EMAIL } })
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }))

    await waitFor(() => expect(requestOtpMock).toHaveBeenCalledWith(EMAIL))
    expect(await screen.findByLabelText('Login code')).toBeInTheDocument()
  })

  it('shows API error message and validation details', async () => {
    requestOtpMock.mockRejectedValue(
      new ApiError('VALIDATION_ERROR', 'Use your college email.', [
        { field: 'email', message: 'Use your college email.' },
      ]),
    )
    openEntry('login')

    fireEvent.change(screen.getByLabelText('College email'), { target: { value: 'student@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Use your college email.')
  })
})
