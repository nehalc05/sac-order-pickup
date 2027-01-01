import axios, { AxiosError } from 'axios'

export interface ApiErrorDetail {
  field?: string
  message?: string
  product_id?: number
  name?: string
  requested?: number
  available?: number
}

export interface ApiErrorBody {
  error: {
    code: string
    message: string
    details: ApiErrorDetail[]
  }
}

export interface ApiUser {
  id: number
  full_name: string
  email: string
  role: string
}

export interface AuthResponse {
  user: ApiUser
  csrf_token: string
}

export interface MeResponse extends AuthResponse {
  must_change_password: boolean
}

export interface OtpRequestResponse {
  status: 'sent'
}

export interface LoginRequest {
  email: string
  password: string
}

export interface ChangePasswordRequest {
  current_password: string
  new_password: string
}

export interface CategoryRef {
  id: number
  name: string
}

export interface ProductItem {
  id: number
  name: string
  category: CategoryRef
  price: string
  stock_quantity: number
  is_available: boolean
}

export interface ProductDetail extends ProductItem {
  description: string | null
}

export interface ProductList {
  items: ProductItem[]
  page: number
  page_size: number
  total: number
}

export interface ProductQuery {
  category_id?: number
  search?: string
  in_stock?: boolean
  page?: number
  page_size?: number
}

export interface CartLine {
  product_id: number
  name: string
  unit_price: string
  quantity: number
  line_total: string
  stock_quantity: number
  is_available: boolean
}

export interface CartResponse {
  items: CartLine[]
  item_count: number
  total: string
}

export interface PrintJob {
  id: number
  original_filename: string
  page_count: number
  copies: number
  colour: boolean
  unit_rate: string
  charge: string
  created_at: string
}

export interface PrintJobList {
  items: PrintJob[]
  total: string
}

export interface CheckoutOrder {
  id: number
  status: string
  total: string
  reserved_until: string
}

export interface CheckoutPayment {
  razorpay_order_id: string
  currency: string
  key_id: string
}

export interface CheckoutResponse {
  order: CheckoutOrder
  payment: CheckoutPayment
}

export interface VerifyPaymentRequest {
  razorpay_order_id: string
  razorpay_payment_id: string
  razorpay_signature: string
}

export interface VerifyPaymentResponse {
  order: {
    id: number
    status: string
    total: string
  }
}

export interface OrderItemLine {
  product_id: number
  name: string
  unit_price: string
  quantity: number
  line_total: string
}

export interface OrderPrintJob {
  id: number
  original_filename: string
  copies: number
  colour: boolean
  charge: string
  file_url?: string
}

export interface OrderDetail {
  id: number
  status: string
  items: OrderItemLine[]
  print_jobs: OrderPrintJob[]
  total: string
  reserved_until: string | null
  pickup_estimate: string | null
  created_at: string
}

export interface OperatorOrderDetail extends OrderDetail {
  student: string
}

export interface OperatorOrderListItem {
  id: number
  status: string
  student: string
  total: string
  item_count: number
  has_print_jobs: boolean
  paid_at: string | null
  pickup_estimate: string | null
}

export interface OperatorOrderList {
  items: OperatorOrderListItem[]
}

export interface OperatorProduct {
  id: number
  name: string
  description: string | null
  category: CategoryRef | null
  price: string
  stock_quantity: number
  is_active: boolean
  low_stock: boolean
}

export interface OperatorProductList {
  items: OperatorProduct[]
  page: number
  page_size: number
  total: number
}

export interface OperatorProductQuery {
  category_id?: number
  active?: boolean
  search?: string
  page?: number
  page_size?: number
}

export interface ProductCreateRequest {
  name: string
  description?: string | null
  category_id: number
  price: string
  is_active: boolean
}

export interface ProductUpdateRequest {
  name?: string
  description?: string | null
  category_id?: number
  price?: string
  is_active?: boolean
}

export interface ProductHistoryItem {
  kind: string
  old_value: string
  new_value: string
  operator: string | null
  created_at: string
}

export interface ProductHistoryResponse {
  items: ProductHistoryItem[]
}

export interface InventoryItem {
  product_id: number
  name: string
  stock_quantity: number
  low_stock: boolean
}

export interface InventoryList {
  items: InventoryItem[]
  low_stock_count: number
}

export interface InventoryTransaction {
  id: number
  change: number
  reason: string
  order_id: number | null
  counter_sale_id: number | null
  operator_id: number | null
  note: string | null
  created_at: string
}

