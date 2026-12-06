import { GameIcon } from './artwork'
import { useContext } from 'react'
import { CharacterIcons } from './iconContext'
import { NumberInput, Select } from '@mantine/core'
import type { Named } from './catalog'
type PickerItem = Named & { disabled?: boolean; variant?: string }
interface PickerGroup {
  group: string
  items: PickerItem[]
}

export function Picker({
  label,
  items,
  id,
  onPick,
  placeholder,
  disabled = false
}: Readonly<{
  label: string
  items: PickerItem[] | PickerGroup[]
  id: number | null
  onPick: (id: number) => void
  placeholder?: string
  disabled?: boolean
}>) {
  const names = new Set<string>(),
    duplicates = new Set<string>()
  const icons = useContext(CharacterIcons)?.icons
  const iconIds = new Map<number, number>()
  for (const item of items.flatMap((entry) => ('group' in entry ? entry.items : [entry]))) {
    if (item.iconId !== undefined) iconIds.set(item.id, item.iconId)
    if (names.has(item.name)) duplicates.add(item.name)
    names.add(item.name)
  }
  const icon = id === null ? undefined : iconIds.get(id)
  const occurrences = new Map<string, number>()
  const toOption = (item: PickerItem, group?: string) => {
    let optionLabel = item.name
    if (duplicates.has(optionLabel)) {
      const context = item.variant ?? group
      if (context) optionLabel += ' · ' + context
      const count = (occurrences.get(optionLabel) ?? 0) + 1
      occurrences.set(optionLabel, count)
      if (!context || count > 1) optionLabel += ' · Option ' + String(count)
    }
    return { value: String(item.id), disabled: item.disabled, label: optionLabel }
  }
  return (
    <Select
      label={label}
      placeholder={placeholder ?? 'Choose…'}
      searchable
      disabled={disabled}
      leftSection={icon !== undefined && icons?.has(icon) ? <GameIcon id={icon} size={22} /> : undefined}
      nothingFoundMessage='No matching entries'
      limit={75}
      renderOption={({ option }) => (
        <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
          <GameIcon id={iconIds.get(Number(option.value))} />
          {option.label}
        </span>
      )}
      data={items.map((entry) =>
        'group' in entry ? { group: entry.group, items: entry.items.map(item => toOption(item, entry.group)) } : toOption(entry)
      )}
      value={id === null ? null : String(id)}
      onChange={(v) => {
        if (v !== null) onPick(Number(v))
      }}
    />
  )
}
export function Amount({
  label,
  value,
  change,
  max,
  placeholder,
  disabled = false
}: Readonly<{
  label: string
  max?: number
  value?: number | null
  change: (v: number | undefined) => void
  placeholder?: string
  disabled?: boolean
}>) {
  return (
    <NumberInput
      label={label}
      value={value ?? ''}
      min={0}
      max={max}
      clampBehavior={max === undefined ? undefined : 'strict'}
      allowNegative={false}
      allowDecimal={false}
      disabled={disabled}
      placeholder={placeholder ?? 'Unconfirmed'}
      onChange={(v) => {
        change(typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? Math.min(v, max ?? v) : undefined)
      }}
    />
  )
}
