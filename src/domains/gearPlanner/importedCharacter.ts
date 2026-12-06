import { weaponAllowsCentering } from '../characterBuilder/centeredWeapons'
import { gearPlannerCharacterSlots } from './gearPlanner.types'
import { abilityModifier, resolveCore, isCoreProfile, type CoreProfile } from '../characterBuilder/coreStats'
import { abilities } from '../characterBuilder/model'
import {
  aggregateEffectSummary,
  effectAmount,
  normalizeBonusType,
  normalizeEffectName,
  type GearPlannerEffectSource
} from './effects'
import type { GearPlannerEquipment } from './planner'
import type { GearOwner } from './character'
import { objectiveEffect } from './statObjectives'

type Ability = (typeof abilities)[number]
export interface BuildModifier {
  stat: string
  source: string
  value: number
  bonus?: string
  percent?: boolean
  mediumArmor?: boolean
}
export interface ImportedCharacter {
  core?: CoreProfile
  sourceId?: number
  sourceGeneration?: string
  name: string
  untrainedSkills?: string[]
  trainedLevel?: number
  level: number
  classes: string
  modifiers: BuildModifier[]
  abilityModifiers: { stat: string; ability: Ability; times: number; armorCheckPenaltyMultiplier?: number }[]
  issues?: { level: number; reason: string; selection?: string }[]
  skipped: number
}

const abilityNames = new Set(abilities.map(normalizeEffectName))
export const poolStats = new Set(['Maximum Hit Points', 'Maximum Spell Points'])

export function isImportedCharacter(value: unknown): value is ImportedCharacter {
  if (!value || typeof value !== 'object') return false
  const s = value as Partial<ImportedCharacter>
  const text = (v: unknown) => typeof v === 'string' && Boolean(v.trim())
  return (
    (s.core === undefined || isCoreProfile(s.core)) &&
    (s.sourceId === undefined || (Number.isSafeInteger(s.sourceId) && s.sourceId > 0)) &&
    (s.sourceGeneration === undefined || text(s.sourceGeneration)) &&
    text(s.name) &&
    text(s.classes) &&
    (s.untrainedSkills === undefined || (Array.isArray(s.untrainedSkills) && s.untrainedSkills.every(text))) &&
    Number.isInteger(s.level) &&
    Number(s.level) >= 1 &&
    Number(s.level) <= 36 &&
    (s.trainedLevel === undefined || (Number.isInteger(s.trainedLevel) && s.trainedLevel >= 1 && s.trainedLevel <= Number(s.level))) &&
    Number.isSafeInteger(s.skipped) &&
    Number(s.skipped) >= 0 &&
    (s.issues === undefined ||
      (Array.isArray(s.issues) &&
        s.issues.length === s.skipped &&
        s.issues.every(
          (issue) =>
            issue &&
            Number.isInteger(issue.level) &&
            issue.level >= 1 &&
            issue.level <= Number(s.level) &&
            text(issue.reason) &&
            (issue.selection === undefined || text(issue.selection))
        ))) &&
    Array.isArray(s.modifiers) &&
    s.modifiers.every(
      (m) =>
        m &&
        text(m.stat) &&
        text(m.source) &&
        Number.isFinite(m.value) &&
        (m.bonus === undefined || text(m.bonus)) &&
        (m.percent === undefined || typeof m.percent === 'boolean') &&
        (m.mediumArmor === undefined || typeof m.mediumArmor === 'boolean')
    ) &&
    Array.isArray(s.abilityModifiers) &&
    s.abilityModifiers.every(
      (m) =>
        m && text(m.stat) && abilities.includes(m.ability) && Number.isInteger(m.times) && m.times >= 1 && m.times <= 36 &&
        (m.armorCheckPenaltyMultiplier === undefined || (Number.isSafeInteger(m.armorCheckPenaltyMultiplier) && m.armorCheckPenaltyMultiplier >= 0))
    )
  )
}

