import type { ReactNode } from 'react'
import { GameIcon } from './artwork'
import styles from './builder.module.css'

export function TooltipHeader({
  title,
  subtitle,
  icon,
  fallback,
  children
}: Readonly<{
  title: string
  subtitle: string
  icon?: number
  fallback: ReactNode
  children?: ReactNode
}>) {
  return (
    <div className={styles.tipHeader}>
      <span className={styles.tipArt}>
        <GameIcon id={icon} size={36} fallback={fallback} />
      </span>
      <div className={styles.tipTitle}>
        <small>{subtitle}</small>
        <strong>{title}</strong>
      </div>
      {children}
    </div>
  )
}
