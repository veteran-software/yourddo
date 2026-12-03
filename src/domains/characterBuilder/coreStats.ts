import { barbarianRageId, heroicDurabilityId, isSheetToggle, type Catalog, type Change, type Class } from './catalog'
import type { Build } from './model'
import type { Sheet } from './sheet'
import type { GearPlannerSourceItem } from '../gearPlanner/gearPlanner.types'

export interface SheetRules {
  abilityModifierRounding: 'floor'
  fractionalRounding: 'truncateTowardZero'
  abilityScorePointsPerModifier: number
  abilityModifierOffset: number
  negativeLevelMultiplier: number
  negativeLevelStatId: number
  spellPoints: Record<
    | 'abilityClassLevelOffset'
    | 'eligibilityThroughClassLevel'
    | 'effectScaleLevelCap'
    | 'effectStatId'
    | 'featStatId'
    | 'fateStatId'
    | 'reaperStatId'
    | 'finalScalarStatId',
    number
  > & { doubleEffectClassIds: number[] }
  maximumKi: Record<'abilityPointsPerModifier' | 'featStatId' | 'effectStatId', number>
  armorClass: Record<
    | 'base'
    | 'centeredBonusStatId'
    | 'defensivelyCenteredStatId'
    | 'deflectionStatId'
    | 'dodgeArmorClassStatId'
    | 'effectiveMonkWisdomCapOffset'
    | 'enhancementStatId'
    | 'featStatId'
    | 'innateArmorAdjustmentStatId'
    | 'innateArmorStatId'
    | 'innateShieldStatId'
    | 'loadDexterityCapStatId'
    | 'miscellaneousStatId'
    | 'missingMaximumDexterityBonus'
    | 'naturalArmorStatId'
    | 'shieldAdjustmentStatId'
    | 'shieldDexterityCapModifierStatId'
    | 'totalAdjustmentStatId'
    | 'wornArmorAdjustmentStatId',
    number
  > &
    Record<'armorBaseField' | 'shieldBaseField' | 'maximumDexterityField', string>
  blockingArmorBonus: { base: number; baseStatId: number; featStatId: number }
}

// The export specifies truncation at conversion boundaries. Keep intermediate arithmetic fractional.
function convert(value: number) {
  const nearest = Math.round(value)
  return Math.abs(value - nearest) <= Number.EPSILON * Math.max(1, Math.abs(value)) * 2 ? nearest : Math.trunc(value)
}
export function abilityModifier(score: number, divisor = 2, offset = -5) {
  return Math.floor(score / divisor) + offset
}

export function castingAbilities(casting: NonNullable<Class['spellcasting']>, purpose: 'points' | 'dc') {
  return purpose === 'points'
    ? (casting.highestAbilityForSpellPoints ?? [casting.castingAbility])
    : (casting.highestAbilityForSpellDC ?? [casting.dcAbility])
}

export function epicKiBonus(s: Sheet, change: Change, data: Catalog) {
  const condition = change.requiresAnyOf
  if (!condition || change.perEpicOrLegendaryLevel === undefined) return
  const monk = [...s.classes.keys()].some(
    (id) => id === condition.classLevelIn || data.classes.get(id)?.baseClassId === condition.classLevelIn
  )
  if (!monk && !s.active.has(condition.activeMantleId)) return
  return (
    change.perEpicOrLegendaryLevel *
    ([...s.classes.values()].reduce((sum, n) => sum + n, 0) === 20 ? Math.max(0, s.level - 20) : 0)
  )
}

