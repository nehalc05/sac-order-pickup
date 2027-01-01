const LABELS: Record<string, string> = {
  pending_payment: 'Awaiting payment',
  payment_failed: 'Payment failed',
  cancelled: 'Cancelled',
  paid: 'Paid',
  refund_required: 'Refund required',
  preparing: 'Preparing',
  ready: 'Ready for pickup',
  collected: 'Collected',
}

export default function StatusBadge({ status }: { status: string }) {
  return (
    <span className="inline-flex rounded-full border border-line bg-soft px-3 py-1 text-sm font-semibold">
      {LABELS[status] ?? status}
    </span>
  )
}
