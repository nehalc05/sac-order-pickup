import { api } from '../api/client'

export type Category = { id: number; name: string }

export type Product = {
  id: number
  name: string
  category: Category
  price: string
  stock_quantity: number
  is_available: boolean
}

export type ProductDetail = Product & { description: string }

export type ProductPage = { items: Product[]; page: number; page_size: number; total: number }

export type ProductQuery = {
  search?: string
  category_id?: number
  in_stock?: boolean
  page?: number
  page_size?: number
}

export const getProducts = async (params: ProductQuery) => (await api.get<ProductPage>('/products', { params })).data
export const getProduct = async (id: string) => (await api.get<ProductDetail>(`/products/${id}`)).data