const defaults = {
  divisor: 2,
  offset: -5,
  classSP: 0,
  featSP: 0,
  effectSP: 0,
  effectScale: 1,
  fateSP: 0,
  reaperSP: 0,
  negativeLevelMultiplier: 0.9,
  negativeLevels: 0,
  finalScalar: 1,
  classKi: 0,
  featKi: 0,
  effectKi: 0,
  kiMultiplier: 5,
  monkLevels: 0,
  effectiveMonkLevels: 0,
  baseAC: 10,
  blocking: 2,
  flatAC: 0,
  centeredBonus: 0,
  centeredCapOffset: 1,
  innateArmor: 0,
  innateShield: 0,
  armorAdjustment: 0,
  innateAdjustment: 0,
  shieldAdjustment: 0,
  totalAdjustment: 0,
  defaultDexCap: 99,
  lightArmorDex: 0,
  mediumArmorDex: 0,
  heavyArmorDex: 0,
  shieldDexAdjustment: 0
}
export interface CoreProfile {
  values: typeof defaults
  casters: { abilities: string[]; multiplier: number }[]
  kiAbilities: string[]
  centeredAbilities: string[]
  armorField: string
  shieldField: string
  dexField: string
  blocking: boolean
  deniedDex: boolean
  uncentered: boolean
  hasKiRow: boolean
  mantleOnly: boolean
  loadCap?: number
  bodyCap?: number
  bodyArmor?: number
}

export function isCoreProfile(x: unknown): x is CoreProfile {
  if (!x || typeof x !== 'object') return false
  const p = x as Partial<CoreProfile>
  const strings = (a: unknown): a is string[] => Array.isArray(a) && a.every((k) => typeof k === 'string')
  return (
    !!p.values &&
    Object.keys(defaults).every((k) => Number.isFinite(p.values?.[k as keyof typeof defaults])) &&
    p.values.divisor > 0 &&
    Array.isArray(p.casters) &&
    p.casters.every((c) => c && strings(c.abilities) && c.abilities.length && Number.isFinite(c.multiplier)) &&
    strings(p.kiAbilities) &&
    strings(p.centeredAbilities) &&
    [p.armorField, p.shieldField, p.dexField].every((k) => typeof k === 'string' && !!k) &&
    [p.blocking, p.deniedDex, p.uncentered, p.hasKiRow, p.mantleOnly].every((v) => typeof v === 'boolean') &&
    [p.loadCap, p.bodyCap, p.bodyArmor].every((v) => v === undefined || Number.isFinite(v))
  )
}

