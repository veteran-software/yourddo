import { type CharacterSettings, violatesDruidicOath } from '../character'
import { Select, SimpleGrid, Stack, Text } from '@mantine/core'
import {
  describeEssenceEffectTrait,
  essenceEffectDisplayName,
  formatResolvedEffectModifier,
  resolveEnhancementEffects
} from '../../essenceCrafting/enhancementEffects.ts'
import type { EssenceCraftingData, EssenceEnhancement } from '../../essenceCrafting/essenceCrafting.types.ts'
import {
  type GearPlannerEssenceCraftingConfiguration,
  essenceBaseTraitOptions,
  gearPlannerEssenceCraftingMaterials,
  getGearPlannerEssenceCraftingLevel,
  getGearPlannerEssenceEnhancementChoices,
  hasGearPlannerEssenceExtraSlot
} from '../essenceCrafting.ts'
import type { GearPlannerCurse, GearPlannerItem } from '../gearPlanner.types.ts'

interface EssenceCraftingSelectorProps {
  character: CharacterSettings
  item: GearPlannerItem
  data: EssenceCraftingData
  configuration: GearPlannerEssenceCraftingConfiguration
  curse: GearPlannerCurse | null
  onMinimumLevelChange: (minimumLevel: number) => void
  onMaterialChange: (material: string) => void
  onBaseTraitChange: (baseTrait: GearPlannerEssenceCraftingConfiguration['baseTrait']) => void
  onAffixChange: (position: 'prefix' | 'suffix' | 'extra', enhancementId: string | null) => void
}

const effectLabel = (data: EssenceCraftingData, enhancement: EssenceEnhancement, effectiveLevel: number): string => {
  if (effectiveLevel < enhancement.minimumItemLevel) return enhancement.displayName
  const resolved = resolveEnhancementEffects(data, enhancement.id, effectiveLevel)
  if (resolved.status !== 'resolved') return enhancement.displayName
  const effects = resolved.effects.map((entry) => {
    const { modifier, bonusType } = entry
    const value = formatResolvedEffectModifier(modifier)
    return `${essenceEffectDisplayName(entry)}${value ? ' ' + value : ''}${bonusType ? ' (' + bonusType.displayName + ')' : ''}`
  })
  return effects.length ? `${enhancement.displayName} (${effects.join('; ')})` : enhancement.displayName
}

const withSelectedOption = (
  data: EssenceCraftingData,
  choices: readonly EssenceEnhancement[],
  selectedId: string | null,
  effectiveLevel: number
) => {
  const selected = selectedId === null ? undefined : data.indexes.enhancementById.get(selectedId)
  const allChoices = selected && !choices.some(({ id }) => id === selected.id) ? [...choices, selected] : choices
  return allChoices.map((enhancement) => ({
    value: enhancement.id,
    label: effectLabel(data, enhancement, effectiveLevel)
  }))
}

const EffectDetails = ({
  data,
  enhancementId,
  effectiveLevel,
  placement
}: {
  data: EssenceCraftingData
  enhancementId: string | null
  effectiveLevel: number
  placement: { position: 'prefix' | 'suffix' | 'extra'; itemCategoryId: string }
}) => {
  if (!enhancementId) return null
  const enhancement = data.indexes.enhancementById.get(enhancementId)
  if (!enhancement || effectiveLevel < enhancement.minimumItemLevel) return null
  const resolved = resolveEnhancementEffects(data, enhancementId, effectiveLevel, placement)
  if (resolved.status !== 'resolved') return null
  return (
    <Stack gap={1}>
      {resolved.effects.map((entry) => {
        const { effect, modifier, bonusType, trait } = entry
        const formattedModifier = formatResolvedEffectModifier(modifier)
        const condition = describeEssenceEffectTrait(trait)
        return (
          <Text key={effect.id + condition} c='dimmed' size='xs'>
            {essenceEffectDisplayName(entry)}
            {formattedModifier ? ` ${formattedModifier}` : ''}
            {bonusType ? ` (${bonusType.displayName})` : ''}
            {condition ? ' · ' + condition : ''}
          </Text>
        )
      })}
    </Stack>
  )
}