export interface InventoryTransactionsResponse {
  items: InventoryTransaction[]
}

export interface AdjustmentRequest {
  product_id: number
  change: number
  reason: 'manual_adjustment' | 'restock'
  note?: string | null
}

export interface AdjustmentResponse {
  transaction: {
    id: number
    product_id: number
    change: number
    reason: string
    note: string | null
    created_at: string
  }
  stock_quantity: number
}

export interface CounterSaleLine {
  product_id: number
  quantity: number
}

export interface CounterSaleRequest {
  payment_method: 'cash' | 'upi'
  items: CounterSaleLine[]
}

export interface CounterSaleLineOut {
  product_id: number
  name: string
  unit_price: string
  quantity: number
  line_total: string
}

export interface CounterSale {
  id: number
  payment_method: string
  total: string
  items: CounterSaleLineOut[]
  created_at: string
  operator: string | null
}

export interface CounterSaleList {
  items: CounterSale[]
}

export class ApiError extends Error {
  code: string
  details: ApiErrorDetail[]

  constructor(code: string, message: string, details: ApiErrorDetail[] = []) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.details = details
  }
}

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api'

let csrfToken = ''

export function setCsrfToken(token: string) {
  csrfToken = token
}

export function clearCsrfToken() {
  csrfToken = ''
}

const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
})

api.interceptors.request.use((config) => {
  const method = (config.method ?? 'get').toUpperCase()
  if (csrfToken && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    config.headers.set('X-CSRF-Token', csrfToken)
  }
  return config
})

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) {
    return error
  }
  if (error instanceof AxiosError) {
    const data = error.response?.data as Partial<ApiErrorBody> | undefined
    const body = data?.error
    if (body && typeof body.code === 'string' && typeof body.message === 'string') {
      const details = Array.isArray(body.details) ? body.details : []
      return new ApiError(body.code, body.message, details)
    }
  }
  return new ApiError('INTERNAL_ERROR', 'Something went wrong. Please try again.')
}

async function request<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (error) {
    throw toApiError(error)
  }
}

export function requestOtp(email: string): Promise<OtpRequestResponse> {
  return request(async () => {
    const { data } = await api.post<OtpRequestResponse>('/auth/otp/request', { email })
    return data
  })
}

export function verifyOtp(email: string, code: string): Promise<AuthResponse> {
  return request(async () => {
    const { data } = await api.post<AuthResponse>('/auth/otp/verify', { email, code })
    setCsrfToken(data.csrf_token)
    return data
  })
}

export function fetchMe(): Promise<MeResponse> {
  return request(async () => {
    const { data } = await api.get<MeResponse>('/auth/me')
    setCsrfToken(data.csrf_token)
    return data
  })
}

export function loginOperator(email: string, password: string): Promise<AuthResponse> {
  return request(async () => {
    const { data } = await api.post<AuthResponse>('/auth/login', { email, password })
    setCsrfToken(data.csrf_token)
    return data
  })
}

export function changePassword(body: ChangePasswordRequest): Promise<void> {
  return request(async () => {
    await api.post('/auth/change-password', body)
  })
}

export function logout(): Promise<void> {
  return request(async () => {
    try {
      await api.post('/auth/logout')
    } finally {
      clearCsrfToken()
    }
  })
}

export function listProducts(params: ProductQuery = {}): Promise<ProductList> {
  return request(async () => {
    const { data } = await api.get<ProductList>('/products', { params })
    return data
  })
}

export function getProduct(productId: number): Promise<ProductDetail> {
  return request(async () => {
    const { data } = await api.get<ProductDetail>(`/products/${productId}`)
    return data
  })
}

export function getCart(): Promise<CartResponse> {
  return request(async () => {
    const { data } = await api.get<CartResponse>('/cart')
    return data
  })
}

export function addCartItem(product_id: number, quantity: number): Promise<CartResponse> {
  return request(async () => {
    const { data } = await api.post<CartResponse>('/cart/items', { product_id, quantity })
    return data
  })
}

export function setCartQuantity(product_id: number, quantity: number): Promise<CartResponse> {
  return request(async () => {
    const { data } = await api.patch<CartResponse>(`/cart/items/${product_id}`, { quantity })
    return data
  })
}

export function removeCartItem(product_id: number): Promise<CartResponse> {
  return request(async () => {
    const { data } = await api.delete<CartResponse>(`/cart/items/${product_id}`)
    return data
  })
}

