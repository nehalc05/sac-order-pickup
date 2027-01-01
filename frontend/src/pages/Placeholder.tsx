export default function Placeholder({ title }: { title: string }) {
  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-3xl">{title}</h1>
      <div className="card bg-soft">This page isn’t built yet.</div>
    </section>
  )
}
