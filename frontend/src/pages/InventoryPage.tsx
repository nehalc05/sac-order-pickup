import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { readError } from '../api/client'
import Field from '../components/Field'
import LoadState from '../components/LoadState'
import { adjustStock, getInventory, type StockItem } from '../operator/stockApi'
import { usePolled } from '../operator/usePolled'

const schema = z.object({
  change: z
    .string()
    .trim()
    .regex(/^-?\d+$/, 'Enter a whole number, such as 10 or -2.')
    .refine((v) => Number(v) !== 0, 'The change can’t be zero.'),
  reason: z.enum(['restock', 'manual_adjustment']),
  note: z.string().trim().max(200, 'Use 200 characters or fewer.'),
})

function AdjustForm({ item, onDone }: { item: StockItem; onDone: () => void }) {
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { change: '', reason: 'restock' as const, note: '' },
  })

  const onSubmit = handleSubmit(async ({ change, reason, note }) => {
    try {
      await adjustStock({ product_id: item.product_id, change: Number(change), reason, note: note || undefined })
      onDone()
    } catch (e) {
      setError('root', { message: readError(e).message })
    }
  })

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3 border-t border-line pt-3">
      <Field id={`change-${item.product_id}`} label="Change in stock" error={errors.change?.message} {...register('change')} />
      <label className="flex flex-col gap-1 font-semibold">
        Reason
        <select className="min-h-11 rounded-xl border border-line bg-surface px-3 font-normal" {...register('reason')}>
          <option value="restock">New stock received</option>
          <option value="manual_adjustment">Correction or damage</option>
        </select>
      </label>
      <Field id={`note-${item.product_id}`} label="Note (optional)" error={errors.note?.message} {...register('note')} />
      {errors.root && <p role="alert" className="text-danger">{errors.root.message}</p>}
      <button type="submit" className="btn-primary" disabled={isSubmitting}>
        {isSubmitting ? 'Saving…' : 'Save change'}
      </button>
    </form>
  )
}

export default function InventoryPage() {
  const stock = usePolled('inventory', getInventory)
  const [editing, setEditing] = useState<number>()
  const [lowOnly, setLowOnly] = useState(false)
  const [notice, setNotice] = useState('')
  const shown = stock.data?.items.filter((i) => !lowOnly || i.low_stock) ?? []

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-3xl">Inventory</h1>
      {!stock.data ? (
        <LoadState error={stock.error} retry={stock.refresh} />
      ) : (
        <>
          {stock.error && <p role="alert" className="text-danger">Not updating: {stock.error}</p>}
          <p className="font-semibold">Low on stock: {stock.data.low_stock_count}</p>
          <label className="flex min-h-11 items-center gap-2">
            <input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} />
            Show low stock only
          </label>
          {notice && <p role="status">{notice}</p>}
          {shown.length === 0 && (
            <p className="text-muted">{lowOnly ? 'Nothing is low on stock.' : 'No products on sale yet. Add one in Products.'}</p>
          )}
          <ul className="grid items-start gap-3 lg:grid-cols-2">
            {shown.map((item) => (
              <li key={item.product_id} className="card flex flex-col gap-2">
                <div className="flex items-center justify-between gap-3">
                  <span>
                    <span className="font-semibold">{item.name}</span>
                    <span className="block">Stock: {item.stock_quantity}</span>
                    {item.low_stock && <span className="block font-semibold text-danger">Low stock</span>}
                  </span>
                  <button type="button" className="btn border border-line" aria-expanded={editing === item.product_id} onClick={() => { setNotice(''); setEditing(editing === item.product_id ? undefined : item.product_id) }} aria-label={`Adjust ${item.name}`}>
                    {editing === item.product_id ? 'Close' : 'Adjust'}
                  </button>
                </div>
                {editing === item.product_id && (
                  <AdjustForm item={item} onDone={() => { setEditing(undefined); setNotice(`Stock saved for ${item.name}.`); stock.refresh() }} />
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
