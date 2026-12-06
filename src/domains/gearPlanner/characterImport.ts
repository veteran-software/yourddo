import { trainedCharacterLevel, abilities, isAbility, type Build } from '../characterBuilder/model'
import { coreProfile, abilityModifier } from '../characterBuilder/coreStats'
import { calculate, type Sheet } from '../characterBuilder/sheet'
import { decisionLabel, loadCharacterCatalog, type Catalog } from '../characterBuilder/catalog'
import { objectiveEffect } from './statObjectives'
import { poolStats, type BuildModifier, type ImportedCharacter } from './importedCharacter'

type Ability = (typeof abilities)[number]
const statNames: Readonly<Record<string, string>> = {
  'Hit Points': 'Maximum Hit Points',
  'Spell Points': 'Maximum Spell Points',
  'Fortitude Save': 'Save: Fortitude',
  'Reflex Save': 'Save: Reflex',
  'Will Save': 'Save: Will',
  'Critical Confirmation': 'Critical Confirmation Rolls',
  'Action Boost Uses': 'Maximum Action Boost Uses',
  'Melee Threat Generation': 'Melee Threat',
  'Ranged Threat Generation': 'Ranged Threat',
  'Spell Threat Generation': 'Spell Threat',
  'Sneak Attack Bonus to Hit': 'Sneak Attack Rolls'
}

function characterStatName(raw: string, aliases?: ReadonlyMap<string, string>): string {
  const alias = aliases?.get(raw.toLowerCase()) ?? statNames[raw]
  if (alias) return alias
  const dc =
    /^(Abjuration|Conjuration|Enchantment|Evocation|Illusion|Necromancy|Transmutation|Rune Arm|Breath Weapon) DC$/.exec(
      raw
    )
  if (dc) return 'Spell DC: ' + dc[1]
  const resist = /^(Acid|Cold|Electric|Fire|Light|Negative Energy|Poison|Sonic) Resistance$/.exec(raw)
  if (resist) return 'Elemental Resistance: ' + resist[1]
  const save = /^(Fortitude|Reflex|Will) Save vs\. (Curse|Disease|Enchantment|Illusion|Poison)$/.exec(raw)
  if (save) return 'Save: ' + save[1] + ' (' + save[2] + ')'
  return objectiveEffect({ name: raw }).name
}

export function snapshotCharacter(
  sourceId: number,
  build: Build,
  level: number,
  catalog: Catalog,
  aliases?: ReadonlyMap<string, string>
): ReturnType<typeof snapshotSheet> {
  // The loadout owns equipment HP and armor. Capture the conditional PRR with its armor requirement.
  const sheet = calculate({ ...build, equipmentHP: 0, mediumArmorEquipped: true }, catalog, level, true)
  if (sheet.pointBuy.error) throw new RangeError(sheet.pointBuy.error + '. Edit starting abilities in the Character Builder.')
  if (!sheet.classes.size) throw new Error('Choose a character with a trained class at this level.')
  return snapshotSheet(sourceId, build, level, catalog, sheet, aliases)
}

function publishedModifiers(sheet: Sheet, aliases?: ReadonlyMap<string, string>) {
  const modifiers: BuildModifier[] = []
  for (const [label, entries] of sheet.modifierSources) {
    if (label.includes(' (Reaper only)')) continue
    if (/^Stat \d+\b/.test(label)) continue
    const raw = label.replace(/ \((?:percentage points|%)\)$/, '')
    const percent = raw !== label
    const name = characterStatName(raw, aliases)
    for (const entry of entries) {
      const source = [entry.name, entry.detail].filter(Boolean).join(' · ')
      if (!entry.value) continue
      modifiers.push({
        stat: percent && poolStats.has(name) ? name + ' (%)' : name,
        source,
        value: entry.value,
        bonus: entry.bonusType,
        percent,
        mediumArmor: entry.mediumArmor
      })
    }
  }
  return modifiers
}

