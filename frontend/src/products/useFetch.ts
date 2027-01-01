import { useEffect, useState } from 'react'
import { readError } from '../api/client'

type Result<T> = { key: string; data?: T; error?: string; code?: string }

// `key` must change whenever the request changes
export function useFetch<T>(key: string, load: () => Promise<T>) {
  const [result, setResult] = useState<Result<T>>()
  const [attempt, setAttempt] = useState(0)
  const fullKey = `${key}#${attempt}`

  useEffect(() => {
    let cancelled = false
    load()
      .then((data) => {
        if (!cancelled) setResult({ key: fullKey, data })
      })
      .catch((e) => {
        const { message, code } = readError(e)
        if (!cancelled) setResult({ key: fullKey, error: message, code })
      })
    return () => {
      cancelled = true
    }
    // `load` is a new function on every render, so the key drives reloading
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullKey])

  const current = result?.key === fullKey ? result : undefined
  return { ...current, loading: !current, retry: () => setAttempt((n) => n + 1) }
}