function blockingGearEffects(
  gear: readonly GearPlannerEffectSource[],
  equipment: GearPlannerEquipment,
  blocking: boolean | undefined
) {
  const activeGear = [...gear]
  if (blocking) {
    for (const slot of gearPlannerCharacterSlots) {
      const item = equipment[slot]
      if (!item) continue
      for (const [i, effect] of (item.source.blockingEffects ?? []).entries()) {
        const name = effect.name.replace(/^(Fortitude|Reflex|Will) Save$/, 'Save: $1')
        activeGear.push({
          id: item.id + ':blocking:' + String(i),
          slot,
          itemId: item.id,
          itemName: item.source.name,
          category: 'equipped-item',
          effect: { ...effect, name },
          normalizedName: normalizeEffectName(name),
          normalizedBonusType: normalizeBonusType(effect.bonus),
          comparisonValue: effectAmount(effect)
        })
      }
    }
  }
  return activeGear
}
function applyCoreStats(
  profile: CoreProfile,
  sources: GearPlannerEffectSource[],
  activeGear: GearPlannerEffectSource[],
  equipment: GearPlannerEquipment,
  add: (modifier: BuildModifier) => void
) {
  const allTotals = aggregateEffectSummary(sources)
  const totals = new Map(allTotals.map((s) => [s.normalizedName, s.total]))
  const characterTotals = new Map(
    aggregateEffectSummary(sources.filter((s) => s.category === 'character')).map((s) => [s.normalizedName, s.total])
  )
  const total = (name: string) => totals.get(normalizeEffectName(name)) ?? 0
  const gearBonus = (name: string) => total(name) - (characterTotals.get(normalizeEffectName(name)) ?? 0)
  function defenseItem(slot: 'Armor' | 'Off Hand' | 'Main Hand') {
    const item = equipment[slot]
    if (!item) return
    const effects = activeGear.filter((e) => e.itemId === item.id && e.slot === slot)
    return effects.length || item.crafts?.some((c) => c.replacesEnchantments)
      ? { ...item.source, enchantments: effects.map((e) => e.effect) }
      : item.source
  }
  const acGroups = allTotals.find(s => s.normalizedName === 'armor class')?.groups
  const typedAC = (type: string) => Math.max(0, acGroups?.find(g => g.bonusType === type)?.effectiveValue ?? 0)
  const offhand = defenseItem('Off Hand')
  const keepsCentering = weaponAllowsCentering(defenseItem('Main Hand'), profile.centeringWeapons) &&
    weaponAllowsCentering(offhand, profile.centeringWeapons)
  const result = resolveCore(
    keepsCentering ? profile : { ...profile, uncentered: true },
    Object.fromEntries(abilities.map((a) => [a, total(a)])),
    gearBonus,
    defenseItem('Armor'),
    offhand,
    { armor: typedAC('armor'), shield: typedAC('shield') }
  )
  function finish(stat: string, value: number | undefined, source: string) {
    if (value === undefined) {
      for (let i = sources.length - 1; i >= 0; i--)
        if (sources[i].normalizedName === normalizeEffectName(stat)) sources.splice(i, 1)
      sources.push({
        id: 'unknown:' + stat,
        category: 'character',
        characterSource: source,
        missingInput: source,
        effect: { name: stat, modifier: source },
        normalizedName: normalizeEffectName(stat),
        normalizedBonusType: 'character',
        comparisonValue: 0
      })
    } else add({ stat, source, value: value - total(stat) })
  }
  function component(stat: string, source: string, value: number, bonus?: string) {
    add({ stat, source, value, bonus })
    const gain = bonus ? Math.max(0, value - typedAC(bonus.toLowerCase())) : value
    totals.set(normalizeEffectName(stat), total(stat) + gain)
  }
  const spellStat = 'Maximum Spell Points'
  component(spellStat, 'Class spell point progression', profile.values.classSP)
  component(spellStat, 'Spellcasting ability', result.abilitySP)
  component(spellStat, 'Fate points', profile.values.fateSP)
  component(spellStat, 'Reaper spell points', profile.values.reaperSP)
  finish(spellStat, result.maximumSP, 'Spell point scaling and active modifiers')
  if (result.maximumKi !== undefined) {
    component('Maximum Ki', 'Class Ki progression', profile.values.classKi)
    component('Maximum Ki', 'Ki ability', result.abilityKi)
  }
  finish(
    'Maximum Ki',
    result.maximumKi,
    result.maximumKi === undefined ? 'Mantle-only Ki eligibility is unconfirmed' : 'Ki pool adjustments'
  )
  if (result.armorClass !== undefined) {
    component('Armor Class', 'Base Armor Class', profile.values.baseAC)
    component('Armor Class', 'Dexterity after caps', result.dexAC)
    component('Armor Class', equipment.Armor?.source.name ?? 'Innate armor', result.armorAC, 'Armor')
    component('Armor Class', equipment['Off Hand']?.source.name ?? 'Innate shield', result.shieldAC, 'Shield')
    component('Armor Class', 'Centered defenses', result.centeredAC)
    if (profile.blocking) component('Armor Class', 'Active blocking', result.blocking)
  }
  finish('Armor Class', result.armorClass, result.missing ?? 'Other defenses and final AC adjustment')
  finish('Blocking Armor Bonus', result.blocking, 'Character blocking base and feats')
}

// Snapshots saved before skill multipliers were exported used these published skill names.
const legacyArmorMultipliers: Readonly<Partial<Record<string, number>>> = {
  'Skill: Balance': 1, 'Skill: Hide': 1, 'Skill: Jump': 1, 'Skill: Move Silently': 1, 'Skill: Swim': 2, 'Skill: Tumble': 1
}

