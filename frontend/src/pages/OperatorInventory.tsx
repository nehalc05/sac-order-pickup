import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  createAdjustment,
  listInventory,
  listInventoryTransactions,
  toApiError,
} from '../api/client'
import type { ApiError, InventoryList, InventoryTransaction } from '../api/client'
import ApiErrorNotice from '../components/ApiErrorNotice'
import { formatDateTime } from '../utils/format'

export default function OperatorInventory() {
  const [data, setData] = useState<InventoryList | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [productId, setProductId] = useState('')
  const [change, setChange] = useState('')
  const [reason, setReason] = useState<'manual_adjustment' | 'restock'>('restock')
  const [note, setNote] = useState('')

  const [historyProductId, setHistoryProductId] = useState<number | null>(null)
  const [transactions, setTransactions] = useState<InventoryTransaction[]>([])

  const fetchInventory = useCallback(() => listInventory(), [])

  function applyInventory(result: InventoryList) {
    setData(result)
    setProductId((current) => {
      if (current) return current
      return result.items.length > 0 ? String(result.items[0].product_id) : ''
    })
  }

  useEffect(() => {
    let active = true
    async function run() {
      try {
        const result = await fetchInventory()
        if (!active) return
        setError(null)
        applyInventory(result)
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
  }, [fetchInventory])

  async function load() {
    try {
      const result = await fetchInventory()
      setError(null)
      applyInventory(result)
    } catch (caught) {
      setError(toApiError(caught))
    } finally {
      setLoading(false)
    }
  }

  async function loadTransactions(id: number) {
    setError(null)
    try {
      const result = await listInventoryTransactions(id)
      setHistoryProductId(id)
      setTransactions(result.items)
    } catch (caught) {
      setError(toApiError(caught))
    }
  }

  async function handleAdjustment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const result = await createAdjustment({
        product_id: Number(productId),
        change: Number(change),
        reason,
        note: note.trim() || null,
      })
      setNotice(`Stock updated to ${result.stock_quantity}.`)
      setChange('')
      setNote('')
      await load()
      const selected = Number(productId)
      if (historyProductId === selected) {
        await loadTransactions(selected)
      }
    } catch (caught) {
      setError(toApiError(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl">Inventory</h1>
        {data && (
          <span className="card py-2" data-low-stock-count={data.low_stock_count}>
            Low stock alerts: <strong>{data.low_stock_count}</strong>
          </span>
        )}
      </div>

      <ApiErrorNotice error={error} />
      {notice && <p role="status" className="card bg-soft">{notice}</p>}

      <form className="card flex flex-col gap-3" onSubmit={handleAdjustment}>
        <h2 className="text-xl">Stock adjustment</h2>
        <label className="flex flex-col gap-1">
          Product
          <select
            className="min-h-11 rounded-xl border border-line bg-surface px-4"
            required
            value={productId}
            onChange={(event) => setProductId(event.target.value)}
          >
            <option value="" disabled>Select a product</option>
            {data?.items.map((item) => (
              <option key={item.product_id} value={item.product_id}>
                {item.name} (current stock {item.stock_quantity})
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          Change (positive adds, negative removes)
          <input
            className="min-h-11 rounded-xl border border-line bg-surface px-4"
            type="number"
            required
            step={1}
            value={change}
            onChange={(event) => setChange(event.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1">
          Reason
          <select
            className="min-h-11 rounded-xl border border-line bg-surface px-4"
            value={reason}
            onChange={(event) => setReason(event.target.value as 'manual_adjustment' | 'restock')}
          >
            <option value="restock">Restock</option>
            <option value="manual_adjustment">Manual adjustment</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          Note (optional, up to 200 characters)
          <input
            className="min-h-11 rounded-xl border border-line bg-surface px-4"
            maxLength={200}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
        <button className="btn btn-primary self-start" type="submit" disabled={busy || !productId}>
          {busy ? 'Saving...' : 'Record adjustment'}
        </button>
      </form>

      {loading && <p>Loading inventory...</p>}
      {!loading && data && data.items.length === 0 && <p className="card">No active products.</p>}
      {data && data.items.length > 0 && (
        <ul className="flex flex-col gap-3">
          {data.items.map((item) => (
            <li key={item.product_id} className="card flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">{item.name}</p>
                  <p className="text-sm text-muted">Product #{item.product_id}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold">Stock: {item.stock_quantity}</span>
                  {item.low_stock && (
                    <span className="rounded-full border border-line bg-soft px-2 py-1 text-xs font-semibold">
                      Low stock
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                className="btn border border-line bg-surface self-start"
                onClick={() => void loadTransactions(item.product_id)}
              >
                View stock history
              </button>
            </li>
          ))}
        </ul>
      )}

      {historyProductId !== null && (
        <div className="card flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h2 className="text-xl">Stock history (product #{historyProductId})</h2>
            <button type="button" className="text-sm underline" onClick={() => setHistoryProductId(null)}>
              Close
            </button>
          </div>
          {transactions.length === 0 ? (
            <p className="text-sm text-muted">No stock transactions recorded.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {transactions.map((transaction) => (
                <li key={transaction.id} className="flex flex-col border-b border-line pb-2 text-sm last:border-b-0">
                  <span className="font-semibold">
                    {transaction.change > 0 ? '+' : ''}{transaction.change} · {transaction.reason}
                  </span>
                  <span>
                    {transaction.order_id !== null && `Order #${transaction.order_id} `}
                    {transaction.counter_sale_id !== null && `Counter sale #${transaction.counter_sale_id} `}
                    {transaction.operator_id !== null && `Operator #${transaction.operator_id}`}
                  </span>
                  {transaction.note && <span className="text-muted">Note: {transaction.note}</span>}
                  <span className="text-muted">{formatDateTime(transaction.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}
