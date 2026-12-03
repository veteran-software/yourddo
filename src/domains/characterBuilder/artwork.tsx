import { useContext, type ReactNode } from 'react'
import { CharacterIcons } from './iconContext'
export function GameIcon({ id, size = 24, fallback = null }: { id?: number; size?: number; fallback?: ReactNode }) {
  const src = useContext(CharacterIcons)?.icons.get(id ?? -1)
  return src ? (
    <img
      alt=''
      src={src}
      width={size}
      height={size}
      style={{ objectFit: 'contain', borderRadius: 2, verticalAlign: 'middle', flexShrink: 0 }}
    />
  ) : (
    fallback
  )
}