function applyArmorSkillPenalties(
  skills: ImportedCharacter['abilityModifiers'],
  activeGear: readonly GearPlannerEffectSource[],
  equipment: GearPlannerEquipment,
  add: (modifier: BuildModifier) => void
) {
  for (const slot of ['Armor', 'Off Hand'] as const) {
    const item = equipment[slot]
    const base = item?.source.baseStats?.Combat_SkillCheckPenalty
    if (!item || typeof base !== 'number') continue
    const adjustment = activeGear.filter(s => s.itemId === item.id && s.normalizedName === 'armor check penalty')
      .reduce((sum, s) => sum + s.comparisonValue, 0)
    const penalty = Math.min(0, base + adjustment)
    if (!penalty) continue
    for (const skill of skills) {
      const multiplier = skill.armorCheckPenaltyMultiplier ?? legacyArmorMultipliers[skill.stat]
      if (multiplier) add({ stat: skill.stat, value: penalty * multiplier, source: item.source.name + ' · Armor check penalty' })
    }
  }
}

function applyPoolPercentages(
  core: CoreProfile | undefined,
  sources: readonly GearPlannerEffectSource[],
  add: (modifier: BuildModifier) => void
) {
  for (const name of poolStats) {
    if (core && name === 'Maximum Spell Points') continue
    const key = normalizeEffectName(name)
    const percentKey = key + ' (%)'
    if (!sources.some((s) => s.normalizedName === percentKey)) continue
    const totals = aggregateEffectSummary(sources.filter((s) => [key, percentKey].includes(s.normalizedName)))
    const points = totals.find((s) => s.normalizedName === key)?.total ?? 0
    const percent = totals.find((s) => s.normalizedName === percentKey)?.total ?? 0
    if (points && percent)
      add({ stat: name, source: name + ' percentage bonuses', value: Math.floor((points * percent) / 100) })
  }
}

export function combinedLoadoutEffects(
  gear: readonly GearPlannerEffectSource[],
  snapshot: ImportedCharacter | undefined,
  equipment: GearPlannerEquipment,
  owner: GearOwner
): readonly GearPlannerEffectSource[] {
  if (!snapshot || owner !== 'Character') return gear
  // Keep percentage changes to a pool separate from its flat points while resolving bonus types.
  const activeGear = blockingGearEffects(gear, equipment, snapshot.core?.blocking)
  const sources = activeGear.map((s) => {
    const effect = objectiveEffect(s.effect)
    if (
      (poolStats.has(effect.name) || (snapshot.core && effect.name === 'Armor Class')) &&
      String(effect.modifier).endsWith('%')
    ) {
      const name = effect.name + ' (%)'
      return { ...s, effect: { ...effect, name }, normalizedName: normalizeEffectName(name) }
    }
    return effect === s.effect
      ? s
      : { ...s, effect, normalizedName: normalizeEffectName(effect.name), comparisonValue: effectAmount(effect) }
  })
  function add(m: BuildModifier) {
    if (m.value === 0) return
    const bonus = m.bonus ?? 'Character'
    sources.push({
      id: 'character:' + String(sources.length),
      category: 'character',
      characterSource: m.source,
      effect: { name: m.stat, modifier: m.percent ? String(m.value) + '%' : m.value, bonus },
      normalizedName: normalizeEffectName(m.stat),
      normalizedBonusType: normalizeBonusType(bonus),
      comparisonValue: m.value
    })
  }
  for (const m of snapshot.modifiers) if (!m.mediumArmor || equipment.Armor?.source.type === 'Medium Armor') add(m)
  applyArmorSkillPenalties(snapshot.abilityModifiers, activeGear, equipment, add)
  const scores = new Map(
    aggregateEffectSummary(sources.filter((s) => abilityNames.has(s.normalizedName))).map((s) => [
      s.normalizedName,
      s.total
    ])
  )
  for (const { stat, ability, times } of snapshot.abilityModifiers)
    add({
      stat,
      source: ability + ' modifier',
      value:
        abilityModifier(
          scores.get(normalizeEffectName(ability)) ?? 10,
          snapshot.core?.values.divisor,
          snapshot.core?.values.offset
        ) * times
    })
  if (snapshot.core) applyCoreStats(snapshot.core, sources, activeGear, equipment, add)
  applyPoolPercentages(snapshot.core, sources, add)
  if (!snapshot.untrainedSkills?.length) return sources
  const untrained = new Set(snapshot.untrainedSkills.map(normalizeEffectName))
  return sources.map(source => untrained.has(source.normalizedName) ? { ...source, requiresTraining: true } : source)
}
