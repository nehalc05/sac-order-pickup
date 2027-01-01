import type { ApiError, ApiErrorDetail } from '../api/client'

function detailText(detail: ApiErrorDetail): string {
  if (detail.message) {
    return detail.field ? `${detail.field}: ${detail.message}` : detail.message
  }
  if (detail.name !== undefined) {
    return `${detail.name}: requested ${detail.requested ?? 0}, available ${detail.available ?? 0}`
  }
  if (detail.product_id !== undefined) {
    return `Product ${detail.product_id}`
  }
  return 'Invalid value.'
}

export default function ApiErrorNotice({ error }: { error: ApiError | null }) {
  if (!error) return null
  return (
    <div role="alert" className="card border-red-400 flex flex-col gap-1" data-error-code={error.code}>
      <p>{error.message}</p>
      {error.details.length > 0 && (
        <ul className="list-disc pl-5">
          {error.details.map((detail, index) => (
            <li key={`${detail.product_id ?? detail.field ?? 'detail'}:${index}`}>{detailText(detail)}</li>
          ))}
        </ul>
      )}
    </div>
  )
}
