import { afterEach, describe, expect, it, vi } from 'vitest'
import { openRazorpayCheckout } from './razorpay'
import type { RazorpayOptions } from './razorpay'

class FakeRazorpay {
  static lastOptions: RazorpayOptions | null = null
  static lastInstance: FakeRazorpay | null = null
  open = vi.fn()

  constructor(options: RazorpayOptions) {
    FakeRazorpay.lastOptions = options
    FakeRazorpay.lastInstance = this
  }
}

afterEach(() => {
  delete window.Razorpay
  FakeRazorpay.lastOptions = null
  FakeRazorpay.lastInstance = null
})

describe('openRazorpayCheckout', () => {
  it('passes the Key ID as the Razorpay Checkout key option', async () => {
    window.Razorpay = FakeRazorpay
    const handler = vi.fn()

    await openRazorpayCheckout({
      key: 'rzp_test_key',
      order_id: 'order_test',
      currency: 'INR',
      name: 'SAC Order & Pickup',
      handler,
    })

    expect(FakeRazorpay.lastOptions).toMatchObject({
      key: 'rzp_test_key',
      order_id: 'order_test',
      currency: 'INR',
    })
    expect(FakeRazorpay.lastOptions).not.toHaveProperty('key_id')
    expect(FakeRazorpay.lastInstance?.open).toHaveBeenCalledTimes(1)
  })

  it('rejects with a clear error before loading Razorpay when the Key ID is missing', async () => {
    const constructor = vi.fn()
    window.Razorpay = constructor as unknown as NonNullable<Window['Razorpay']>

    await expect(
      openRazorpayCheckout({
        key: '   ',
        order_id: 'order_test',
        currency: 'INR',
        name: 'SAC Order & Pickup',
        handler: vi.fn(),
      }),
    ).rejects.toThrow(/Razorpay Key ID is missing/)
    expect(constructor).not.toHaveBeenCalled()
  })
})