export function snapshotSheet(
  sourceId: number,
  build: Build,
  level: number,
  catalog: Catalog,
  sheet: Sheet,
  aliases?: ReadonlyMap<string, string>
): ImportedCharacter & { core: ReturnType<typeof coreProfile> } {
  const modifiers = publishedModifiers(sheet, aliases)
  const abilityModifiers: ImportedCharacter['abilityModifiers'] = []
  function add(
    stat: string,
    source: string,
    value: number,
    options?: Partial<Pick<BuildModifier, 'bonus' | 'percent' | 'mediumArmor'>>
  ) {
    if (value) modifiers.push({ stat, source, value, ...options })
  }
  for (const ability of abilities)
    add(ability, 'Base score, level increases and tomes', sheet.stats[ability] - (sheet.totals.get(ability) ?? 0))
  add('Maximum Hit Points', 'Class levels', sheet.classHP.heroic + sheet.classHP.postHeroic)
  add('Base Attack Bonus', 'Class levels', sheet.bab)
  for (const [stat, value] of [
    ['Offhand Strike Chance', sheet.combatChance.offhand],
    ['Strikethrough Chance', sheet.combatChance.strikethrough]
  ] as const)
    add(stat, 'Heroic Durability', value - (sheet.totals.get(stat + ' (percentage points)') ?? 0), { percent: true })
  const untrainedSkills: string[] = []
  for (const skill of catalog.skills.values()) {
    const stat = objectiveEffect({ name: skill.name }).name
    add(stat, 'Trained ranks', sheet.skills.get(skill.id) ?? 0)
    if (!skill.canUseUntrained && !(sheet.skills.get(skill.id) ?? 0)) untrainedSkills.push(stat)
    else if (isAbility(skill.keyAbility))
      abilityModifiers.push({ stat, ability: skill.keyAbility, times: 1, armorCheckPenaltyMultiplier: skill.armorCheckPenaltyMultiplier })
  }
  for (const key of ['fortitude', 'reflex', 'will'] as const) {
    const label = key[0].toUpperCase() + key.slice(1) + ' Save'
    const ability = sheet.saveAbilities[key] as Ability
    const abilityBonus = abilityModifier(
      sheet.stats[ability],
      catalog.sheetRules.abilityScorePointsPerModifier,
      catalog.sheetRules.abilityModifierOffset
    )
    add(statNames[label], 'Class and racial save', sheet.saves[key] - abilityBonus - (sheet.totals.get(label) ?? 0))
    abilityModifiers.push({ stat: statNames[label], ability, times: 1 })
  }
  const heroicLevels = [...sheet.classes.values()].reduce((total, n) => total + n, 0)
  if (heroicLevels)
    abilityModifiers.push({
      stat: 'Maximum Hit Points',
      ability: 'Constitution',
      times: heroicLevels + (heroicLevels === 20 ? Math.max(level - 20, 0) : 0)
    })
  const classes = [...sheet.classes]
    .map(([id, count]) => (catalog.classes.get(id)?.name ?? 'Unknown class') + ' ' + String(count))
    .join(' / ')
  return {
    sourceId,
    name: build.name.trim() || 'My character',
    classes,
    trainedLevel: trainedCharacterLevel(sheet),
    level,
    modifiers,
    abilityModifiers,
    untrainedSkills,
    core: coreProfile(sheet, build, catalog),
    skipped: sheet.issues.length,
    issues: sheet.issues.map((issue) => {
      const decision = build.levels[issue.level - 1]?.decisions[issue.index]
      return {
        level: issue.level,
        reason: issue.reason,
        ...(decision && { selection: decisionLabel(decision, catalog) })
      }
    })
  }
}

export async function importSavedCharacter(
  sourceId: number,
  build: Build,
  level: number,
  aliases?: ReadonlyMap<string, string>
) {
  const catalog = await loadCharacterCatalog()
  const treeIds = new Set(
    build.levels
      .slice(0, level)
      .flatMap((l) => l.decisions.flatMap((d) => (d.kind === 'rank' && catalog.treeIndex.has(d.tree) ? [d.tree] : [])))
  )
  for (const tree of await Promise.all([...treeIds].map((id) => catalog.loadTree(id)))) catalog.trees.set(tree.id, tree)
  return snapshotCharacter(sourceId, build, level, catalog, aliases)
}
