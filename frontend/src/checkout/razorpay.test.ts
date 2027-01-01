import { afterEach, describe, expect, it, vi } from 'vitest'
import { openRazorpay } from './razorpay'

class FakeRazorpay {
  static lastOptions: Record<string, unknown> | null = null
  static lastInstance: FakeRazorpay | null = null
  open = vi.fn()
  on = vi.fn()

  constructor(options: Record<string, unknown>) {
    FakeRazorpay.lastOptions = options
    FakeRazorpay.lastInstance = this
  }
}

afterEach(() => {
  delete window.Razorpay
  FakeRazorpay.lastOptions = null
  FakeRazorpay.lastInstance = null
})

describe('openRazorpay', () => {
  it('maps the backend key_id to the Razorpay Checkout key option', async () => {
    window.Razorpay = FakeRazorpay as unknown as NonNullable<Window['Razorpay']>
    const handlers = {
      onSuccess: vi.fn(),
      onFailed: vi.fn(),
      onClosed: vi.fn(),
    }

    await openRazorpay(
      { razorpay_order_id: 'order_test', currency: 'INR', key_id: 'rzp_test_key' },
      handlers,
    )

    expect(FakeRazorpay.lastOptions).toMatchObject({
      key: 'rzp_test_key',
      order_id: 'order_test',
      retry: { enabled: false },
    })
    expect(FakeRazorpay.lastOptions).not.toHaveProperty('key_id')
    expect(FakeRazorpay.lastInstance?.on).toHaveBeenCalledWith('payment.failed', handlers.onFailed)
    expect(FakeRazorpay.lastInstance?.open).toHaveBeenCalledTimes(1)
  })

  it('rejects with a clear error before opening Checkout when the Key ID is missing', async () => {
    window.Razorpay = FakeRazorpay as unknown as NonNullable<Window['Razorpay']>

    await expect(
      openRazorpay(
        { razorpay_order_id: 'order_test', currency: 'INR', key_id: '   ' },
        { onSuccess: vi.fn(), onFailed: vi.fn(), onClosed: vi.fn() },
      ),
    ).rejects.toThrow(/Razorpay Key ID is missing/)
    expect(FakeRazorpay.lastOptions).toBeNull()
  })
})
