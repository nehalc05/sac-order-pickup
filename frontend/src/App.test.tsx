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

  it('switches between light and dark', () => {
    open('/')
    fireEvent.click(screen.getByRole('button', { name: 'Switch to dark theme' }))
    expect(document.documentElement.dataset.theme).toBe('dark')
  })
})
