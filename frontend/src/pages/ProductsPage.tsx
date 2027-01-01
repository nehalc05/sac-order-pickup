import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { Link, useSearchParams } from 'react-router-dom'
import { z } from 'zod'
import AddToCart from '../components/AddToCart'
import LoadState from '../components/LoadState'
import ProductArt from '../components/ProductArt'
import { formatPrice } from '../products/money'
import { getProducts, type Category } from '../products/productsApi'
import { useFetch } from '../products/useFetch'

const PAGE_SIZE = 20
const schema = z.object({ search: z.string().trim().max(100, 'Use 100 characters or fewer.') })

export default function ProductsPage() {
  const [params, setParams] = useSearchParams()
  const search = params.get('search') ?? ''
  const category = Number(params.get('category')) || undefined
  const inStock = params.get('in_stock') === 'true'
  const page = Math.max(1, Number(params.get('page')) || 1)

  const products = useFetch(params.toString(), () =>
    getProducts({
      search: search || undefined,
      category_id: category,
      in_stock: inStock || undefined,
      page,
      page_size: PAGE_SIZE,
    }),
  )
  // The contract has no categories endpoint yet, so read them from the products
  const all = useFetch('categories', () => getProducts({ page_size: 100 }))
  const categories = [
    ...new Map<number, Category>(all.data?.items.map((p) => [p.category.id, p.category])).values(),
  ]

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema), values: { search } })

  function update(name: string, value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(name, value)
    else next.delete(name)
    if (name !== 'page') next.delete('page')
    setParams(next)
  }

  const pages = products.data ? Math.max(1, Math.ceil(products.data.total / PAGE_SIZE)) : 1
  const field = 'min-h-11 rounded-xl border border-line bg-surface px-3'

  return (
    <section className="flex flex-col gap-4">
      <div className="card bg-brand flex flex-col items-start gap-3 p-6">
        <p className="font-display text-4xl font-bold uppercase leading-none">Skip the queue.</p>
        <p className="font-semibold">Order now, pick up at SAC.</p>
        <Link to="/upload" className="btn bg-ink text-bg">Print a PDF →</Link>
      </div>
      <h1 className="text-2xl">Products</h1>

      <form role="search" onSubmit={handleSubmit((v) => update('search', v.search))} className="flex gap-2">
        <input type="search" aria-label="Search products" placeholder="Search products" className={`${field} min-w-0 flex-1`} {...register('search')} />
        <button type="submit" className="btn-primary">Search</button>
      </form>
      {errors.search && <p role="alert" className="text-danger">{errors.search.message}</p>}

      <div className="flex flex-wrap items-center gap-3">
        <select aria-label="Category" className={field} value={category ?? ''} onChange={(e) => update('category', e.target.value)}>
          <option value="">All categories</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" checked={inStock} onChange={(e) => update('in_stock', e.target.checked ? 'true' : '')} />
          In stock only
        </label>
      </div>

      {!products.data ? (
        <LoadState error={products.error} retry={products.retry} />
      ) : products.data.items.length === 0 ? (
        <div className="card bg-soft">No products found. Try a different search or filter.</div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {products.data.items.map((p) => (
            <li key={p.id} className="card flex flex-col gap-2">
              <ProductArt name={p.name} category={p.category.name} />
              <Link to={`/products/${p.id}`} className="font-display text-lg font-bold underline">{p.name}</Link>
              <p className="text-sm text-muted">{p.category.name}</p>
              <p className="text-xl font-bold">{formatPrice(p.price)}</p>
              <AddToCart product={p} available={p.is_available} />
            </li>
          ))}
        </ul>
      )}

      {pages > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-between">
          <button type="button" className="btn disabled:opacity-40" disabled={page <= 1} onClick={() => update('page', String(page - 1))}>Previous</button>
          <span>Page {page} of {pages}</span>
          <button type="button" className="btn disabled:opacity-40" disabled={page >= pages} onClick={() => update('page', String(page + 1))}>Next</button>
        </nav>
      )}
    </section>
  )
}
