import { useEffect, useRef, useState } from 'react'
import type { Tree } from './catalog'
import styles from './builder.module.css'

interface Link {
  key: string
  x: number
  y: number
  angle: number
}

export function TreeLinks({ tree }: { tree: Tree }) {
  const svg = useRef<SVGSVGElement>(null)
  const [links, setLinks] = useState<Link[]>([])
  useEffect(() => {
    const overlay = svg.current
    const grid = overlay?.parentElement
    if (!overlay || !grid) return
    function measure() {
      if (!overlay || !grid) return
      const bounds = overlay.getBoundingClientRect()
      const icons = new Map(
        Array.from(
          grid.querySelectorAll<HTMLElement>('[data-tree-location]'),
          (el) =>
            [
              Number(el.dataset.treeLocation),
              { icon: el.getBoundingClientRect(), button: (el.closest('button') ?? el).getBoundingClientRect() }
            ] as const
        )
      )
      const measured: Link[] = []
      for (const node of tree.nodes) {
        if (node.tier === 0) continue
        const to = icons.get(node.location)
        if (!to) continue
        for (const loc of node.prerequisiteLocations ?? []) {
          const from = icons.get(loc)
          if (!from) continue
          const horizontal = Math.abs(to.icon.top - from.icon.top) < 1
          const right = to.icon.left > from.icon.left
          const up = to.icon.top < from.icon.top
          // Include the upper node's rank counter when centering a vertical link.
          const x = horizontal
            ? (right ? from.icon.right + to.icon.left : from.icon.left + to.icon.right) / 2
            : (from.icon.left + from.icon.width / 2 + to.icon.left + to.icon.width / 2) / 2
          const y = horizontal
            ? from.icon.top + from.icon.height / 2
            : (up ? to.button.bottom + from.icon.top : from.button.bottom + to.icon.top) / 2
          measured.push({
            key: String(loc) + '-' + String(node.location),
            x: x - bounds.left,
            y: y - bounds.top,
            angle: horizontal ? (right ? 0 : 180) : up ? -90 : 90
          })
        }
      }
      setLinks(measured)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(grid)
    return () => {
      observer.disconnect()
    }
  }, [tree])

  return (
    <svg ref={svg} aria-hidden='true' focusable='false' className={styles.treeLinks}>
      {links.map(({ key, x, y, angle }) => (
        <path
          key={key}
          transform={`translate(${String(x)} ${String(y)}) rotate(${String(angle)})`}
          d={angle === 0 || angle === 180 ? 'M-3 -1.5H-1V-4L3 0 -1 4V1.5H-3Z' : 'M-5 -2H-1V-5L5 0 -1 5V2H-5Z'}
          fill='currentColor'
          stroke='#f0ebe2'
          strokeWidth='0.85'
          strokeLinejoin='round'
        />
      ))}
    </svg>
  )
}
