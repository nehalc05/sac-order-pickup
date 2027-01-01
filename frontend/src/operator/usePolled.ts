import { useEffect, useState } from 'react'
import { readError } from '../api/client'

// Reloads every 15 seconds, keeping what is on screen while it does.
// `key` must change whenever the request changes.
export function usePolled<T>(key: string, load: () => Promise<T>) {
  const [state, setState] = useState<{ key: string; data?: T; error?: string }>({ key })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>

    async function read() {
      try {
        const data = await load()
        if (!cancelled) setState({ key, data })
      } catch (e) {
        const error = readError(e).message
        if (!cancelled) setState((old) => ({ key, data: old.key === key ? old.data : undefined, error }))
      }
      if (!cancelled) timer = setTimeout(read, 15000)
    }

    void read()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // `load` is a new function on every render, so the key drives reloading
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt])

  const current = state.key === key ? state : undefined
  return {
    data: current?.data,
    error: current?.error,
    refresh: () => setAttempt((n) => n + 1),
    replace: (data: T) => {
      setState({ key, data })
      setAttempt((n) => n + 1)
    },
  }
}
