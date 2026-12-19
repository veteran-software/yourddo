import type { EssenceEffectTrait } from './essenceCrafting.types'

export const essenceWeaponDamageOptions = [
  { value: 'bludgeoning-damage', label: 'Bludgeoning' },
  { value: 'other-damage', label: 'Other damage type' }
] as const
export const essenceArmorSpellFailureOptions = [
  { value: 'arcane-spell-failure', label: 'Has arcane spell failure' },
  { value: 'no-arcane-spell-failure', label: 'No arcane spell failure' }
] as const

export type EssenceBaseTrait = (
  typeof essenceWeaponDamageOptions | typeof essenceArmorSpellFailureOptions
)[number]['value']

export const weaponForms = [
  { value: 'melee-weapon', label: 'Melee' },
  { value: 'ranged-weapon', label: 'Ranged or thrown' }
] as const
export const armorTypes = ['Cloth', 'Light', 'Medium', 'Heavy', 'Docent'] as const

export interface ItemTraits {
  armorType?: (typeof armorTypes)[number]
  form?: (typeof weaponForms)[number]['value']
  baseTrait?: EssenceBaseTrait
}

export function readItemTraits(slot: string, value: unknown): ItemTraits | undefined {
  if (!value || typeof value !== 'object') return
  const base = 'baseTrait' in value ? value.baseTrait : undefined
  if (slot === 'armor') {
    const armorType = armorTypes.find((type) => 'armorType' in value && type === value.armorType)
    const baseTrait = essenceArmorSpellFailureOptions.find((option) => option.value === base)?.value
    if (armorType || baseTrait) return { ...(armorType && { armorType }), ...(baseTrait && { baseTrait }) }
  }
  if (slot === 'main-hand' || slot === 'off-hand' || slot.endsWith('-collar')) {
    const form = weaponForms.find((option) => 'form' in value && option.value === value.form)?.value
    const baseTrait = essenceWeaponDamageOptions.find((option) => option.value === base)?.value
    if (form || baseTrait) return { ...(form && { form }), ...(baseTrait && { baseTrait }) }
  }
}

export function armorDefault(type: string | null) {
  if (!type) return undefined
  return type === 'Cloth' || type === 'Docent' ? 'no-arcane-spell-failure' : 'arcane-spell-failure'
}

export function matchesEffectTrait(
  trait: EssenceEffectTrait | undefined,
  { form, baseTrait }: ItemTraits,
  includeUnknown: boolean
) {
  const matches = (key: string, required: boolean) => {
    if (key === 'melee-weapon' || key === 'ranged-weapon') return form ? (key === form) === required : includeUnknown
    if (key === 'bludgeoning-damage' && baseTrait === 'other-damage') return !required
    if (key === 'arcane-spell-failure' && baseTrait === 'no-arcane-spell-failure') return !required
    return key === baseTrait ? required : includeUnknown
  }
  return (
    trait?.requires?.every(({ key }) => matches(key, true)) !== false &&
    trait?.excludes?.every(({ key }) => matches(key, false)) !== false
  )
}
