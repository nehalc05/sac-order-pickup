// Work in whole paise so that adding prices never uses floating point rupees
export function toPaise(price: string) {
  const [rupees, paise = ''] = price.split('.')
  return Number(rupees) * 100 + Number(paise.padEnd(2, '0').slice(0, 2))
}

export function formatPaise(total: number) {
  const rupees = Math.floor(total / 100)
  const paise = total % 100
  return paise ? `₹${rupees}.${String(paise).padStart(2, '0')}` : `₹${rupees}`
}

export const formatPrice = (price: string) => formatPaise(toPaise(price))
