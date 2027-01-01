import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { addCartItem, listProducts, toApiError } from '../api/client'
import type { ApiError, ProductList } from '../api/client'
import ApiErrorNotice from '../components/ApiErrorNotice'
import { useAuth } from '../auth/useAuth'

export default function Products() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [data, setData] = useState<ProductList | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<ApiError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [inStock, setInStock] = useState(false)
  const [page, setPage] = useState(1)
  const [addingId, setAddingId] = useState<number | null>(null)

  const fetchProducts = useCallback(
    () =>
      listProducts({
        search: search || undefined,
        in_stock: inStock ? true : undefined,
        page,
        page_size: 20,
      }),
    [search, inStock, page],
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

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPage(1)
    setSearch(searchInput.trim())
  }

  async function handleAdd(productId: number, name: string) {
    if (!user || user.role !== 'student') {
      navigate('/login', { state: { from: '/' } })
      return
    }
    setError(null)
    setNotice(null)
    setAddingId(productId)
    try {
      const cart = await addCartItem(productId, 1)
      setNotice(`Added ${name}. Cart now has ${cart.item_count} item(s).`)
    } catch (caught) {
      const apiError = toApiError(caught)
      setError(apiError)
      if (apiError.code === 'NOT_AUTHENTICATED') {
        navigate('/login', { state: { from: '/' } })
      }
    } finally {
      setAddingId(null)
    }
  }

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-3xl">Products</h1>
        <Link to="/upload" className="btn border border-line bg-surface">Print a PDF</Link>
      </div>

      <form className="card flex flex-col gap-3" onSubmit={handleSearch}>
        <label className="flex flex-col gap-1">
          Search products
          <input
            className="min-h-11 rounded-xl border border-line bg-surface px-4"
            type="search"
            value={searchInput}
            maxLength={100}
            onChange={(event) => setSearchInput(event.target.value)}
          />
        </label>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={inStock}
              onChange={(event) => {
                setPage(1)
                setInStock(event.target.checked)
              }}
            />
            In stock only
          </label>
          <button className="btn btn-primary" type="submit">Search</button>
        </div>
      </form>

      <ApiErrorNotice error={error} />
      {notice && <p role="status" className="card bg-soft">{notice}</p>}
      {loading && <p>Loading products...</p>}
      {!loading && data && data.items.length === 0 && <p className="card">No products found.</p>}

      {!loading && data && data.items.length > 0 && (
        <ul className="flex flex-col gap-3">
          {data.items.map((product) => (
            <li key={product.id} className="card flex flex-col gap-2">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <Link to={`/products/${product.id}`} className="font-semibold underline">
                    {product.name}
                  </Link>
                  <p className="text-sm text-muted">{product.category.name}</p>
                </div>
                <p className="font-semibold">₹{product.price}</p>
              </div>
              <p className="text-sm text-muted">
                {product.is_available ? `${product.stock_quantity} in stock` : 'Currently unavailable'}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!product.is_available || addingId === product.id}
                  onClick={() => void handleAdd(product.id, product.name)}
                >
                  {addingId === product.id ? 'Adding...' : 'Add to cart'}
                </button>
                <Link to={`/products/${product.id}`} className="btn border border-line bg-surface">Details</Link>
              </div>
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
