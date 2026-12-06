import { useEffect, useEffectEvent, useRef, useState } from 'react'

export const unsavedPlannerMessage =
  'Changes could not be saved in this browser. Retry saving or download a backup before leaving.'

export function usePlannerAutosave<T>(value: T | null, save: (value: T) => boolean | Promise<boolean>) {
  const [saveFailed, setSaveFailed] = useState(false)
  const request = useRef(0)
  async function persist(snapshot: T) {
    const id = ++request.current
    const saved = await save(snapshot)
    if (request.current === id) setSaveFailed(!saved)
  }
  const autosave = useEffectEvent(persist)
  useEffect(() => {
    if (value !== null) void autosave(value)
  }, [value])

  useEffect(() => {
    if (!saveFailed) return
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => {
      window.removeEventListener('beforeunload', beforeUnload)
    }
  }, [saveFailed])

  return {
    saveFailed,
    retrySave: () => {
      if (value !== null) void persist(value)
    }
  }
}
