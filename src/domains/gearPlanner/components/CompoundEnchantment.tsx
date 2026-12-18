import type { ReactNode } from 'react'
import { keyedEntries } from '../../../shared/ui/keyedEntries'
import type { GearPlannerEffect } from '../gearPlanner.types'
import { formatGearPlannerSetEffect } from '../sets'

export default function CompoundEnchantment<T extends { effect: GearPlannerEffect }>({
  name,
  entries,
  render
}: Readonly<{
  name: string
  entries: readonly T[]
  render: (entry: T, label: string) => ReactNode
}>) {
  return (
    <>
      <strong>{name}</strong>
      <ul style={{ margin: 0, paddingInlineStart: '1.25em' }}>
        {keyedEntries(entries, (entry) => entry.effect.name).map(({ key, value }) => {
          const { effect } = value
          if (effect.procLines)
            return keyedEntries(effect.procLines).map((line) => (
              <li key={key + line.key}>{render(value, line.value)}</li>
            ))
          const modifier = String(effect.modifier ?? '')
          const label = formatGearPlannerSetEffect({
            ...effect,
            name: effect.name.replace(/^Skill: /, ''),
            modifier: /^\d/.test(modifier) ? '+' + modifier : effect.modifier
          })
          return <li key={key}>{render(value, label)}</li>
        })}
      </ul>
    </>
  )
}
