import { useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

export function useCraftingPermalink<T>(key: string, encode: (value: T) => string, setValue: (value: T) => void) {
  const { search, hash } = useLocation()
  const navigate = useNavigate()
  const permalink = new URLSearchParams(search).get(key)
  const edit = useCallback((value: T) => {
    setValue(value)
    if (permalink === null) return
    const params = new URLSearchParams(search)
    params.set(key, encode(value))
    void navigate({ search: params.toString(), hash }, { replace: true })
  }, [encode, hash, key, navigate, permalink, search, setValue])
  return { permalink, edit }
}
