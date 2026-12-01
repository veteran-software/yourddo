import { Tooltip, type TooltipProps } from '@mantine/core'
import { useCallback, useState } from 'react'
import styles from './builder.module.css'

export function BuilderTooltip({ rich = false, label, interactive, ...props }: TooltipProps & { rich?: boolean }) {
  const [scrollable, setScrollable] = useState(false)
  const measureContent = useCallback((element: HTMLDivElement | null) => {
    if (!element) return
    const body = element.querySelector('.' + styles.tipBody) ?? element
    const measure = () => {
      setScrollable(body.scrollHeight > body.clientHeight)
    }
    measure()
    const resize = new ResizeObserver(measure)
    resize.observe(body)
    return () => {
      resize.disconnect()
      setScrollable(false)
    }
  }, [])

  return (
    <Tooltip
      multiline
      withArrow
      openDelay={250}
      events={{ hover: true, focus: true, touch: false }}
      classNames={{ tooltip: rich ? styles.nodeTooltip : styles.compactTooltip }}
      interactive={scrollable || interactive}
      label={
        <div ref={measureContent} className={rich ? undefined : styles.tipBody}>
          {label}
        </div>
      }
      {...props}
    />
  )
}
