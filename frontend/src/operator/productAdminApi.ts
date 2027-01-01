import { api } from '../api/client'
import type { Category } from '../products/productsApi'

export type AdminProduct = {
  id: number
  name: string
  category: Category
  price: string
  stock_quantity: number
  is_active: boolean
  low_stock: boolean
}

export type ProductInput = {
  name: string
  description: string
  category_id: number
  price: string
  is_active: boolean
}

export type Change = {
  kind: 'price' | 'visibility' | 'edit'
  old_value: string | boolean | null
  new_value: string | boolean | null
  operator: string
  created_at: string
}

export type ProductFilters = { search?: string; active?: boolean; page?: number; page_size?: number }

export const getAdminProducts = async (params: ProductFilters) =>
  (await api.get<{ items: AdminProduct[]; page: number; page_size: number; total: number }>('/operator/products', { params })).data
export const createProduct = async (input: ProductInput) =>
  (await api.post<AdminProduct>('/operator/products', input)).data
export const updateProduct = async (id: number, changes: Partial<ProductInput>) =>
  (await api.patch<AdminProduct>(`/operator/products/${id}`, changes)).data
export const getHistory = async (id: number) =>
  (await api.get<{ items: Change[] }>(`/operator/products/${id}/history`)).data
