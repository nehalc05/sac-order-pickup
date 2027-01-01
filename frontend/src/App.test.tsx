import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import App from './App'

const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )

describe('app shell', () => {
  it('shows the student area at /', () => {
    open('/')
    expect(screen.getByRole('heading', { name: 'Products' })).toBeInTheDocument()
  })

  it('shows the operator area at /operator', () => {
    open('/operator')
    expect(screen.getByRole('heading', { name: 'Order queue' })).toBeInTheDocument()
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
})
