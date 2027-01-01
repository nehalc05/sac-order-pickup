import { api } from '../api/client'
import type { Order, OrderStatus } from '../checkout/checkoutApi'

export type QueueItem = {
  id: number
  status: OrderStatus
  student: string
  total: string
  item_count: number
  has_print_jobs: boolean
  paid_at: string | null
  pickup_estimate: string | null
}

export type OperatorOrder = Order & { student: string }
export type NextStatus = 'preparing' | 'ready' | 'collected'

export const getQueue = async (status?: OrderStatus) =>
  (await api.get<{ items: QueueItem[] }>('/operator/orders', { params: { status } })).data
export const getOperatorOrder = async (id: number) => (await api.get<OperatorOrder>(`/operator/orders/${id}`)).data
export const setOrderStatus = async (id: number, status: NextStatus) =>
  (await api.post<OperatorOrder>(`/operator/orders/${id}/status`, { status })).data

// Served by the backend to logged-in operators only
export const printFileUrl = (jobId: number) => `${api.defaults.baseURL}/print-jobs/${jobId}/file`