const EssenceCraftingSelector = ({
  character,
  item,
  data,
  configuration,
  curse,
  onMinimumLevelChange,
  onMaterialChange,
  onBaseTraitChange,
  onAffixChange
}: EssenceCraftingSelectorProps) => {
  const effectiveLevel = getGearPlannerEssenceCraftingLevel(data, configuration, curse)
  const prefix = getGearPlannerEssenceEnhancementChoices(data, item, configuration, curse, 'prefix')
  const suffix = getGearPlannerEssenceEnhancementChoices(data, item, configuration, curse, 'suffix')
  const extra = getGearPlannerEssenceEnhancementChoices(data, item, configuration, curse, 'extra')
  const itemCategoryId = item.essenceCrafting?.itemCategoryId ?? ''
  const baseTraitOptions = essenceBaseTraitOptions(item)
  const { minimum, maximum } = data.rules.supportedItemLevels
  const minimumLevels = Array.from({ length: maximum - minimum + 1 }, (_, index) => {
    const value = minimum + index
    return { value: String(value), label: String(value) }
  })

  return (
    <Stack gap='xs' pt='xs' data-testid={`essence-crafting-${item.id}`}>
      <Text c='blue' fw={600} size='xs'>
        Essence Crafting · effective ML {effectiveLevel}
      </Text>
      <SimpleGrid minColWidth='min(100%, 8.5rem)' autoFlow='auto-fit' spacing='xs'>
        <Select
          size='xs'
          label='Essence ML'
          data={minimumLevels}
          value={String(configuration.minimumLevel)}
          allowDeselect={false}
          onChange={(value) => {
            const minimumLevel = Number(value)
            if (Number.isInteger(minimumLevel)) onMinimumLevelChange(minimumLevel)
          }}
        />
        {baseTraitOptions.length > 0 && (
          <Select
            size='xs'
            label={itemCategoryId === 'weapon' ? 'Weapon damage type' : 'Armor spell failure'}
            placeholder='Unspecified'
            clearable
            data={[...baseTraitOptions]}
            value={configuration.baseTrait ?? null}
            onChange={(value) => {
              onBaseTraitChange(baseTraitOptions.find((option) => option.value === value)?.value)
            }}
          />
        )}
        <Select
          size='xs'
          label='Material'
          placeholder='None'
          clearable
          data={gearPlannerEssenceCraftingMaterials.map((material) => ({
            value: material,
            label: material,
            disabled: violatesDruidicOath(character, item, material)
          }))}
          value={configuration.material || null}
          onChange={(material) => {
            onMaterialChange(material ?? '')
          }}
        />
      </SimpleGrid>
      <Stack gap={3}>
        <Select
          size='xs'
          label='Prefix'
          placeholder='Choose a prefix'
          searchable
          clearable
          data={withSelectedOption(data, prefix, configuration.prefixId, effectiveLevel)}
          value={configuration.prefixId}
          onChange={(enhancementId) => {
            onAffixChange('prefix', enhancementId)
          }}
        />
        <EffectDetails
          data={data}
          enhancementId={configuration.prefixId}
          effectiveLevel={effectiveLevel}
          placement={{ position: 'prefix', itemCategoryId }}
        />
      </Stack>
      <Stack gap={3}>
        <Select
          size='xs'
          label='Suffix'
          placeholder='Choose a suffix'
          searchable
          clearable
          data={withSelectedOption(data, suffix, configuration.suffixId, effectiveLevel)}
          value={configuration.suffixId}
          onChange={(enhancementId) => {
            onAffixChange('suffix', enhancementId)
          }}
        />
        <EffectDetails
          data={data}
          enhancementId={configuration.suffixId}
          effectiveLevel={effectiveLevel}
          placement={{ position: 'suffix', itemCategoryId }}
        />
      </Stack>
      {hasGearPlannerEssenceExtraSlot(configuration) && extra.length > 0 ? (
        <Stack gap={3}>
          <Select
            size='xs'
            label='Mark of House Cannith / Extra'
            placeholder='Choose an extra'
            searchable
            clearable
            data={withSelectedOption(data, extra, configuration.extraId, effectiveLevel)}
            value={configuration.extraId}
            onChange={(enhancementId) => {
              onAffixChange('extra', enhancementId)
            }}
          />
          <EffectDetails
            data={data}
            enhancementId={configuration.extraId}
            effectiveLevel={effectiveLevel}
            placement={{ position: 'extra', itemCategoryId }}
          />
        </Stack>
      ) : null}
    </Stack>
  )
}

export default EssenceCraftingSelector