export function coreProfile(s: Sheet, b: Build, data: Catalog): CoreProfile {
  const r = data.sheetRules,
    sp = r.spellPoints,
    ki = r.maximumKi,
    ac = r.armorClass
  const v = {
    ...defaults,
    divisor: r.abilityScorePointsPerModifier,
    offset: r.abilityModifierOffset,
    kiMultiplier: ki.abilityPointsPerModifier,
    baseAC: ac.base,
    defaultDexCap: ac.missingMaximumDexterityBonus,
    centeredCapOffset: ac.effectiveMonkWisdomCapOffset
  }
  const profile: CoreProfile = {
    values: v,
    casters: [],
    kiAbilities: [],
    centeredAbilities: [],
    armorField: ac.armorBaseField,
    shieldField: ac.shieldBaseField,
    dexField: ac.maximumDexterityField,
    blocking: !!b.activelyBlocking,
    deniedDex: !!b.deniedDexterity,
    uncentered: !!b.uncentered,
    hasKiRow: false,
    mantleOnly: false,
    loadCap: b.loadDexCap,
    bodyArmor: b.bodyArmorBonus
  }
  const families = new Map<number, { cls: Class; levels: number }>()
  for (const [id, levels] of s.classes) {
    const cls = data.classes.get(id)
    if (!cls) continue
    const family = cls.baseClassId ?? cls.id,
      previous = families.get(family)
    families.set(family, {
      cls: cls.baseClassId ? cls : (previous?.cls ?? cls),
      levels: levels + (previous?.levels ?? 0)
    })
  }
  let totalLevels = 0,
    doubleLevels = 0
  for (const [family, { cls, levels }] of families) {
    totalLevels += levels
    if (sp.doubleEffectClassIds.includes(family)) doubleLevels += levels
    const casting = cls.spellcasting
    const gains = casting && data.books.get(casting.spellbookFile)?.spellPointGainsByClassLevel
    if (casting && gains) {
      v.classSP += gains.slice(0, levels).reduce((a, n) => a + n, 0)
      if (gains.slice(0, sp.eligibilityThroughClassLevel).reduce((a, n) => a + n, 0) > 0)
        profile.casters.push({
          abilities: castingAbilities(casting, 'points'),
          multiplier: levels + sp.abilityClassLevelOffset
        })
    }
    const row = cls.maximumKiByClassLevel?.[levels - 1]
    if (row !== undefined) {
      profile.hasKiRow = true
      v.classKi += row
      if (cls.kiAbility) profile.kiAbilities.push(cls.kiAbility)
    }
    if (cls.centeredArmorClassAbility) profile.centeredAbilities.push(cls.centeredArmorClassAbility)
  }
  v.effectScale += totalLevels ? doubleLevels / Math.min(sp.effectScaleLevelCap, totalLevels) : 0
  const monkId = 1879075829
  v.monkLevels = families.get(monkId)?.levels ?? 0
  // Half-Elf Dilettante and its three ranks publish their effective Monk caps in their descriptions.
  v.effectiveMonkLevels = Math.max(
    s.totals.get('Effective Monk Levels') ?? 0,
    ...[1879119481, 1879176355, 1879176375, 1879176378].map((id, i) =>
      s.sources.has(id) ? Math.min(s.level, i + 1) : 0
    )
  )
  if (!v.monkLevels && v.effectiveMonkLevels) profile.centeredAbilities.push('Wisdom')
  const stats = new Map<number, number>(),
    typed = new Map<string, { id: number; value: number }>()
  let innerFocusSeen = false
  let finalScalar = 1
  for (const { feature, count } of s.sources.values()) {
    if (
      feature.id === heroicDurabilityId ||
      feature.requiredStanceStatId ||
      feature.attackFormFeatIds ||
      (isSheetToggle(feature) && !s.active.has(feature.id))
    )
      continue
    const changes = feature.statChanges ?? []
    const activeChanges = s.active.has(feature.id)
      ? (feature.effects ?? [])
          .filter((e) => e.activation === 'OnExecution')
          .flatMap((e) => e.enchantments ?? [])
          .filter((c) => !changes.some((previous) => previous.statId === c.statId && previous.value === c.value))
      : []
    for (const c of [...changes, ...activeChanges]) {
      const id = c.statId
      if (
        id === undefined ||
        c.whileWearing ||
        c.weaponGroup ||
        c.valueFrom ||
        c.doesNotStackWith ||
        (c.requiresActiveBlocking && !profile.blocking) ||
        (c.reaperModeOnly && !b.inReaper)
      )
        continue
      let n = typeof c.value === 'number' ? c.value : undefined
      if (c.perEpicOrLegendaryLevel !== undefined && c.requiresAnyOf) {
        n = epicKiBonus(s, c, data)
        if (innerFocusSeen || n === undefined) continue
        innerFocusSeen = true
        profile.mantleOnly = !families.has(c.requiresAnyOf.classLevelIn) && n > 0
      }
      if (n === undefined) continue
      n += (c.perCharacterLevel ?? 0) * s.level + (c.perBaseAttackBonus ?? 0) * s.bab
      if (c.unit === 'percent') n /= 100
      const times = c.perEpicOrLegendaryLevel !== undefined || feature.id === 1879064182 ? 1 : count
      if (id === sp.finalScalarStatId) {
        if (c.operation === 'Multiply') finalScalar *= n ** times
        else if (c.operation === 'Add') finalScalar += n * times
        continue
      }
      if (c.operation === 'Multiply') stats.set(id, (stats.get(id) ?? 1) * n ** times)
      else if (c.operation === 'Add') {
        if (c.bonusType && !['Untyped', 'Stacking'].includes(c.bonusType)) {
          const key = [id, c.bonusType, Math.sign(n)].join('/'),
            old = typed.get(key)
          if (!old || Math.abs(n) > Math.abs(old.value)) typed.set(key, { id, value: n })
        } else stats.set(id, (stats.get(id) ?? 0) + n * times)
      }
    }
  }
  for (const { id, value } of typed.values()) stats.set(id, (stats.get(id) ?? 0) + value)
  const val = (id: number) => stats.get(id) ?? 0
  v.featSP = val(sp.featStatId)
  v.effectSP = val(sp.effectStatId)
  v.fateSP =
    s.level >= data.destinyRules.fateBonusesMinimumCharacterLevel
      ? s.fate * data.destinyRules.maxSpellPointsPerFatePoint + val(sp.fateStatId)
      : 0
  v.reaperSP = b.inReaper ? val(sp.reaperStatId) + val(268487956) : 0
  v.finalScalar = finalScalar
  v.negativeLevelMultiplier = r.negativeLevelMultiplier
  v.negativeLevels = (b.negativeLevels ?? 0) + val(r.negativeLevelStatId)
  v.featKi = val(ki.featStatId)
  v.effectKi = val(ki.effectStatId)
  v.innateArmor = val(ac.innateArmorStatId)
  v.innateShield = val(ac.innateShieldStatId)
  v.armorAdjustment = val(ac.wornArmorAdjustmentStatId)
  v.innateAdjustment = val(ac.innateArmorAdjustmentStatId)
  v.shieldAdjustment = val(ac.shieldAdjustmentStatId)
  v.totalAdjustment = val(ac.totalAdjustmentStatId)
  v.flatAC =
    [
      ac.naturalArmorStatId,
      ac.deflectionStatId,
      ac.dodgeArmorClassStatId,
      ac.featStatId,
      ac.miscellaneousStatId
    ].reduce((n, id) => n + val(id), 0) +
    (s.feats.has(1879061607) ? 1 : 0) +
    (s.active.has(barbarianRageId) ? val(268444300) : 0)
  v.centeredBonus = val(ac.centeredBonusStatId) + val(268450806)
  v.blocking = r.blockingArmorBonus.base + val(r.blockingArmorBonus.featStatId) + val(r.blockingArmorBonus.baseStatId)
  v.lightArmorDex = val(268446328)
  v.mediumArmorDex = val(268446324)
  v.heavyArmorDex = val(268446323)
  v.shieldDexAdjustment = val(ac.shieldDexterityCapModifierStatId)
  if (stats.has(ac.loadDexterityCapStatId))
    profile.loadCap = Math.min(profile.loadCap ?? Infinity, val(ac.loadDexterityCapStatId))
  if (s.feats.has(1879056424)) profile.bodyCap = 1
  else if (s.feats.has(1879056423)) profile.bodyCap = 5
  if (stats.has(ac.defensivelyCenteredStatId) && !val(ac.defensivelyCenteredStatId)) profile.uncentered = true
  return profile
}

