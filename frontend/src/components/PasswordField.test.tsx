import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import PasswordField from './PasswordField'

describe('PasswordField', () => {
  it('toggles the password between hidden and visible', () => {
    render(<PasswordField id="password" label="Password" autoComplete="current-password" />)
    const input = screen.getByLabelText('Password')

    expect(input).toHaveAttribute('type', 'password')
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }))
    expect(input).toHaveAttribute('type', 'text')
    fireEvent.click(screen.getByRole('button', { name: 'Hide password' }))
    expect(input).toHaveAttribute('type', 'password')
  })
})
