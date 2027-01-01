import { useState } from 'react'
import { readError } from '../api/client'
import Field from '../components/Field'
import LoadState from '../components/LoadState'
import ProductForm from '../operator/ProductForm'
import { time } from '../operator/labels'
import { getAdminProducts, getHistory, updateProduct, type AdminProduct } from '../operator/productAdminApi'
import { usePolled } from '../operator/usePolled'
import { formatPrice } from '../products/money'
import { getProduct, type Category } from '../products/productsApi'
import { useFetch } from '../products/useFetch'

const PAGE_SIZE = 20
const kinds = { price: 'Price', visibility: 'On sale', edit: 'Details' }

function History({ id }: { id: number }) {
  const history = usePolled(`history:${id}`, () => getHistory(id))
  if (!history.data) return <LoadState error={history.error} retry={history.refresh} />
  if (history.data.items.length === 0) return <p className="text-muted">No changes yet.</p>
  return (
    <ul className="flex flex-col gap-2 text-sm">
      {history.data.items.map((c, i) => (
        <li key={i} className="break-words">
          {kinds[c.kind]}: {String(c.old_value ?? 'empty')} to {String(c.new_value ?? 'empty')}
          <span className="block text-muted">
            {new Date(c.created_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}, {time(c.created_at)}, {c.operator}
          </span>
        </li>
      ))}
    </ul>
  )
}

function Edit({ product, categories, onDone }: { product: AdminProduct; categories: Category[]; onDone: (message: string) => void }) {
  // The operator list has no description, and only products on sale can be read in full
  const detail = useFetch(`detail:${product.id}`, () => getProduct(String(product.id)))
  if (detail.loading) return <p role="status">Loading…</p>
  const options = categories.some((c) => c.id === product.category.id) ? categories : [...categories, product.category]
  return <ProductForm product={product} categories={options} description={detail.data?.description} onDone={onDone} />
}

export default function ManageProductsPage() {
  const [search, setSearch] = useState('')
  const [active, setActive] = useState('all')
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState<string>()
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const list = usePolled(`products:${search}:${active}:${page}`, () =>
    getAdminProducts({
      search: search || undefined,
      active: active === 'all' ? undefined : active === 'true',
      page,
      page_size: PAGE_SIZE,
    }),
  )
  // The contract has no categories endpoint yet, so read them from the products
  const all = usePolled('product-categories', () => getAdminProducts({ page_size: 100 }))
  const categories = [...new Map(all.data?.items.map((p) => [p.category.id, p.category])).values()]
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / PAGE_SIZE))

  const toggle = (key: string) => {
    setNotice('')
    setOpen(open === key ? undefined : key)
  }

  function done(message: string) {
    setOpen(undefined)
    setNotice(message)
    list.refresh()
    all.refresh()
  }

  async function setOnSale(product: AdminProduct) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await updateProduct(product.id, { is_active: !product.is_active })
      done(`${product.name} is ${product.is_active ? 'no longer' : 'now'} on sale.`)
    } catch (e) {
      setError(readError(e).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="flex max-w-3xl flex-col gap-4">
      <h1 className="text-3xl">Manage products</h1>

      <button type="button" className="btn-primary self-start" aria-expanded={open === 'new'} onClick={() => toggle('new')}>
        {open === 'new' ? 'Close' : 'New product'}
      </button>
      {open === 'new' &&
        (!all.data ? (
          <LoadState error={all.error} retry={all.refresh} />
        ) : categories.length === 0 ? (
          <p className="card">No categories found. Ask the backend owner to add one.</p>
        ) : (
          <div className="card">
            <ProductForm categories={categories} onDone={done} />
          </div>
        ))}

      <div className="flex flex-wrap items-end gap-3">
        <Field id="admin-search" type="search" label="Search" maxLength={100} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
        <label className="flex flex-col gap-1 font-semibold">
          Show
          <select className="min-h-11 rounded-xl border border-line bg-surface px-3 font-normal" value={active} onChange={(e) => { setActive(e.target.value); setPage(1) }}>
            <option value="all">All</option>
            <option value="true">On sale</option>
            <option value="false">Not on sale</option>
          </select>
        </label>
      </div>

      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert" className="text-danger">{error}</p>}

      {!list.data ? (
        <LoadState error={list.error} retry={list.refresh} />
      ) : list.data.items.length === 0 ? (
        <p className="text-muted">No products match.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {list.data.items.map((p) => (
            <li key={p.id} className="card flex flex-col gap-3">
              <div className="flex justify-between gap-3">
                <span>
                  <span className="font-semibold">{p.name}</span>
                  <span className="block text-sm text-muted">{p.category.name}, stock {p.stock_quantity}</span>
                  {!p.is_active && <span className="block text-sm font-semibold text-danger">Not on sale</span>}
                </span>
                <span className="font-bold">{formatPrice(p.price)}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn border border-line" aria-expanded={open === `edit:${p.id}`} aria-label={`Edit ${p.name}`} onClick={() => toggle(`edit:${p.id}`)}>Edit</button>
                <button type="button" className="btn border border-line" disabled={busy} aria-label={`${p.is_active ? 'Deactivate' : 'Activate'} ${p.name}`} onClick={() => setOnSale(p)}>
                  {p.is_active ? 'Deactivate' : 'Activate'}
                </button>
                <button type="button" className="btn underline" aria-expanded={open === `history:${p.id}`} aria-label={`History of ${p.name}`} onClick={() => toggle(`history:${p.id}`)}>History</button>
              </div>
              {open === `edit:${p.id}` && <Edit product={p} categories={categories} onDone={done} />}
              {open === `history:${p.id}` && <History id={p.id} />}
            </li>
          ))}
        </ul>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-between gap-3">
          <button type="button" className="btn border border-line disabled:opacity-40" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {page} of {pages}</span>
          <button type="button" className="btn border border-line disabled:opacity-40" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}
    </section>
  )
}
