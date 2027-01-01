import { Link, useLocation } from 'react-router-dom'

export default function Placeholder({ title }: { title: string }) {
  const home = useLocation().pathname.startsWith('/operator') ? '/operator' : '/'

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-3xl">{title}</h1>
      <div className="card bg-soft flex flex-col items-start gap-3">
        <p>{title === 'Sales' ? 'Sales summaries aren’t available yet.' : 'There’s nothing at this address.'}</p>
        <Link to={home} className="btn-primary">{home === '/' ? 'Go to the shop' : 'Go to orders'}</Link>
      </div>
    </section>
  )
}
