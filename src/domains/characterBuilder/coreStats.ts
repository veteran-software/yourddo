import { trainedCenteringWeapons } from './centeredWeapons'
import {
  barbarianRageId,
  heroicDurabilityId,
  isSheetToggle,
  type Catalog,
  type Change,
  type Class,
  type Feature
} from './catalog'
import { trainedCharacterLevel, type Build } from './model'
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
  centeringWeapons?: string[]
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
    (p.centeringWeapons === undefined || strings(p.centeringWeapons)) &&
    [p.armorField, p.shieldField, p.dexField].every((k) => typeof k === 'string' && !!k) &&
    [p.blocking, p.deniedDex, p.uncentered, p.hasKiRow, p.mantleOnly].every((v) => typeof v === 'boolean') &&
    [p.loadCap, p.bodyCap, p.bodyArmor].every((v) => v === undefined || Number.isFinite(v))
  )
}

function classFamilies(s: Sheet, data: Catalog) {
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
  return families
}

function addClassResources(profile: CoreProfile, cls: Class, levels: number, data: Catalog) {
  const sp = data.sheetRules.spellPoints,
    v = profile.values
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

function addClassProgression(
  profile: CoreProfile,
  families: ReturnType<typeof classFamilies>,
  s: Sheet,
  data: Catalog
) {
  const sp = data.sheetRules.spellPoints,
    v = profile.values
  let totalLevels = 0,
    doubleLevels = 0
  for (const [family, { cls, levels }] of families) {
    totalLevels += levels
    if (sp.doubleEffectClassIds.includes(family)) doubleLevels += levels
    addClassResources(profile, cls, levels, data)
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
}

function coreChanges(feature: Feature, s: Sheet) {
  if (
    feature.id === heroicDurabilityId ||
    feature.requiredStanceStatId ||
    feature.attackFormFeatIds ||
    (isSheetToggle(feature) && !s.active.has(feature.id))
  )
    return []
  const changes = feature.statChanges ?? []
  const activeChanges = s.active.has(feature.id)
    ? (feature.effects ?? [])
        .filter((e) => e.activation === 'OnExecution')
        .flatMap((e) => e.enchantments ?? [])
        .filter((c) => !changes.some((previous) => previous.statId === c.statId && previous.value === c.value))
    : []
  return [...changes, ...activeChanges]
}

function collectCoreStats(
  profile: CoreProfile,
  families: ReturnType<typeof classFamilies>,
  s: Sheet,
  b: Build,
  data: Catalog
) {
  const stats = new Map<number, number>(),
    typed = new Map<string, { id: number; value: number }>()
  let innerFocusSeen = false
  let finalScalar = 1

  function changeValue(c: Change) {
    let n = typeof c.value === 'number' ? c.value : undefined
    if (c.perEpicOrLegendaryLevel !== undefined && c.requiresAnyOf) {
      n = epicKiBonus(s, c, data)
      if (innerFocusSeen || n === undefined) return
      innerFocusSeen = true
      profile.mantleOnly = !families.has(c.requiresAnyOf.classLevelIn) && n > 0
    }
    if (n === undefined) return
    n += (c.perCharacterLevel ?? 0) * trainedCharacterLevel(s) + (c.perBaseAttackBonus ?? 0) * s.bab
    if (c.unit === 'percent') n /= 100
    return n
  }
  function applyChange(c: Change, feature: Feature, count: number) {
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
      return
    const n = changeValue(c)
    if (n === undefined) return
    const times = c.perEpicOrLegendaryLevel !== undefined || feature.id === 1879064182 ? 1 : count
    if (id === data.sheetRules.spellPoints.finalScalarStatId) {
      if (c.operation === 'Multiply') finalScalar *= n ** times
      else if (c.operation === 'Add') finalScalar += n * times
      return
    }
    if (c.operation === 'Multiply') stats.set(id, (stats.get(id) ?? 1) * n ** times)
    if (c.operation === 'Add') addBonus(id, c.bonusType, n, times)
  }
  function addBonus(id: number, bonusType: string | undefined, n: number, times: number) {
    if (bonusType && !['Untyped', 'Stacking'].includes(bonusType)) {
      const key = [id, bonusType, Math.sign(n)].join('/')
      const old = typed.get(key)
      if (!old || Math.abs(n) > Math.abs(old.value)) typed.set(key, { id, value: n })
    } else stats.set(id, (stats.get(id) ?? 0) + n * times)
  }
  for (const { feature, count } of s.sources.values()) {
    for (const c of coreChanges(feature, s)) applyChange(c, feature, count)
  }
  for (const { id, value } of typed.values()) stats.set(id, (stats.get(id) ?? 0) + value)
  return { stats, finalScalar }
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
    centeringWeapons: trainedCenteringWeapons(id => s.sources.has(id) || s.feats.has(id),
      data.races.get(data.classes.get(b.iconicId ?? -1)?.raceId ?? b.raceId ?? -1)?.name === 'Dwarf'),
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
  const families = classFamilies(s, data)
  addClassProgression(profile, families, s, data)
  const { stats, finalScalar } = collectCoreStats(profile, families, s, b, data)
  const val = (id: number) => stats.get(id) ?? 0
  v.featSP = val(sp.featStatId)
  v.effectSP = val(sp.effectStatId)
  v.fateSP =
    trainedCharacterLevel(s) >= data.destinyRules.fateBonusesMinimumCharacterLevel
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
type Bonus = (name: string) => number

function field(item: DefenseItem | undefined, key: string) {
  const n = item?.baseStats?.[key]
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined
}
function itemBonus(item: DefenseItem | undefined, name: string) {
  return Math.max(
    0,
    ...(item?.enchantments ?? [])
      .filter((e) => e.name === name)
      .map((e) => e.calculationValue ?? (Number(e.modifier) || 0))
  )
}

function bodyDefense(p: CoreProfile, armor?: DefenseItem) {
  let bodyType = 'CompositeBody'
  let armorType = armor?.type
  if (p.bodyCap === 1) {
    bodyType = 'AdamantineBody'
    armorType = 'Heavy Armor'
  } else if (p.bodyCap === 5) {
    bodyType = 'MithralBody'
    armorType = 'Light Armor'
  }
  const isDocent = armor?.type === 'Docent'
  const needsBodyBonus = isDocent || p.bodyCap !== undefined
  const docentBonus = isDocent ? field(armor, 'Item_Docent_ACBonus_' + bodyType) : undefined
  const bodyBonus = needsBodyBonus ? (docentBonus ?? p.bodyArmor) : undefined
  return { armorType, isDocent, bodyBonus, needsBodyBonus }
}

function armorDexAdjustment(v: CoreProfile['values'], armorType: string | undefined, bonus: Bonus) {
  if (!armorType) return 0
  let adjustment = 0
  if (armorType === 'Light Armor') adjustment = v.lightArmorDex
  else if (armorType === 'Medium Armor') adjustment = v.mediumArmorDex
  else if (armorType === 'Heavy Armor') adjustment = v.heavyArmorDex
  return adjustment + bonus('Maximum Dexterity Bonus: ' + armorType)
}

function dexterityAC(
  p: CoreProfile,
  dex: number,
  armorDex: number,
  bonus: Bonus,
  armor?: DefenseItem,
  shield?: DefenseItem
) {
  if (dex <= 0) return dex
  if (p.deniedDex) return 0
  const cap = (item: DefenseItem | undefined, extra: number) =>
    Math.max(
      0,
      (field(item, p.dexField) ?? p.values.defaultDexCap) + itemBonus(item, 'Maximum Dexterity Bonus') + extra
    )
  return Math.min(
    dex,
    cap(armor, armorDex),
    cap(shield, p.values.shieldDexAdjustment + bonus('Shield Maximum Dexterity Bonus')),
    p.loadCap ?? Infinity,
    p.bodyCap === undefined ? Infinity : Math.max(0, p.bodyCap + armorDex)
  )
}

function centeredArmor(p: CoreProfile, mod: (ability: string) => number) {
  const v = p.values
  return (
    v.centeredBonus +
    Math.max(
      0,
      ...p.centeredAbilities.map((a) => {
        const modifier = mod(a)
        if (a === 'Wisdom' && !v.monkLevels && v.effectiveMonkLevels)
          return Math.min(modifier, v.effectiveMonkLevels + v.centeredCapOffset)
        return modifier
      })
    )
  )
}

function resolveArmor(
  p: CoreProfile,
  mod: (ability: string) => number,
  bonus: Bonus,
  armor?: DefenseItem,
  offhand?: DefenseItem,
  typedAC: { armor?: number; shield?: number } = {}
) {
  const v = p.values
  const shield = offhand && /shield|buckler|orb/i.test(offhand.type ?? '') ? offhand : undefined
  const shieldBase = field(shield, p.shieldField),
    armorBase = field(armor, p.armorField)
  const cloth = armor?.type === 'Cloth Armor'
  const { isDocent, armorType, bodyBonus, needsBodyBonus } = bodyDefense(p, armor)
  let missing: string | undefined
  if (shield && shieldBase === undefined) missing = shield.name + ' has no published base shield AC'
  else if (armor && armorBase === undefined && !cloth && !isDocent)
    missing = armor.name + ' has no published base armor AC'
  else if (needsBodyBonus && bodyBonus === undefined) missing = 'Enter the body armor contribution in Combat conditions.'
  const dexAC = dexterityAC(p, mod('Dexterity'), armorDexAdjustment(v, armorType, bonus), bonus, armor, shield)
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
  const centeredAC = centered ? centeredArmor(p, mod) : 0
  const blocking = v.blocking + bonus('Blocking Armor Bonus')
  const overlap = Math.min(armorAC, typedAC.armor ?? 0) + Math.min(shieldAC, typedAC.shield ?? 0)
  const subtotal = v.baseAC + armorAC + shieldAC + dexAC + centeredAC + v.flatAC + bonus('Armor Class') - overlap
  const blockingAC = p.blocking ? blocking : 0
  const armorClass = missing
    ? undefined
    : convert(
        (subtotal + blockingAC) *
          (1 + v.totalAdjustment + (bonus('Armor Class (%)') + bonus('Armor Class Adjustment')) / 100)
      )
  return { armorClass, blocking, missing, armorAC, shieldAC, dexAC, centeredAC }
}

export function resolveCore(
  p: CoreProfile,
  scores: Record<string, number>,
  bonus: Bonus,
  armor?: DefenseItem,
  offhand?: DefenseItem,
  typedAC: { armor?: number; shield?: number } = {}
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
  let maximumKi: number | undefined
  if (hasKiPool(p))
    maximumKi = convert((v.classKi + abilityKi + v.featKi + v.effectKi + bonus('Maximum Ki')) * negativeFactor)
  else if (!p.mantleOnly) maximumKi = 0
  return { maximumSP, maximumKi, abilitySP, abilityKi, effectSP, ...resolveArmor(p, mod, bonus, armor, offhand, typedAC) }
}
