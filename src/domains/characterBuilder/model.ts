import type { Casting } from './catalog'

export const maxAbilityTome = 8
export const maxSkillTome = 5
export const racialAPTomeNames = ['', 'Tome of Enhancement (Racial +1)', 'Tome of Racial AP +2', 'Tome of Racial AP +3']
export const universalAPTomeSources = ['Demogorgon', 'Lamordia', 'Morgrave', 'Sharn'] as const
export const destinyTomeSources = ['Dread', 'Feywild', 'Historic'] as const
export const maxFateTome = 3
export const maxClassTrees = 3
export const maxUniversalTrees = 3
export const reaperUnlockLevel = 4
export const lastLevel = 36
export const abilities = ['Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma'] as const
export const isAbility = (name: string): name is (typeof abilities)[number] =>
  (abilities as readonly string[]).includes(name)
export const featSlots = [
  'General',
  'Class',
  'Racial choice',
  'Creation bonus',
  'Epic',
  'Destiny',
  'Legendary'
] as const
export type Slot = (typeof featSlots)[number]
export const pools = ['Ordinary AP', 'Racial AP', 'Universal AP', 'Destiny Points', 'Reaper Points'] as const
export type Pool = (typeof pools)[number]
const spellActions = ['learn', 'inscribe', 'prepare', 'unprepare'] as const
export type Decision =
  | { kind: 'ability'; ability: string }
  | { kind: 'tome'; ability: string; bonus: number }
  | { kind: 'skill'; id: number; points: number }
  | { kind: 'feat'; id: number; slot: Slot }
  // Older saves may contain a cast-time option. Learning the spell unlocks the full roster.
  | ({ kind: 'spell'; action?: (typeof spellActions)[number]; classId?: number; option?: Casting } & Casting)
  | { kind: 'rank'; tree: number; location: number; rank: number; choice: number; pool: Pool }
  | { kind: 'slotTree'; tree: number }
  | { kind: 'toggle'; id: number; active: boolean }
export interface Level {
  classId: number | null
  decisions: Decision[]
}
export interface CreationInputs {
  unlocked32: boolean
  iconicProfile: 'default' | 'custom'
}
export const firstLife = (): CreationInputs => ({
  unlocked32: false,
  iconicProfile: 'default'
})
export interface Build {
  version: 1
  plannedLevel?: number
  name: string
  raceId: number | null
  iconicId: number | null
  alignment: string
  abilities: Record<string, number>
  tomes: Record<string, number>
  sheetArmorId?: number
  sheetShieldId?: number
  activelyBlocking?: boolean
  inReaper?: boolean
  deniedDexterity?: boolean
  uncentered?: boolean
  negativeLevels?: number
  loadDexCap?: number
  bodyArmorBonus?: number
  equipmentHP?: number
  mediumArmorEquipped?: boolean
  skillTomes: Record<number, number>
  supremeTome: number
  classTrees?: number[]
  universalTrees?: (number | null)[]
  destinySlots?: (number | null)[]
  creation: CreationInputs | null
  pastLives: number[]
  unlockedDestinyCount?: number
  unlocks: number[]
  racialAP: number
  universalAPTomes?: (typeof universalAPTomeSources)[number][]
  destinyPointTomes?: (typeof destinyTomeSources)[number][]
  // Older saves record only the sum for these two groups.
  universalAP: number
  destinyTomes: number
  inherentFate: number
  reaperPoints: number
  levels: Level[]
}
export type TreeSelection = Partial<
  Pick<Build, 'classTrees' | 'universalTrees' | 'destinySlots' | 'unlocks' | 'unlockedDestinyCount'>
>
export const newLevel = (classId: number | null = null): Level => ({ classId, decisions: [] })
export const lastPlannedLevel = ({ levels, plannedLevel = 0 }: Pick<Build, 'levels' | 'plannedLevel'>) =>
  Math.max(
    Math.min(plannedLevel, levels.length),
    levels.findLastIndex((level) => level.classId !== null || level.decisions.length > 0) + 1
  )
export const newBuild = (): Build => ({
  version: 1,
  name: 'My character',
  raceId: null,
  iconicId: null,
  alignment: 'True Neutral',
  abilities: Object.fromEntries(abilities.map((a) => [a, 8])),
  tomes: {},
  supremeTome: 0,
  skillTomes: {},
  classTrees: [],
  universalTrees: [],
  creation: firstLife(),
  pastLives: [],
  unlocks: [],
  racialAP: 0,
  universalAP: 0,
  inherentFate: 0,
  reaperPoints: 0,
  destinyTomes: 0,
  levels: Array.from({ length: lastLevel }, () => newLevel())
})

