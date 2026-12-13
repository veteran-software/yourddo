import { NativeSelect } from '@mantine/core'
import { supportsSeasonSearch } from '../trove'
import { useTroveInventory } from '../troveContext'
import { upgradeAugmentModes, type UpgradeAugmentMode } from '../upgradeAugments'

export default function UpgradeAugmentFilter({
  value,
  onChange
}: Readonly<{ value: UpgradeAugmentMode; onChange: (mode: UpgradeAugmentMode) => void }>) {
  const { inventory } = useTroveInventory()
  const hasTroveV5 = supportsSeasonSearch(inventory)
  return (
    <NativeSelect
      label='Augments'
      description={hasTroveV5 ? undefined : 'Import Trove v5 inventory for this setup to search owned augments.'}
      data={[
        { value: 'all', label: 'All augments' },
        { value: 'none', label: 'Exclude augments' },
        { value: 'owned', label: 'Owned augments only', disabled: !hasTroveV5 }
      ]}
      value={value}
      onChange={(event) => {
        const mode = upgradeAugmentModes.find((option) => option === event.currentTarget.value)
        if (mode) onChange(mode)
      }}
    />
  )
}