export function hasKiPool(p: CoreProfile) {
  return p.hasKiRow || p.values.monkLevels > 0 || p.values.effectiveMonkLevels > 0 || p.values.featKi > 0
}

export type DefenseItem = Pick<GearPlannerSourceItem, 'name' | 'type' | 'baseStats' | 'enchantments'>
export function resolveCore(
  p: CoreProfile,
  scores: Record<string, number>,
  bonus: (name: string) => number,
  armor?: DefenseItem,
  offhand?: DefenseItem
) {
  const v = p.values
  const mod = (ability: string) => abilityModifier(scores[ability] ?? 10, v.divisor, v.offset)
  const highest = (names: string[]) => Math.max(0, ...names.map(mod))
  const abilitySP = p.casters.reduce((n, c) => n + highest(c.abilities) * c.multiplier, 0)
  const effectSP = convert((v.effectSP + bonus('Maximum Spell Points')) * v.effectScale)
  const negativeFactor = v.negativeLevelMultiplier ** Math.max(0, v.negativeLevels + bonus('Negative Levels'))
  const maximumSP = convert(
    convert((v.classSP + abilitySP + v.featSP + effectSP + v.fateSP + v.reaperSP) * negativeFactor) *
      v.finalScalar *
      (1 + bonus('Maximum Spell Points (%)') / 100)
  )
  const abilityKi = highest(p.kiAbilities) * v.kiMultiplier
  const maximumKi = hasKiPool(p)
    ? convert((v.classKi + abilityKi + v.featKi + v.effectKi + bonus('Maximum Ki')) * negativeFactor)
    : p.mantleOnly
      ? undefined
      : 0
  const shield = offhand && /shield|buckler|orb/i.test(offhand.type ?? '') ? offhand : undefined
  const field = (item: DefenseItem | undefined, key: string) => {
    const n = item?.baseStats?.[key]
    return typeof n === 'number' && Number.isFinite(n) ? n : undefined
  }
  const itemBonus = (item: DefenseItem | undefined, name: string) =>
    Math.max(
      0,
      ...(item?.enchantments ?? [])
        .filter((e) => e.name === name)
        .map((e) => e.calculationValue ?? (Number(e.modifier) || 0))
    )
  const shieldBase = field(shield, p.shieldField),
    armorBase = field(armor, p.armorField)
  const isDocent = armor?.type === 'Docent',
    cloth = armor?.type === 'Cloth Armor'
  const bodyType = p.bodyCap === 1 ? 'AdamantineBody' : p.bodyCap === 5 ? 'MithralBody' : 'CompositeBody'
  const bodyBonus =
    isDocent || p.bodyCap !== undefined
      ? ((isDocent ? field(armor, 'Item_Docent_ACBonus_' + bodyType) : undefined) ?? p.bodyArmor)
      : undefined
  const missing =
    shield && shieldBase === undefined
      ? shield.name + ' has no published base shield AC'
      : armor && armorBase === undefined && !cloth && !isDocent
        ? armor.name + ' has no published base armor AC'
        : (isDocent || p.bodyCap !== undefined) && bodyBonus === undefined
          ? 'Body armor contribution is unknown'
          : undefined
  const armorType = p.bodyCap === 1 ? 'Heavy Armor' : p.bodyCap === 5 ? 'Light Armor' : armor?.type
  const armorDex =
    (armorType === 'Light Armor'
      ? v.lightArmorDex
      : armorType === 'Medium Armor'
        ? v.mediumArmorDex
        : armorType === 'Heavy Armor'
          ? v.heavyArmorDex
          : 0) + (armorType ? bonus('Maximum Dexterity Bonus: ' + armorType) : 0)
  const cap = (item: DefenseItem | undefined, extra: number) =>
    Math.max(0, (field(item, p.dexField) ?? v.defaultDexCap) + itemBonus(item, 'Maximum Dexterity Bonus') + extra)
  const dex = mod('Dexterity')
  const dexAC =
    dex <= 0
      ? dex
      : p.deniedDex
        ? 0
        : Math.min(
            dex,
            cap(armor, armorDex),
            cap(shield, v.shieldDexAdjustment + bonus('Shield Maximum Dexterity Bonus')),
            p.loadCap ?? Infinity,
            p.bodyCap === undefined ? Infinity : Math.max(0, p.bodyCap + armorDex)
          )
  const worn = convert(
    ((armorBase ?? 0) + (bodyBonus ?? 0) + itemBonus(armor, 'Enhancement Bonus')) *
      (1 + v.armorAdjustment + bonus('Equipped Armor Class Adjustment') / 100)
  )
  const armorAC = Math.max(
    worn,
    convert(v.innateArmor * (1 + v.innateAdjustment + bonus('Innate Armor Class Adjustment') / 100))
  )
  const shieldAC = convert(
    Math.max(v.innateShield, (shieldBase ?? 0) + (shieldBase ? itemBonus(shield, 'Enhancement Bonus') : 0)) *
      (1 + v.shieldAdjustment + bonus('Shield Armor Class Adjustment') / 100)
  )
  const centered = !p.uncentered && !shield && !p.bodyCap && (!armor || cloth || isDocent)
  const centeredAC = centered
    ? v.centeredBonus +
      Math.max(
        0,
        ...p.centeredAbilities.map((a) =>
          a === 'Wisdom' && !v.monkLevels && v.effectiveMonkLevels
            ? Math.min(mod(a), v.effectiveMonkLevels + v.centeredCapOffset)
            : mod(a)
        )
      )
    : 0
  const blocking = v.blocking + bonus('Blocking Armor Bonus')
  const subtotal = v.baseAC + armorAC + shieldAC + dexAC + centeredAC + v.flatAC + bonus('Armor Class')
  const armorClass = missing
    ? undefined
    : convert(
        (subtotal + (p.blocking ? blocking : 0)) *
          (1 + v.totalAdjustment + (bonus('Armor Class (%)') + bonus('Armor Class Adjustment')) / 100)
      )
  return {
    maximumSP,
    maximumKi,
    armorClass,
    blocking,
    missing,
    abilitySP,
    abilityKi,
    effectSP,
    armorAC,
    shieldAC,
    dexAC,
    centeredAC
  }
}