export function parseBuild(raw: string): Build {
  const b = JSON.parse(raw) as Build & { pointBuy?: number | null }
  const integer = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
  const ids = (v: unknown) => Array.isArray(v) && v.every(integer)
  function validSlots(slots: unknown, max: number) {
    if (!Array.isArray(slots) || slots.length > max) return false
    const selected = slots.filter((id) => id !== null)
    return ids(selected) && new Set(selected).size === selected.length
  }
  function validTomes(selected: unknown, sources: readonly string[]) {
    return selected === undefined ||
      (Array.isArray(selected) &&
        selected.every((source) => typeof source === 'string' && sources.includes(source)) &&
        new Set(selected).size === selected.length)
  }

  function decision(d: Decision) {
    switch (d.kind) {
      case 'ability':
        return isAbility(d.ability)
      case 'tome':
        return isAbility(d.ability) && integer(d.bonus)
      case 'skill':
        return integer(d.id) && integer(d.points) && d.points > 0
      case 'feat':
        return integer(d.id) && featSlots.includes(d.slot)
      case 'spell':
        return (
          (d.action === undefined || spellActions.includes(d.action)) &&
          (d.classId === undefined || integer(d.classId)) &&
          integer(d.spellId) &&
          integer(d.castingId) &&
          (!d.option || (integer(d.option.spellId) && integer(d.option.castingId)))
        )
      case 'rank':
        return [d.tree, d.location, d.rank, d.choice].every(integer) && pools.includes(d.pool)
      case 'slotTree':
        return integer(d.tree)
      case 'toggle':
        return integer(d.id) && typeof d.active === 'boolean'
      default:
        return false
    }
  }
  if (
    b?.version !== 1 ||
    (b.plannedLevel !== undefined && (!integer(b.plannedLevel) || b.plannedLevel < 1 || b.plannedLevel > lastLevel)) ||
    [b.sheetArmorId, b.sheetShieldId, b.negativeLevels, b.loadDexCap, b.bodyArmorBonus].some(
      (v) => v !== undefined && !integer(v)
    ) ||
    [b.activelyBlocking, b.inReaper, b.deniedDexterity, b.uncentered].some(
      (v) => v !== undefined && typeof v !== 'boolean'
    ) ||
    (b.equipmentHP !== undefined && !integer(b.equipmentHP)) ||
    (b.mediumArmorEquipped !== undefined && typeof b.mediumArmorEquipped !== 'boolean') ||
    typeof b.name !== 'string' ||
    typeof b.alignment !== 'string' ||
    ![b.iconicId, b.raceId].every((id) => id === null || integer(id)) ||
    (b.creation != null &&
      (typeof b.creation.unlocked32 !== 'boolean' ||
        !['default', 'custom'].includes(b.creation.iconicProfile))) ||
    !abilities.every((a) => integer(b.abilities?.[a])) ||
    (b.tomes !== undefined &&
      (!b.tomes ||
        typeof b.tomes !== 'object' ||
        Array.isArray(b.tomes) ||
        !Object.entries(b.tomes).every(([a, n]) => isAbility(a) && integer(n)))) ||
    (b.skillTomes !== undefined &&
      (!b.skillTomes ||
        typeof b.skillTomes !== 'object' ||
        Array.isArray(b.skillTomes) ||
        !Object.entries(b.skillTomes).every(
          ([id, n]) => String(Number(id)) === id && integer(Number(id)) && integer(n)
        ))) ||
    (b.supremeTome !== undefined && !integer(b.supremeTome)) ||
    (b.classTrees !== undefined &&
      (!ids(b.classTrees) ||
        new Set(b.classTrees).size !== b.classTrees.length ||
        b.classTrees.length > maxClassTrees)) ||
    (b.universalTrees !== undefined && !validSlots(b.universalTrees, maxUniversalTrees)) ||
    (b.destinySlots !== undefined && !validSlots(b.destinySlots, 3)) ||
    !ids(b.pastLives) ||
    !ids(b.unlocks) ||
    b.destinySlots?.some((id) => id !== null && !b.unlocks.includes(id)) ||
    (b.unlockedDestinyCount !== undefined && !integer(b.unlockedDestinyCount)) ||
    (b.reaperPoints !== undefined && !integer(b.reaperPoints)) ||
    ![b.racialAP, b.universalAP, b.inherentFate, b.destinyTomes].every(integer) ||
    !validTomes(b.universalAPTomes, universalAPTomeSources) ||
    !validTomes(b.destinyPointTomes, destinyTomeSources) ||
    !Array.isArray(b.levels) ||
    !b.levels.length ||
    b.levels.length > lastLevel ||
    !b.levels.every(
      (l) =>
        l && (l.classId === null || integer(l.classId)) && Array.isArray(l.decisions) && l.decisions.every(decision)
    )
  )
    throw new Error('Unrecognized character build')
  const { pointBuy: _legacyBudget, ...build } = b
  return {
    ...build,
    reaperPoints: b.reaperPoints ?? 0,
    creation: b.creation ? { unlocked32: b.creation.unlocked32, iconicProfile: b.creation.iconicProfile } : null,
    tomes: Object.fromEntries(Object.entries(b.tomes ?? {}).map(([a, n]) => [a, Math.min(n, maxAbilityTome)])),
    supremeTome: Math.min(b.supremeTome ?? 0, maxAbilityTome),
    skillTomes: Object.fromEntries(
      Object.entries(b.skillTomes ?? {}).map(([id, n]) => [id, Math.min(n, maxSkillTome)])
    ),
    levels: Array.from({ length: lastLevel }, (_, i) =>
      b.levels[i] ? { classId: b.levels[i].classId, decisions: b.levels[i].decisions } : newLevel()
    )
  }
}

export function pointTomeBonuses(b: Build) {
  return {
    racial: Math.min(b.racialAP, racialAPTomeNames.length - 1),
    universal: b.universalAPTomes?.length ?? Math.min(b.universalAP, universalAPTomeSources.length),
    destiny: b.destinyPointTomes?.length ?? Math.min(b.destinyTomes, destinyTomeSources.length),
    fate: Math.min(b.inherentFate, maxFateTome)
  }
}

export function ownedAbilityTome(b: Build, ability: string) {
  return Math.min(maxAbilityTome, Math.max(b.tomes[ability] ?? 0, b.supremeTome))
}

// Update 37.1 defines when consumed inherent bonuses take effect. Level-one creation precedes these grants.
export function effectiveTome(owned: number, level: number) {
  const thresholds = [1, 1, 3, 7, 11, 15, 19, 22]
  return Math.min(owned, thresholds.filter((required) => level >= required).length)
}

export function trainedCharacterLevel(s: { level: number; trainedClassByLevel: ReadonlyMap<number, number> }) {
  return s.trainedClassByLevel.size === 20 ? s.level : s.trainedClassByLevel.size
}
