import { api } from '../api/client'

export type StockItem = { product_id: number; name: string; stock_quantity: number; low_stock: boolean }
export type Inventory = { items: StockItem[]; low_stock_count: number }

export type PaymentMethod = 'cash' | 'upi' | 'razorpay'

export type CounterSale = {
  id: number
  source?: 'counter' | 'online'
  payment_method: PaymentMethod
  total: string
  items: { product_id: number; name: string; unit_price: string; quantity: number; line_total: string }[]
  created_at: string
}

export type SalesReport = { counter_sales: CounterSale[]; online_orders: CounterSale[] }

export type Adjustment = { product_id: number; change: number; reason: 'restock' | 'manual_adjustment'; note?: string }

export const getInventory = async () => (await api.get<Inventory>('/operator/inventory')).data

export const adjustStock = async (adjustment: Adjustment) => {
  await api.post('/operator/inventory/adjustments', adjustment)
}

export const createSale = async (payment_method: PaymentMethod, items: { product_id: number; quantity: number }[]) =>
  (await api.post<CounterSale>('/operator/counter-sales', { payment_method, items })).data

// `date` is YYYY-MM-DD in Asia/Kolkata. Without it the backend returns today.
export const getSales = async (date?: string) => {
  // The contract says "a list", so accept a bare array or { items }
  const { data } = await api.get<CounterSale[] | { items: CounterSale[] }>('/operator/counter-sales', {
    params: { date },
  })
  return Array.isArray(data) ? data : data.items
}

export const getSalesReport = async (date?: string): Promise<SalesReport> => {
  const { data } = await api.get<{ items: CounterSale[]; online_orders?: CounterSale[] }>('/operator/counter-sales', {
    params: { date },
  })
  return {
    counter_sales: data.items.map((sale) => ({ ...sale, source: 'counter' })),
    online_orders: (data.online_orders ?? []).map((sale) => ({ ...sale, source: 'online' })),
  }
}

export const getTodaysSales = () => getSales()