export function listPrintJobs(): Promise<PrintJobList> {
  return request(async () => {
    const { data } = await api.get<PrintJobList>('/print-jobs')
    return data
  })
}

export function uploadPrintJob(file: File, copies: number, colour: boolean): Promise<PrintJob> {
  return request(async () => {
    const form = new FormData()
    form.append('file', file)
    form.append('copies', String(copies))
    form.append('colour', String(colour))
    const { data } = await api.post<PrintJob>('/print-jobs', form)
    return data
  })
}

export function deletePrintJob(jobId: number): Promise<PrintJobList> {
  return request(async () => {
    const { data } = await api.delete<PrintJobList>(`/print-jobs/${jobId}`)
    return data
  })
}

export function printJobFileUrl(jobId: number): string {
  return `${API_BASE_URL.replace(/\/$/, '')}/print-jobs/${jobId}/file`
}

export function checkout(): Promise<CheckoutResponse> {
  return request(async () => {
    const { data } = await api.post<CheckoutResponse>('/checkout', {})
    return data
  })
}

export function verifyPayment(body: VerifyPaymentRequest): Promise<VerifyPaymentResponse> {
  return request(async () => {
    const { data } = await api.post<VerifyPaymentResponse>('/payments/verify', body)
    return data
  })
}

export function getCurrentOrder(): Promise<OrderDetail> {
  return request(async () => {
    const { data } = await api.get<OrderDetail>('/orders/current')
    return data
  })
}

export function getOrder(orderId: number): Promise<OrderDetail> {
  return request(async () => {
    const { data } = await api.get<OrderDetail>(`/orders/${orderId}`)
    return data
  })
}

export function listOperatorOrders(status?: string): Promise<OperatorOrderList> {
  return request(async () => {
    const { data } = await api.get<OperatorOrderList>('/operator/orders', {
      params: status ? { status } : {},
    })
    return data
  })
}

export function getOperatorOrder(orderId: number): Promise<OperatorOrderDetail> {
  return request(async () => {
    const { data } = await api.get<OperatorOrderDetail>(`/operator/orders/${orderId}`)
    return data
  })
}

export function changeOrderStatus(orderId: number, status: 'preparing' | 'ready' | 'collected'): Promise<OperatorOrderDetail> {
  return request(async () => {
    const { data } = await api.post<OperatorOrderDetail>(`/operator/orders/${orderId}/status`, { status })
    return data
  })
}

export function listOperatorProducts(params: OperatorProductQuery = {}): Promise<OperatorProductList> {
  return request(async () => {
    const { data } = await api.get<OperatorProductList>('/operator/products', { params })
    return data
  })
}

export function createProduct(body: ProductCreateRequest): Promise<OperatorProduct> {
  return request(async () => {
    const { data } = await api.post<OperatorProduct>('/operator/products', body)
    return data
  })
}

export function updateProduct(productId: number, body: ProductUpdateRequest): Promise<OperatorProduct> {
  return request(async () => {
    const { data } = await api.patch<OperatorProduct>(`/operator/products/${productId}`, body)
    return data
  })
}

export function getProductHistory(productId: number): Promise<ProductHistoryResponse> {
  return request(async () => {
    const { data } = await api.get<ProductHistoryResponse>(`/operator/products/${productId}/history`)
    return data
  })
}

export function listInventory(): Promise<InventoryList> {
  return request(async () => {
    const { data } = await api.get<InventoryList>('/operator/inventory')
    return data
  })
}

export function listInventoryTransactions(productId: number): Promise<InventoryTransactionsResponse> {
  return request(async () => {
    const { data } = await api.get<InventoryTransactionsResponse>('/operator/inventory/transactions', {
      params: { product_id: productId },
    })
    return data
  })
}

export function createAdjustment(body: AdjustmentRequest): Promise<AdjustmentResponse> {
  return request(async () => {
    const { data } = await api.post<AdjustmentResponse>('/operator/inventory/adjustments', body)
    return data
  })
}

export function createCounterSale(body: CounterSaleRequest): Promise<CounterSale> {
  return request(async () => {
    const { data } = await api.post<CounterSale>('/operator/counter-sales', body)
    return data
  })
}

export function listCounterSales(date?: string): Promise<CounterSaleList> {
  return request(async () => {
    const { data } = await api.get<CounterSaleList>('/operator/counter-sales', {
      params: date ? { date } : {},
    })
    return data
  })
}
