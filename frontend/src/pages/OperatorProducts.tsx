import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  createProduct,
  getProductHistory,
  listOperatorProducts,
  toApiError,
  updateProduct,
} from '../api/client'
import type {
  ApiError,
  OperatorProduct,
  OperatorProductList,
  ProductHistoryItem,
} from '../api/client'
import ApiErrorNotice from '../components/ApiErrorNotice'
import { formatDateTime } from '../utils/format'

const PAGE_SIZE = 20

export default function OperatorProducts() {
  const [data, setData] = useState<OperatorProductList | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<ApiError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [activeFilter, setActiveFilter] = useState<'all' | 'active' | 'inactive'>('all')
  const [page, setPage] = useState(1)

  const [newName, setNewName] = useState('')
  const [newDescription, setNewDescription] = useState('')
  const [newCategoryId, setNewCategoryId] = useState('')
  const [newPrice, setNewPrice] = useState('')
  const [newIsActive, setNewIsActive] = useState(true)

  const [editingId, setEditingId] = useState<number | null>(null)
  const [editName, setEditName] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [editCategoryId, setEditCategoryId] = useState('')
  const [editPrice, setEditPrice] = useState('')
  const [editIsActive, setEditIsActive] = useState(true)

  const [historyFor, setHistoryFor] = useState<number | null>(null)
  const [historyItems, setHistoryItems] = useState<ProductHistoryItem[]>([])

  const fetchProducts = useCallback(
    () =>
      listOperatorProducts({
        search: search || undefined,
        active: activeFilter === 'all' ? undefined : activeFilter === 'active',
        page,
        page_size: PAGE_SIZE,
      }),
    [search, activeFilter, page],
  )

  useEffect(() => {
    let active = true
    async function run() {
      try {
        const result = await fetchProducts()
        if (!active) return
        setError(null)
        setData(result)
      } catch (caught) {
        if (active) setError(toApiError(caught))
      } finally {
        if (active) setLoading(false)
      }
    }
    void run()
    return () => {
      active = false
    }
  }, [fetchProducts])

  async function load() {
    try {
      const result = await fetchProducts()
      setError(null)
      setData(result)
    } catch (caught) {
      setError(toApiError(caught))
    } finally {
      setLoading(false)
    }
  }

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPage(1)
    setSearch(searchInput.trim())
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const created = await createProduct({
        name: newName.trim(),
        description: newDescription.trim() || null,
        category_id: Number(newCategoryId),
        price: newPrice.trim(),
        is_active: newIsActive,
      })
      setNotice(`Created ${created.name}.`)
      setNewName('')
      setNewDescription('')
      setNewCategoryId('')
      setNewPrice('')
      setNewIsActive(true)
      await load()
    } catch (caught) {
      setError(toApiError(caught))
    } finally {
      setBusy(false)
    }
  }

  function startEdit(product: OperatorProduct) {
    setEditingId(product.id)
    setEditName(product.name)
    setEditDescription(product.description ?? '')
    setEditCategoryId(String(product.category?.id ?? ''))
    setEditPrice(product.price)
    setEditIsActive(product.is_active)
    setNotice(null)
    setError(null)
  }

  async function handleUpdate(event: FormEvent<HTMLFormElement>, productId: number) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const updated = await updateProduct(productId, {
        name: editName.trim(),
        description: editDescription.trim() || null,
        category_id: Number(editCategoryId),
        price: editPrice.trim(),
        is_active: editIsActive,
      })
      setNotice(`Updated ${updated.name}.`)
      setEditingId(null)
      await load()
    } catch (caught) {
      setError(toApiError(caught))
    } finally {
      setBusy(false)
    }
  }

  async function showHistory(productId: number) {
    setError(null)
    setNotice(null)
    try {
      const result = await getProductHistory(productId)
      setHistoryFor(productId)
      setHistoryItems(result.items)
    } catch (caught) {
      setError(toApiError(caught))
    }
  }

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-3xl">Manage products</h1>
      <ApiErrorNotice error={error} />
      {notice && <p role="status" className="card bg-soft">{notice}</p>}

      <form className="card flex flex-col gap-3" onSubmit={handleCreate}>
        <h2 className="text-xl">Add product</h2>
        <label className="flex flex-col gap-1">
          Name (2–200 characters)
          <input
            className="min-h-11 rounded-xl border border-line bg-surface px-4"
            required
            minLength={2}
            maxLength={200}
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1">
          Description (optional, up to 2000 characters)
          <textarea
            className="min-h-20 rounded-xl border border-line bg-surface px-4 py-2"
            maxLength={2000}
            value={newDescription}
            onChange={(event) => setNewDescription(event.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1">
          Category ID
          <input
            className="min-h-11 rounded-xl border border-line bg-surface px-4"
            type="number"
            min={1}
            required
            value={newCategoryId}
            onChange={(event) => setNewCategoryId(event.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1">
          Price (₹, two decimals, e.g. 55.00)
          <input
            className="min-h-11 rounded-xl border border-line bg-surface px-4"
            required
            inputMode="decimal"
            placeholder="55.00"
            value={newPrice}
            onChange={(event) => setNewPrice(event.target.value)}
          />
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={newIsActive}
            onChange={(event) => setNewIsActive(event.target.checked)}
          />
          Active (visible to students)
        </label>
        <p className="text-xs text-muted">New products start with zero stock; add stock through Inventory.</p>
        <button className="btn btn-primary self-start" type="submit" disabled={busy}>
          {busy ? 'Saving...' : 'Create product'}
        </button>
      </form>

      <form className="card flex flex-wrap items-end gap-3" onSubmit={handleSearch}>
        <label className="flex flex-1 flex-col gap-1">
          Search by name
          <input
            className="min-h-11 rounded-xl border border-line bg-surface px-4"
            type="search"
            maxLength={100}
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1">
          Status
          <select
            className="min-h-11 rounded-xl border border-line bg-surface px-4"
            value={activeFilter}
            onChange={(event) => {
              setPage(1)
              setActiveFilter(event.target.value as 'all' | 'active' | 'inactive')
            }}
          >
            <option value="all">All</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </label>
        <button className="btn btn-primary" type="submit">Search</button>
      </form>

      {loading && <p>Loading products...</p>}
      {!loading && data && data.items.length === 0 && <p className="card">No products found.</p>}
      {data && data.items.length > 0 && (
        <ul className="flex flex-col gap-3">
          {data.items.map((product) => (
            <li key={product.id} className="card flex flex-col gap-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{product.name}</p>
                  <p className="text-sm text-muted">
                    #{product.id} · {product.category?.name ?? 'Unknown category'} · ₹{product.price}
                  </p>
                  <p className="text-sm">
                    Stock: {product.stock_quantity}
                    {product.low_stock && <span className="ml-2 font-semibold">Low stock</span>}
                    {' · '}
                    {product.is_active ? 'Active' : 'Inactive'}
                  </p>
                  {product.description && <p className="text-sm text-muted">{product.description}</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn border border-line bg-surface" onClick={() => startEdit(product)}>
                    Edit
                  </button>
                  <button
                    type="button"
                    className="btn border border-line bg-surface"
                    onClick={() => void showHistory(product.id)}
                  >
                    History
                  </button>
                </div>
              </div>

              {editingId === product.id && (
                <form className="flex flex-col gap-2 border-t border-line pt-3" onSubmit={(event) => void handleUpdate(event, product.id)}>
                  <label className="flex flex-col gap-1">
                    Name
                    <input
                      className="min-h-11 rounded-xl border border-line bg-surface px-4"
                      required
                      minLength={2}
                      maxLength={200}
                      value={editName}
                      onChange={(event) => setEditName(event.target.value)}
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    Description
                    <textarea
                      className="min-h-20 rounded-xl border border-line bg-surface px-4 py-2"
                      maxLength={2000}
                      value={editDescription}
                      onChange={(event) => setEditDescription(event.target.value)}
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    Category ID
                    <input
                      className="min-h-11 rounded-xl border border-line bg-surface px-4"
                      type="number"
                      min={1}
                      required
                      value={editCategoryId}
                      onChange={(event) => setEditCategoryId(event.target.value)}
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    Price
                    <input
                      className="min-h-11 rounded-xl border border-line bg-surface px-4"
                      required
                      inputMode="decimal"
                      value={editPrice}
                      onChange={(event) => setEditPrice(event.target.value)}
                    />
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={editIsActive}
                      onChange={(event) => setEditIsActive(event.target.checked)}
                    />
                    Active
                  </label>
                  <p className="text-xs text-muted">
                    Stock is not changed here; use Inventory adjustments to keep a stock history.
                  </p>
                  <div className="flex gap-2">
                    <button className="btn btn-primary" type="submit" disabled={busy}>Save changes</button>
                    <button
                      className="btn border border-line bg-surface"
                      type="button"
                      disabled={busy}
                      onClick={() => setEditingId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {historyFor === product.id && (
                <div className="border-t border-line pt-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold">Change history</h3>
                    <button type="button" className="text-sm underline" onClick={() => setHistoryFor(null)}>
                      Close
                    </button>
                  </div>
                  {historyItems.length === 0 ? (
                    <p className="text-sm text-muted">No changes recorded.</p>
                  ) : (
                    <ul className="flex flex-col gap-1 text-sm">
                      {historyItems.map((item, index) => (
                        <li key={`${item.created_at}:${index}`} className="flex flex-col">
                          <span>
                            <strong>{item.kind}</strong>: {item.old_value} → {item.new_value}
                          </span>
                          <span className="text-muted">
                            {item.operator ?? 'Unknown operator'} · {formatDateTime(item.created_at)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {data && data.total > data.page_size && (
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            className="btn border border-line bg-surface"
            disabled={page <= 1}
            onClick={() => setPage((current) => current - 1)}
          >
            Previous
          </button>
          <span>Page {page} of {totalPages}</span>
          <button
            type="button"
            className="btn border border-line bg-surface"
            disabled={page >= totalPages}
            onClick={() => setPage((current) => current + 1)}
          >
            Next
          </button>
        </div>
      )}
    </section>
  )
}
