export default function LoadState({ error, retry }: { error?: string; retry: () => void }) {
  if (!error) return <p role="status">Loading…</p>

  return (
    <div className="card flex flex-col items-start gap-3">
      <p role="alert">{error}</p>
      <button type="button" className="btn-primary" onClick={retry}>Try again</button>
    </div>
  )
}
