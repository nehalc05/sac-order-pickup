import { api } from '../api/client'

export type CartItem = {
  product_id: number
  name: string
  unit_price: string
  quantity: number
  line_total: string
  stock_quantity: number
  is_available: boolean
}

export type CartData = { items: CartItem[]; item_count: number; total: string }

export const getCart = async () => (await api.get<CartData>('/cart')).data
export const addItem = async (product_id: number, quantity: number) =>
  (await api.post<CartData>('/cart/items', { product_id, quantity })).data
export const updateItem = async (productId: number, quantity: number) =>
  (await api.patch<CartData>(`/cart/items/${productId}`, { quantity })).data
export const removeItem = async (productId: number) =>
  (await api.delete<CartData>(`/cart/items/${productId}`)).data
