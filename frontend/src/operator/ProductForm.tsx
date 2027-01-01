import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { readError } from '../api/client'
import Field from '../components/Field'
import { toPaise } from '../products/money'
import type { Category } from '../products/productsApi'
import { adjustStock } from './stockApi'
import { createProduct, updateProduct, type AdminProduct, type ProductInput } from './productAdminApi'

const schema = z.object({
  name: z.string().trim().min(2, 'Use at least 2 characters.').max(200, 'Use 200 characters or fewer.'),
  description: z.string().trim().max(2000, 'Use 2000 characters or fewer.'),
  category_id: z.string().min(1, 'Choose a category.'),
  price: z
    .string()
    .trim()
    .regex(/^\d{1,5}(\.\d{1,2})?$/, 'Enter a price, such as 55 or 55.50.')
    .refine((v) => toPaise(v) > 0, 'The price must be more than zero.'),
  is_active: z.boolean(),
  // only asked for a new product
  stock: z.string().trim().regex(/^\d{0,4}$/, 'Enter a whole number up to 9999, or leave it empty.'),
})

const twoDecimals = (price: string) => (toPaise(price) / 100).toFixed(2)
const fields = ['name', 'description', 'category_id', 'price', 'is_active'] as const

type Props = {
  categories: Category[]
  // no product means a new one
  product?: AdminProduct
  // undefined when editing and the current description can't be read
  description?: string
  onDone: (message: string) => void
}

export default function ProductForm({ categories, product, description, onDone }: Props) {
  // what the form started with, so a background refresh doesn't change the comparison
  const [original] = useState({ product, description })
  const id = product?.id ?? 'new'
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      name: product?.name ?? '',
      description: description ?? '',
      category_id: product ? String(product.category.id) : '',
      price: product?.price ?? '',
      is_active: product?.is_active ?? true,
      stock: '',
    },
  })

  const onSubmit = handleSubmit(async ({ stock, ...values }) => {
    const input: ProductInput = { ...values, category_id: Number(values.category_id), price: twoDecimals(values.price) }
    try {
      const before = original.product
      if (!before) {
        const created = await createProduct(input)
        if (Number(stock) === 0) {
          onDone(`Added ${created.name}. It has no stock yet; add it in Inventory.`)
          return
        }
        // The contract only changes stock through a restock record
        try {
          await adjustStock({ product_id: created.id, change: Number(stock), reason: 'restock' })
          onDone(`Added ${created.name} with stock ${Number(stock)}.`)
        } catch (e) {
          // the product exists now, so don't let the form add it twice
          onDone(`Added ${created.name}, but its stock wasn’t saved. ${readError(e).message} Check it in Inventory.`)
        }
        return
      }
      const changes: Partial<ProductInput> = {}
      if (input.name !== before.name) changes.name = input.name
      if (input.category_id !== before.category.id) changes.category_id = input.category_id
      if (input.price !== before.price) changes.price = input.price
      if (input.is_active !== before.is_active) changes.is_active = input.is_active
      if (original.description === undefined ? input.description !== '' : input.description !== original.description) {
        changes.description = input.description
      }
      if (Object.keys(changes).length > 0) await updateProduct(before.id, changes)
      onDone(`Saved ${input.name}.`)
    } catch (e) {
      const { message, details } = readError(e)
      let shown = false
      for (const detail of details) {
        const field = fields.find((f) => f === detail.field)
        if (field) {
          setError(field, { message: detail.message })
          shown = true
        }
      }
      if (!shown) setError('root', { message })
    }
  })

  const box = 'rounded-xl border border-line bg-surface px-3 font-normal'

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
      <Field id={`name-${id}`} label="Name" error={errors.name?.message} {...register('name')} />
      <label className="flex flex-col gap-1 font-semibold">
        Category
        <select className={`min-h-11 ${box}`} {...register('category_id')}>
          <option value="">Choose one</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </label>
      {errors.category_id && <p className="text-sm text-danger">{errors.category_id.message}</p>}
      <Field id={`price-${id}`} label="Price in rupees" inputMode="decimal" error={errors.price?.message} {...register('price')} />
      {!product && (
        <Field id="stock-new" label="Starting stock (optional)" inputMode="numeric" error={errors.stock?.message} {...register('stock')} />
      )}
      <label className="flex flex-col gap-1 font-semibold">
        Description (optional)
        <textarea rows={3} className={`py-2 ${box}`} {...register('description')} />
      </label>
      {product && description === undefined && <p className="text-sm text-muted">Leave the description empty to keep the current one.</p>}
      {errors.description && <p className="text-sm text-danger">{errors.description.message}</p>}
      <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" {...register('is_active')} />
        On sale
      </label>
      {errors.root && <p role="alert" className="text-danger">{errors.root.message}</p>}
      <button type="submit" className="btn-primary" disabled={isSubmitting}>
        {isSubmitting ? 'Saving…' : product ? 'Save changes' : 'Add product'}
      </button>
    </form>
  )
}
