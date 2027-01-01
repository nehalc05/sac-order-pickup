import { Link, useParams } from 'react-router-dom'
import AddToCart from '../components/AddToCart'
import LoadState from '../components/LoadState'
import { formatPrice } from '../products/money'
import { getProduct } from '../products/productsApi'
import { useFetch } from '../products/useFetch'

export default function ProductPage() {
  const { id = '' } = useParams()
  const { data, error, code, retry } = useFetch(id, () => getProduct(id))

  return (
    <section className="flex flex-col items-start gap-4">
      <Link to="/shop" className="underline">Back to products</Link>
      {code === 'NOT_FOUND' ? (
        <h1 className="text-2xl">This product isn’t available.</h1>
      ) : !data ? (
        <LoadState error={error} retry={retry} />
      ) : (
        <>
          <h1 className="text-3xl">{data.name}</h1>
          <p className="text-muted">{data.category.name}</p>
          <p className="text-2xl font-bold">{formatPrice(data.price)}</p>
          <p>{data.description}</p>
          <AddToCart product={data} available={data.is_available} />
        </>
      )}
    </section>
  )
}
