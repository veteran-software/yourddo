import { spellCapacity, spellModel } from './spellbook'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MantineProvider } from '@mantine/core'
import { SheetDefenses } from './SheetDefenses'
import { combinedLoadoutEffects, isImportedCharacter } from '../gearPlanner/importedCharacter'
import { createEmptyGearPlannerEquipment } from '../gearPlanner/planner'
import { aggregateEffectSummary, collectEquippedEffects } from '../gearPlanner/effects'
import { abilityModifier, coreProfile, resolveCore, castingAbilities } from './coreStats'
import { loadItemCatalog } from '../gearPlanner/itemCatalog'
import { statValue } from '../gearPlanner/loadoutComparison'
import { snapshotCharacter } from '../gearPlanner/characterImport'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  castingChoiceNames,
  loadCharacterCatalog,
  resolveCasting,
  stanceFamily,
  stancesConflict,
  type Catalog,
  type Feature
} from './catalog'
import { characterExport } from './buildExport'
import { previewQuickStart } from './quickStartPlan'
import { pastLifeProgress, setPastLifeCount } from './pastLives'
import { recommendDestinies } from './destinyRecommendations'
import { lastPlannedLevel, newBuild, newLevel, parseBuild, type Build, type Decision } from './model'
import {
  calculate,
  plannedDestinies,
  destinyUnlockCount,
  eligibleAlignments,
  rankPurchase,
  skillScore,
  skillTraining,
  refundTree,
  removalBlocker,
  treeProblem
} from './sheet'

it('counts class training and later decisions toward the last planned level', () => {
  const { levels } = newBuild()
  expect(lastPlannedLevel({ levels })).toBe(0)
  levels[0].classId = 1879048302
  levels[20].decisions.push({ kind: 'feat', slot: 'Epic', id: 1 })
  expect(lastPlannedLevel({ levels })).toBe(21)
  levels[20].decisions = []
  expect(lastPlannedLevel({ levels })).toBe(1)
})

it('round-trips build decisions and rejects invalid imported purchases', () => {
  const b = newBuild()
  b.levels[0].decisions.push({ kind: 'rank', tree: 1, location: 2, rank: 3, choice: 4, pool: 'Racial AP' })
  expect(parseBuild(JSON.stringify(b))).toEqual(b)
  expect(() =>
    parseBuild(JSON.stringify({ ...b, levels: [{ ...b.levels[0], decisions: [{ kind: 'rank' }] }] }))
  ).toThrow()
})
it('opens a full 36-level plan and upgrades shorter saves without keeping player-entered awards', () => {
  const b = newBuild()
  expect(b.levels).toHaveLength(36)
  const decisions: Decision[] = [{ kind: 'ability', ability: 'Intelligence' }]
  const saved = parseBuild(
    JSON.stringify({
      ...b,
      tomes: undefined,
      reaperPoints: undefined,
      levels: [{ classId: 123, decisions, allowances: { General: 4 } }]
    })
  )
  expect(saved.levels).toHaveLength(36)
  expect(saved.levels[0]).toEqual({ classId: 123, decisions })
  expect(saved.levels[35]).toEqual(newLevel())
  expect(saved.tomes).toEqual({})
  expect(saved.reaperPoints).toBe(0)
})

// Uses the same release and resource loader as the page. Enable alongside the Gear Planner CDN checks.
describe.runIf(import.meta.env.VITE_GEAR_PLANNER_CDN === '1')('published character package', () => {
  let data: Catalog
  const warlock = 1879098842,
    wizard = 1879048206,
    fighter = 1879048302,
    sorcerer = 1879048203
  const scholar = 1879212774,
    magus = 1879263449,
    angel = 1879263443
  beforeAll(async () => {
    const native = globalThis.fetch
    vi.stubGlobal('fetch', (input: string, init?: RequestInit) =>
      native(input.replace('/data-cdn/', 'https://cdn.yourddo.com/'), init)
    )
    data = await loadCharacterCatalog()
    for (const id of [scholar, magus, angel]) data.trees.set(id, await data.loadTree(id))
  }, 60000)
  afterAll(() => vi.unstubAllGlobals())
  function build(classes: number[]): Build {
    return { ...newBuild(), raceId: 1879048432, levels: classes.map((id) => newLevel(id)) }
  }
  it('rejects impossible starting scores in gear and text exports while allowing unfinished allocations', () => {
    const b = build([warlock])
    for (const [cha, con, valid] of [[40, 8, false], [18, 18, false], [16, 8, true]] as const) {
      b.abilities.Charisma = cha
      b.abilities.Constitution = con
      const restored = parseBuild(JSON.stringify(b))
      const sheet = calculate(restored, data)
      for (const output of [() => snapshotCharacter(1, restored, 1, data), () => characterExport(restored, data, sheet)]) {
        if (valid) expect(output).not.toThrow()
        else expect(output).toThrow(/starting/i)
      }
    }
  })
  it('scales per-level bonuses by attained levels on the sheet and imported snapshot', () => {
    const b = newBuild()
    b.raceId = 1879048432
    b.levels[0].classId = fighter
    const feat = [...data.feats.values()].find((f) => f.name === 'Toughness')
    if (!feat) throw Error('Missing Toughness')
    const catalog = { ...data, feats: new Map(data.feats) }
    catalog.feats.set(feat.id, {
      ...feat,
      statChanges: [
        ...(feat.statChanges ?? []),
        {
          statId: data.sheetRules.spellPoints.featStatId,
          operation: 'Add',
          value: 2,
          perCharacterLevel: 1
        }
      ]
    })
    b.levels[0].decisions.push({ kind: 'feat', slot: 'General', id: feat.id })
    for (const [trained, expected] of [
      [1, 3],
      [2, 4],
      [20, 38]
    ]) {
      for (const row of b.levels.slice(0, trained)) row.classId = fighter
      const snapshot = snapshotCharacter(1, b, 36, catalog)
      expect(snapshot.modifiers).toContainEqual(
        expect.objectContaining({ source: 'Toughness', stat: 'Maximum Hit Points', value: expected })
      )
      expect(snapshot.core.values.featSP).toBe(expected)
    }
  })
  it('requires earned levels for heroic and epic ability increases in the picker and verified replay', () => {
    const b = newBuild()
    b.raceId = 1879048432
    b.levels[0].classId = fighter
    for (const level of [4, 24, 32, 36]) {
      expect(calculate(b, data, level, true, true).abilityAvailable).toBe(false)
      b.levels[level - 1].decisions.push({ kind: 'ability', ability: 'Constitution' })
    }
    b.levels[3].classId = fighter
    const invalid = calculate(b, data, 36, true, true)
    expect(invalid.stats.Constitution).toBe(b.abilities.Constitution)
    expect(invalid.issues.filter((issue) => issue.index === 0).map((issue) => issue.level)).toEqual([4, 24, 32, 36])
    for (const row of b.levels.slice(0, 20)) row.classId = fighter
    expect(calculate(b, data, 36, true, true).stats.Constitution).toBe(b.abilities.Constitution + 4)
    expect(calculate(b, data, 28, true, true).abilityAvailable).toBe(true)
  })
  function rank(tree: number, location: number, n = 1, branch = 0): Extract<Decision, { kind: 'rank' }> {
    const treeKind = data.treeIndex.get(tree)?.kind
    const node = data.trees.get(tree)?.nodes.find((v) => v.location === location)
    const choice = node?.ranks.find((v) => v.rank === n)?.choices[branch]
    if (!choice) throw Error('Purchase absent from published roster')
    return {
      kind: 'rank',
      tree,
      location,
      rank: n,
      choice: choice.id,
      pool: treeKind === 'reaper' ? 'Reaper Points' : treeKind === 'epic-destiny' ? 'Destiny Points' : 'Ordinary AP'
    }
  }
  it('replays class, iconic and multiclass point pools through the imported sheet', () => {
    const byName = (name: string) => {
      const cls = [...data.classes.values()].find((c) => c.name === name)
      if (!cls) throw Error('Missing class ' + name)
      return cls.id
    }
    function character(names: string[], scores: Record<string, number>, iconic = false) {
      const b = build(names.map(byName))
      b.alignment = 'Lawful Good'
      if (iconic) {
        b.levels[0].classId = null
        b.iconicId = byName('Dark Bargainer')
        b.raceId = data.classes.get(b.iconicId)?.raceId ?? null
      }
      const race = data.races.get(b.raceId ?? -1)
      for (const [ability, score] of Object.entries(scores))
        b.abilities[ability] = score - (race?.abilityModifiers?.[ability] ?? 0)
      const snapshot = snapshotCharacter(1, b, names.length, data)
      expect(isImportedCharacter(JSON.parse(JSON.stringify(snapshot)))).toBe(true)
      const core = resolveCore(snapshot.core, scores, () => 0)
      const totals = new Map(
        aggregateEffectSummary(
          combinedLoadoutEffects([], snapshot, createEmptyGearPlannerEquipment(), 'Character')
        ).map((s) => [s.name, s.total])
      )
      expect(totals.get('Maximum Spell Points') ?? 0).toBe(core.maximumSP)
      expect(totals.get('Maximum Ki') ?? 0).toBe(core.maximumKi)
      return core
    }
    expect(abilityModifier(9)).toBe(-1)
    expect(character(['Warlock'], { Charisma: 16 }, true)).toMatchObject({ maximumSP: 160, maximumKi: 0 })
    expect(character(['Warlock'], { Charisma: 18 }, true).maximumSP).toBe(170)
    expect(character(['Warlock', 'Ranger'], { Charisma: 16, Wisdom: 14 }).maximumSP).toBe(180)
    expect(character(['Monk'], { Wisdom: 16 }).maximumKi).toBe(65)
    expect(character(['Monk'], { Wisdom: 18 }).maximumKi).toBe(70)
    expect(character(['Monk', 'Monk'], { Wisdom: 16 }).maximumKi).toBe(75)
    expect(character(['Monk', 'Sacred Fist'], { Wisdom: 16, Charisma: 14 }).maximumKi).toBe(115)
    const casting = {
      spellbookFile: '',
      castingAbility: 'Charisma',
      dcAbility: 'Wisdom',
      highestAbilityForSpellDC: ['Intelligence', 'Wisdom']
    }
    expect(castingAbilities(casting, 'points')).toEqual(['Charisma'])
    expect(castingAbilities(casting, 'dc')).toEqual(['Intelligence', 'Wisdom'])
  })
  it('uses the selected progression for every published class, archetype and iconic origin', () => {
    for (const origin of data.classes.values()) {
      const iconic = origin.kind === 'iconic'
      const cls = iconic ? data.classes.get(origin.startingClassId ?? -1) : origin
      if (!cls) throw Error('Missing starting class for ' + origin.name)
      const b = build(Array<number>(20).fill(cls.id))
      if (iconic) {
        b.iconicId = origin.id
        b.raceId = origin.raceId ?? null
        b.levels[0].classId = null
      }
      b.alignment = eligibleAlignments(b, data)[0]
      for (const level of [1, 20]) {
        const p = snapshotCharacter(1, b, level, data).core
        const gains = data.books.get(cls.spellcasting?.spellbookFile ?? '')?.spellPointGainsByClassLevel ?? []
        expect(p.values.classSP, origin.name).toBe(gains.slice(0, level).reduce((sum, n) => sum + n, 0))
        expect(p.casters.length, origin.name).toBe(gains.slice(0, 20).some((n) => n > 0) ? 1 : 0)
        expect(p.values.classKi, origin.name).toBe(cls.maximumKiByClassLevel?.[level - 1] ?? 0)
      }
    }
  })
  it('resolves armor and shields through their published category effect libraries', async () => {
    const { datasets } = await loadItemCatalog('sheet-defense')
    const rows = datasets.flatMap((d) => d.records)
    const item = (name: string) => {
      const found = rows.find((i) => i.name === name)
      if (!found) throw Error('Missing item ' + name)
      return found
    }
    const b = build([fighter])
    b.abilities.Dexterity = 10
    const profile = snapshotCharacter(1, b, 1, data).core
    const ac = (armor?: (typeof rows)[number], off?: (typeof rows)[number], dex = 10) =>
      resolveCore(profile, { Dexterity: dex }, () => 0, armor, off)
    expect(ac(item('Armor of the Amok'))).toMatchObject({ armorAC: 7, armorClass: 17 })
    const shield = item('Dhakaani Shield')
    expect(ac(undefined, { ...shield, baseStats: {} }).armorClass).toBeUndefined()
    expect(shield.baseStats?.[profile.shieldField]).toBe(3)
    expect(ac(undefined, shield)).toMatchObject({ armorClass: 15, blocking: 2 })
    profile.blocking = true
    expect(ac(undefined, shield).armorClass).toBe(17)
    for (const [name, base] of [
      ['Increased Potential', 3],
      ['Epic Increased Potential', 6]
    ] as const) {
      const withBase = item(name)
      expect(withBase.baseStats?.[profile.shieldField]).toBe(base)
      expect(ac(undefined, withBase).shieldAC).toBe(base)
      expect(withBase.blockingEffects).toContainEqual(
        expect.objectContaining({ name: 'Save: Reflex', modifier: name === 'Increased Potential' ? 5 : 12 })
      )
      expect(ac(undefined, { ...withBase, baseStats: { [profile.shieldField]: 0 } }).shieldAC).toBe(0)
    }
    expect(
      ac({ ...item('Armor of the Amok'), baseStats: { [profile.armorField]: 4, [profile.dexField]: 0 } }, undefined, 18)
        .dexAC
    ).toBe(0)
    expect(ac(undefined, shield, 9).dexAC).toBe(-1)
    const equipment = createEmptyGearPlannerEquipment()
    equipment['Off Hand'] = {
      id: 'test-shield',
      slot: 'Off Hand',
      sourceFile: 'test',
      minimumLevel: 1,
      source: item('Increased Potential')
    }
    const snapshot = snapshotCharacter(1, b, 1, data)
    const gear = collectEquippedEffects(equipment)
    const totals = () =>
      new Map(
        aggregateEffectSummary(combinedLoadoutEffects(gear, snapshot, equipment, 'Character')).map((s) => [
          s.name,
          s.total
        ])
      )
    const standing = totals()
    snapshot.core.blocking = true
    expect(standing.get('Armor Class')).toBe(13)
    expect(totals().get('Armor Class')).toBe(15)
    expect(totals().get('Blocking Armor Bonus')).toBe(2)
    expect((totals().get('Save: Reflex') ?? 0) - (standing.get('Save: Reflex') ?? 0)).toBe(5)
  }, 60000)
  it('applies each equipped armor check penalty to the published skills and older imported scores', () => {
    const b = build([fighter])
    b.abilities.Strength = 14
    const snapshot = snapshotCharacter(1, b, 1, data)
    const legacy = { ...snapshot, abilityModifiers: snapshot.abilityModifiers.map(({ stat, times, ability }) => ({ stat, times, ability })) }
    const equipment = createEmptyGearPlannerEquipment()
    const scores = (character = snapshot) => {
      const totals = new Map(aggregateEffectSummary(combinedLoadoutEffects(collectEquippedEffects(equipment), character, equipment, 'Character')).map(s => [s.name, s.total]))
      return ['Jump', 'Swim', 'Spot'].map(name => totals.get('Skill: ' + name))
    }
    expect(scores()).toEqual([2, 2, -1])
    equipment.Armor = { id: 'plate', slot: 'Armor', sourceFile: '', minimumLevel: 1, source: {
      name: 'Plate', baseStats: { Combat_SkillCheckPenalty: -6 }, enchantments: [{ name: 'Armor Check Penalty', modifier: 1 }]
    } }
    expect(scores()).toEqual([-3, -8, -1])
    equipment['Off Hand'] = { id: 'shield', slot: 'Off Hand', sourceFile: '', minimumLevel: 1, source: {
      name: 'Shield', baseStats: { Combat_SkillCheckPenalty: -2 }
    } }
    expect(scores()).toEqual([-5, -12, -1])
    expect(scores(legacy)).toEqual(scores())
    equipment.Armor = null
    expect(scores()).toEqual([0, -2, -1])
    equipment['Off Hand'].source.baseStats = { Combat_SkillCheckPenalty: 0 }
    expect(scores()).toEqual([2, 2, -1])
  })

  it('uses the stronger armor and shield bonuses while retaining other AC types', () => {
    const b = build([fighter])
    b.abilities.Dexterity = 10
    const snapshot = snapshotCharacter(1, b, 1, data)
    const equipment = createEmptyGearPlannerEquipment()
    const ac = () => aggregateEffectSummary(combinedLoadoutEffects(
      collectEquippedEffects(equipment), snapshot, equipment, 'Character'
    )).find(s => s.name === 'Armor Class')
    equipment.Wrists = { id: 'bracers', slot: 'Wrists', sourceFile: 'test', minimumLevel: 1,
      source: { name: 'Black Widow Bracers', enchantments: [{ name: 'Armor Class', bonus: 'Armor', modifier: 4 }] } }
    expect(ac()?.total).toBe(14)
    equipment.Armor = { id: 'armor', slot: 'Armor', sourceFile: 'test', minimumLevel: 1,
      source: { name: 'Armor of the Amok', type: 'Medium Armor', baseStats: { [snapshot.core.armorField]: 4 },
        enchantments: [{ name: 'Enhancement Bonus', modifier: 3 }] } }
    expect(ac()?.total).toBe(17)
    expect(ac()?.groups.find(g => g.bonusType === 'armor')?.entries.filter(e => e.isEffective)).toHaveLength(1)
    equipment['Off Hand'] = { id: 'shield', slot: 'Off Hand', sourceFile: 'test', minimumLevel: 1,
      source: { name: 'Shield', type: 'Shield', baseStats: { [snapshot.core.shieldField]: 2 } } }
    equipment.Head = { id: 'helm', slot: 'Head', sourceFile: 'test', minimumLevel: 1, source: { name: 'Helm',
      enchantments: [{ name: 'Armor Class', bonus: 'Shield', modifier: 5 }, { name: 'Armor Class', bonus: 'Deflection', modifier: 1 }] } }
    expect(ac()?.total).toBe(23)
  })
  it('recalculates centered AC for both hands, trained exceptions, and explicitly uncentered builds', () => {
    const b = build([1879075829])
    b.alignment = 'Lawful Good'
    b.abilities.Wisdom = 16
    b.abilities.Dexterity = 10
    const snapshot = snapshotCharacter(1, b, 1, data)
    const equipment = createEmptyGearPlannerEquipment()
    const ac = () => aggregateEffectSummary(combinedLoadoutEffects([], snapshot, equipment, 'Character'))
      .find(s => s.name === 'Armor Class')?.total
    expect(ac()).toBe(13)
    const weapon = (type: string, slot: 'Main Hand' | 'Off Hand') =>
      ({ id: type, source: { name: type, type }, slot, sourceFile: 'test', minimumLevel: 1 })
    equipment['Main Hand'] = weapon('Great Sword', 'Main Hand')
    expect(ac()).toBe(10)
    const sheet = calculate(b, data, 1, true)
    sheet.feats.set(1879177591, 1) // One With The Blade alone does not confer every focus.
    snapshot.core = coreProfile(sheet, b, data)
    expect(ac()).toBe(10)
    sheet.feats.set(1879177079, 1)
    snapshot.core = coreProfile(sheet, b, data)
    expect(ac()).toBe(13)
    equipment['Main Hand'] = weapon('Kama', 'Main Hand')
    equipment['Off Hand'] = weapon('Dagger', 'Off Hand')
    expect(ac()).toBe(10)
    equipment['Off Hand'].source.enchantments = [{ name: 'Ki Weapon' }]
    expect(ac()).toBe(13)
    snapshot.core.uncentered = true
    expect(ac()).toBe(10)
  })
  it('scales only effect SP, changes casting abilities with gear, and applies conversions in order', () => {
    const b = build([1879098830, fighter])
    b.abilities.Charisma = 12
    b.abilities.Wisdom = 16
    b.negativeLevels = 1
    const snapshot = snapshotCharacter(1, b, 2, data),
      p = snapshot.core
    expect(p.values.effectScale).toBe(1.5)
    p.values.finalScalar = 1.15
    const bonuses = (name: string) => (name === 'Maximum Spell Points' ? 5.5 : 0)
    const scores = { Charisma: 18, Wisdom: 16 }
    const result = resolveCore(p, scores, bonuses)
    expect(result.abilitySP).toBe(40)
    expect(result.effectSP).toBe(8)
    expect(result.maximumSP).toBe(Math.trunc(Math.trunc((p.values.classSP + 40 + p.values.featSP + 8) * 0.9) * 1.15))
    const equipment = createEmptyGearPlannerEquipment()
    equipment.Head = {
      id: 'caster-item',
      slot: 'Head',
      sourceFile: 'helmet.json',
      minimumLevel: 1,
      source: {
        name: 'Caster test item',
        type: 'Helmet',
        enchantments: [
          { name: 'Charisma', modifier: 6, bonus: 'Enhancement' },
          { name: 'Maximum Spell Points', modifier: 5, calculationValue: 5.5, bonus: 'Enhancement' },
          { name: 'Temporary Spell Points', modifier: 20 }
        ]
      }
    }
    const withGear = aggregateEffectSummary(
      combinedLoadoutEffects(collectEquippedEffects(equipment), snapshot, equipment, 'Character')
    )
    expect(withGear.find((s) => s.name === 'Maximum Spell Points')?.total).toBe(result.maximumSP)
    expect(withGear.find((s) => s.name === 'Temporary Spell Points')?.total).toBe(20)
    const epicCaster = build(Array<number>(20).fill(sorcerer))
    epicCaster.levels.push(newLevel(), newLevel())
    const heroic = snapshotCharacter(1, epicCaster, 20, data).core,
      later = snapshotCharacter(1, epicCaster, 22, data).core
    expect(later.casters).toEqual(heroic.casters)
    expect(later.values.classSP).toBe(heroic.values.classSP)
    expect(later.values.effectScale).toBe(2)
  })
  it('gates Inner Focus on Monk or the active mantle and never turns item Ki into a pool', () => {
    const monk = 1879075829,
      mantle = 1879268315
    const feature = data.feats.get(1879268364)
    if (!feature) throw Error('Missing Inner Focus')
    for (const [cls, active, expected] of [
      [monk, false, 20],
      [fighter, false, 0],
      [fighter, true, 20]
    ] as const) {
      const b = build(Array<number>(20).fill(cls))
      b.alignment = 'Lawful Good'
      b.levels.push(newLevel(), newLevel())
      const s = calculate(b, data, 22, true)
      s.sources.set(feature.id, { feature, count: 2 })
      if (active) s.active.add(mantle)
      const p = coreProfile(s, b, data)
      expect(p.values.effectKi).toBe(expected)
      const { maximumKi } = resolveCore(p, { Wisdom: 16 }, (name) => (name === 'Maximum Ki' ? 5 : 0))
      if (cls === monk) expect(maximumKi).toBe(p.values.classKi + 15 + 20 + 5)
      else if (active) expect(maximumKi).toBeUndefined()
      else expect(maximumKi).toBe(0)
    }
  })
  it('compares adjusted armor, adjusts the winning shield, and applies the final AC multiplier after blocking', () => {
    const b = build([fighter])
    const p = snapshotCharacter(1, b, 1, data).core
    Object.assign(p.values, {
      innateArmor: 7,
      innateAdjustment: 0.25,
      armorAdjustment: 0.5,
      innateShield: 5,
      shieldAdjustment: 0.5,
      totalAdjustment: 0.15
    })
    const armor = { name: 'Armor', type: 'Light Armor', baseStats: { [p.armorField]: 5, [p.dexField]: 2 } }
    const shield = { name: 'Shield', type: 'Large Shield', baseStats: { [p.shieldField]: 3, [p.dexField]: 4 } }
    const resolve = () => resolveCore(p, { Dexterity: 18 }, () => 0, armor, shield)
    expect(resolve()).toMatchObject({ dexAC: 2, armorAC: 8, shieldAC: 7, armorClass: 31 })
    p.blocking = true
    expect(resolve().armorClass).toBe(33)
    p.deniedDex = true
    expect(resolve().dexAC).toBe(0)
  })
  it('imports verified build decisions through the selected level and takes equipment conditions from the loadout', () => {
    const b = build(Array<number>(11).fill(1879048299))
    b.name = 'Raging Barbarian'
    b.equipmentHP = 999
    b.mediumArmorEquipped = false
    const toggle: Decision = { kind: 'toggle', id: 1879049404, active: true }
    b.levels[10].decisions.push(toggle)
    const early = snapshotCharacter(1, b, 5, data)
    const later = snapshotCharacter(1, b, 11, data)
    expect(early.classes).toBe('Barbarian 5')
    expect(early.modifiers.some((m) => m.source.startsWith('Greater Rage'))).toBe(false)
    expect(later.modifiers.some((m) => m.source === 'Equipment')).toBe(false)
    expect(later.modifiers).toContainEqual(
      expect.objectContaining({ stat: 'Maximum Hit Points', source: 'Heroic Durability', value: 30 })
    )
    expect(later.modifiers).toContainEqual(
      expect.objectContaining({ stat: 'Maximum Hit Points', source: 'Class levels', value: 132 })
    )
    expect(later.modifiers).toContainEqual(
      expect.objectContaining({ stat: 'Melee Power', value: 10, source: 'Greater Rage · Barbarian Rage active' })
    )
    expect(later.modifiers).toContainEqual(
      expect.objectContaining({ stat: 'Physical Resistance Rating', value: 10, mediumArmor: true })
    )
    b.levels[10].decisions = []
    expect(snapshotCharacter(1, b, 11, data).modifiers.some((m) => m.mediumArmor)).toBe(false)
  })
  it('imports the level, selection and reason for each issue through the snapshot level', () => {
    const b = build([fighter, fighter, fighter])
    b.raceId = null
    const rage: Decision = { kind: 'toggle', id: 1879049404, active: true }
    b.levels[1].decisions.push(rage)
    b.levels[2].decisions.push(rage)
    expect(snapshotCharacter(1, b, 2, data)).toMatchObject({
      skipped: 2,
      issues: [
        { level: 1, reason: 'Select a race' },
        { level: 2, selection: 'Activate Barbarian Rage', reason: 'Requires the purchased stance or mantle' }
      ]
    })
  })
  it('applies Heroic Durability once and caps only the class-level HP pool', () => {
    const b = build(Array<number>(10).fill(fighter))
    b.abilities.Dexterity = 17
    b.abilities.Strength = 17
    const replay = () => calculate(b, data, 10, true)
    const base = replay()
    expect(base.classHP).toMatchObject({ heroic: 100, subtotal: 130, stylePercent: 0 })
    expect(base.combatChance).toEqual({ offhand: 20, strikethrough: 20 })
    expect(base.startingParameters.get(268458400)).toBe(2.6)
    expect(base.startingParameters.get(268484567)).toBe(0.7)
    expect(
      [...base.totals.keys()].filter((k) =>
        /Rune Arm|Crossbow Reload|Offhand Strike Chance|Base Hit Point Bonus Cap|Shot on the Run Activation/.test(k)
      )
    ).toEqual([])
    const multi = calculate(build([fighter, wizard]), data)
    expect(multi.feats.get(1879057137)).toBe(1)
    expect(multi.modifierSources.get('Hit Points')?.filter((v) => v.name === 'Heroic Durability')).toMatchObject([
      { value: 30 }
    ])
    b.levels[0].decisions.push({ kind: 'feat', slot: 'General', id: 1879049050 })
    expect(replay().classHP.subtotal).toBe(155)
    expect(replay().combatChance.offhand).toBe(40)
    expect(replay().totals.get('Offhand Strike Chance (percentage points)')).toBe(20)
    b.levels[0].decisions.push({ kind: 'feat', slot: 'Class', id: 1879052609 })
    b.levels[2].decisions.push({ kind: 'feat', slot: 'General', id: 1879052676 })
    b.levels[5].decisions.push({ kind: 'feat', slot: 'General', id: 1879049051 })
    expect(replay().classHP.subtotal).toBe(230)
    b.levels[8].decisions.push({ kind: 'feat', slot: 'General', id: 1879052610 })
    const capped = replay()
    expect(capped.issues).toEqual([])
    expect(capped.classHP).toMatchObject({ stylePercent: 100, styleBonus: 100, subtotal: 230 })
    b.equipmentHP = 53
    expect(replay().classHP).toEqual(capped.classHP)
    expect(replay().totals.get('Hit Points')).toBe((capped.totals.get('Hit Points') ?? 0) + 53)
    b.levels.push(
      ...Array.from({ length: 10 }, () => newLevel(fighter)),
      ...Array.from({ length: 12 }, () => newLevel())
    )
    expect(calculate(b, data, 30).classHP).toMatchObject({
      heroic: 200,
      postHeroic: 100,
      styleBonus: 250,
      subtotal: 580
    })
    expect(calculate(b, data, 32).classHP).toMatchObject({
      heroic: 200,
      postHeroic: 120,
      styleBonus: 260,
      subtotal: 610
    })
  })

  it('filters internal stat changes on independently trained feats without hiding real bonuses that share their IDs', () => {
    const jumpFocus = data.feats.get(1879052461)
    if (!jumpFocus) throw Error('Missing Skill Focus: Jump')
    const feats = new Map(data.feats)
    feats.set(jumpFocus.id, {
      ...jumpFocus,
      statChanges: [
        { statId: 989876543, operation: 'LogicalOr', value: 1 },
        { statId: 989876544, operation: 'Add', value: 4 },
        { statId: 268438125, displayName: 'Internal activation', internal: true, operation: 'Add', value: 3 },
        { statId: 268438125, displayName: 'Independent activation bonus', operation: 'Add', value: 2 },
        {
          statId: 268458397,
          displayName: 'Rune Arm: Charge Rate',
          operation: 'Add',
          unit: 'percent',
          percentBasis: 'relative',
          value: 5
        }
      ]
    })
    const b = build([fighter])
    b.levels[0].decisions.push({ kind: 'feat', id: jumpFocus.id, slot: 'General' })
    const s = calculate(b, { ...data, feats }, 1, true)
    expect([...s.totals.keys()].some(label => /98987654|Stat undefined/.test(label))).toBe(false)
    expect(s.totals.has('Internal activation')).toBe(false)
    expect(s.totals.get('Independent activation bonus')).toBe(2)
    expect(s.totals.get('Rune Arm: Charge Rate (%)')).toBe(5)
    expect(s.modifierSources.get('Rune Arm: Charge Rate (%)')?.map((bonus) => bonus.name)).toEqual([jumpFocus.name])
  })

  it('counts automatic style grants and repeated Natural Fighting acquisitions from the catalog', () => {
    const rangerId = 1879048304
    const ranger = build([rangerId, rangerId])
    expect(calculate(ranger, data).classHP.stylePercent).toBe(25)
    const druid = build(Array<number>(9).fill(1879141083))
    for (const level of [3, 6, 9])
      druid.levels[level - 1].decisions.push({ kind: 'feat', slot: 'General', id: 1879161084 })
    const s = calculate(druid, data, 9, true)
    expect(s.feats.get(1879161084)).toBe(3)
    expect(s.classHP.stylePercent).toBe(75)
    druid.levels.push(...Array.from({ length: 11 }, () => newLevel(1879141083)), newLevel(), newLevel())
    druid.levels[21].decisions.push({ kind: 'feat', slot: 'Destiny', id: 1879268086 })
    const perfect = calculate(druid, data, 22)
    expect(perfect.feats.has(1879268086)).toBe(true)
    expect(perfect.classHP.stylePercent).toBe(100)
  })

  it('attributes Greater Rage only while raging and gates PRR on medium armor', () => {
    const b = build(Array<number>(11).fill(1879048299))
    const power = (s: ReturnType<typeof calculate>, stat: string) =>
      s.modifierSources
        .get(stat)
        ?.filter((v) => v.name === 'Greater Rage')
        .map((v) => v.value) ?? []
    const check = (melee: number[], prr: number[]) => {
      const s = calculate(b, data, 11, true)
      expect(s.issues).toEqual([])
      expect(power(s, 'Melee Power')).toEqual(melee)
      expect(power(s, 'Physical Resistance Rating')).toEqual(prr)
    }
    check([], [])
    b.levels[10].decisions.push({ kind: 'toggle', id: 1879049404, active: true })
    check([10], [])
    b.mediumArmorEquipped = true
    check([10], [10])
    b.levels[10].decisions.push({ kind: 'toggle', id: 1879049404, active: false })
    check([], [])
    b.levels[0].decisions.push({ kind: 'toggle', id: 1879049404, active: true })
    expect(power(calculate(b, data, 1, true), 'Melee Power')).toEqual([])
  })
  it('identifies the missing body armor input and accepts an explicitly entered zero', () => {
    const b = build([fighter])
    b.raceId = 1879048436
    b.levels[0].decisions = [{ kind: 'feat', slot: 'General', id: 1879056424 }]
    const render = () => renderToStaticMarkup(createElement(MantineProvider, {
      children: createElement(SheetDefenses, { build: b, sheet: calculate(b, data), data, update: vi.fn() })
    }))
    expect(render()).toContain('Enter the body armor contribution in Combat conditions.')
    b.bodyArmorBonus = 0
    expect(render()).not.toContain('Enter the body armor contribution in Combat conditions.')
  })
  it('shows final Maximum Hit Points and offers its calculation on the character sheet', () => {
    const b = build(Array<number>(4).fill(fighter))
    b.abilities.Constitution = 9
    const sheet = calculate(b, data, 4)
    expect(sheet.classHP.subtotal).toBe(70)
    const html = renderToStaticMarkup(
      createElement(MantineProvider, {
        children: createElement(SheetDefenses, { build: b, sheet, data, update: vi.fn() })
      })
    )
    expect(html).toMatch(/Maximum Hit Points<\/span>.*?<b>66<\/b>/)
    expect(html).toContain('aria-label="Show calculation for Maximum Hit Points"')
  })
  it('trains all three Reaper trees from level 4 using a shared RP budget and Reaper-only bonuses', async () => {
    const trees = [...data.treeIndex.values()].filter((tree) => tree.kind === 'reaper')
    expect(trees.map((tree) => tree.name).sort()).toEqual(['Dire Thaumaturge', 'Dread Adversary', 'Grim Barricade'])
    for (const tree of trees) data.trees.set(tree.id, await data.loadTree(tree.id))
    const [dire, dread, grim] = [...trees].sort((a, b) => a.name.localeCompare(b.name)).map((t) => t.id)
    const b = build(Array<number>(6).fill(fighter))
    b.reaperPoints = 10
    const core = rank(dire, 31)
    b.levels[2].decisions = [core]
    const early = calculate(b, data, 3)
    expect(early.issues.at(-1)?.reason).toContain('level 4')
    expect(early.spent.size).toBe(0)
    expect(early.pools['Reaper Points']).toBe(0)
    b.levels[2].decisions = []
    b.levels[3].decisions = [
      core,
      rank(dread, 31),
      rank(grim, 31),
      rank(grim, 4),
      rank(grim, 3),
      rank(grim, 1),
      rank(grim, 1, 2, 0),
      rank(dire, 1),
      rank(dire, 1, 2)
    ]
    const incomplete = { ...b, levels: b.levels.map((l, i) => (i > 0 && i < 4 ? { ...l, classId: null } : l)) }
    const untrained = calculate(incomplete, data, 4, true)
    expect(untrained.spent.size).toBe(0)
    expect(untrained.pools['Reaper Points']).toBe(0)
    expect(untrained.issues.some((issue) => issue.reason.includes('level 4'))).toBe(true)
    incomplete.levels.push(newLevel(fighter))
    expect(calculate(incomplete, data, 7, true).pools['Reaper Points']).toBe(10)
    const tomeBuild = {
      ...newBuild(),
      tomes: { Strength: 8 },
      skillTomes: { [data.skills.keys().next().value ?? -1]: 8 }
    }
    for (let i = 0; i < 4; i++) tomeBuild.levels[i] = newLevel(fighter)
    for (const level of [4, 22]) {
      const sheet = calculate(tomeBuild, data, level, true)
      expect(sheet.tomes.get('Strength')).toBe(3)
      expect([...sheet.skillTomes.values()]).toEqual([3])
    }
    const s = calculate(b, data, 4)
    expect(s.issues).toEqual([])
    expect(s.pools['Reaper Points']).toBe(0)
    expect(s.pools['Ordinary AP']).toBe(16)
    expect(s.saves).toEqual(calculate(build(Array<number>(4).fill(fighter)), data).saves)
    expect(s.stats.Constitution).toBe(8)
    expect(s.totals.get('Constitution (Reaper only)')).toBe(1)
    expect(s.totals.get('Hit Points (Reaper only)')).toBe(50)
    expect(calculate(b, data, 6).totals.get('Hit Points (Reaper only)')).toBeGreaterThan(50)
    const reaperBonuses = s.modifierSources.get('Hit Points (Reaper only)') ?? []
    expect(reaperBonuses.some((bonus) => bonus.detail === data.trees.get(dread)?.name)).toBe(true)
    expect(reaperBonuses.find((bonus) => bonus.name === 'Reaper HP cap at level 4')?.value).toBeLessThan(0)
    for (const [label, total] of s.totals) {
      const sources = s.modifierSources.get(label) ?? []
      expect(
        sources.reduce((sum, source) => sum + source.value, 0),
        label
      ).toBeCloseTo(total)
    }
    b.abilities.Constitution = 9
    for (const [inReaper, con, hp, fortitude] of [
      [false, 9, 66, 3],
      [true, 10, 120, 4]
    ] as const) {
      const snapshot = snapshotCharacter(1, { ...b, inReaper }, 4, data)
      const totals = new Map(
        aggregateEffectSummary(
          combinedLoadoutEffects([], snapshot, createEmptyGearPlannerEquipment(), 'Character')
        ).map((row) => [row.name, row.total])
      )
      expect(totals.get('Constitution')).toBe(con)
      expect(totals.get('Maximum Hit Points')).toBe(hp)
      expect(totals.get('Save: Fortitude')).toBe(fortitude)
      expect(snapshot.modifiers.some((m) => m.stat.includes('Reaper only'))).toBe(false)
    }
    expect(s.totals.get('Maximum Reaper Charges')).toBe(1)
    expect(rankPurchase(rank(dire, 1, 3), s, b, data)).toContain('Costs 1 Reaper Points')
    expect(rankPurchase({ ...rank(dire, 1, 3), pool: 'Ordinary AP' }, s, b, data)).toContain('incompatible')
    expect(parseBuild(JSON.stringify(b)).reaperPoints).toBe(10)
    for (const report of [characterExport(b, data, s).forum, characterExport(b, data, s).discord]) {
      for (const tree of trees) expect(report).toContain(tree.name)
      expect(report).toContain('Reaper · ')
      expect(report).toContain('6 RP')
    }
    expect(calculate(refundTree(b, grim, data), data, 4).pools['Reaper Points']).toBe(6)
  })
  it('trains tier five and the final core in all three Reaper trees independently', async () => {
    const b = build(Array<number>(20).fill(fighter))
    b.levels.push(...Array.from({ length: 10 }, () => newLevel()))
    const trees = await Promise.all(
      [...data.treeIndex.values()].filter((t) => t.kind === 'reaper').map((t) => data.loadTree(t.id))
    )
    expect(trees).toHaveLength(3)
    const catalog = { ...data, trees: new Map(data.trees) }
    for (const tree of trees) {
      catalog.trees.set(tree.id, tree)
      const nodes = [...tree.nodes].sort(
        (left, right) =>
          (left.pointsSpentInTree ?? 0) - (right.pointsSpentInTree ?? 0) ||
          left.tier - right.tier ||
          left.location - right.location
      )
      for (const node of nodes) {
        for (const r of node.ranks) {
          const choice = r.choices[0]
          b.reaperPoints += choice.reaperPointCost ?? 0
          b.levels[29].decisions.push({
            kind: 'rank',
            tree: tree.id,
            location: node.location,
            rank: r.rank,
            choice: choice.id,
            pool: 'Reaper Points'
          })
        }
      }
    }
    const s = calculate(b, catalog)
    expect(s.issues).toEqual([])
    expect(s.pools['Reaper Points']).toBe(0)
    expect(s.tierFive).toEqual({ heroic: null, destiny: null })
    expect(s.capstone).toBeNull()
    for (const t of trees) {
      expect(s.ranks.has(String(t.id) + '/21')).toBe(true)
      expect(s.ranks.has(String(t.id) + '/36')).toBe(true)
    }
  })
  it.each([
    ['Acolyte of the Skin', 'Glare of the Pit', 'Heretical Lore'],
    ['Arcane Trickster', 'Mage Hand: Presto!', 'Hip Flask'],
    ['Blight Caster', 'Poisoned Thorns', 'Beast Form Mastery'],
    ['Dark Apostate', 'Transcend Darkness', 'Master of Shadows'],
    ['Dark Hunter', 'Ferocity', 'Horizon Shot'],
    ['Dragon Disciple', 'Touch of Death', 'To Seek Perfection'],
    ['Dragon Lord', 'Reinforced Armor', 'Sunder Soul'],
    ['Sacred Fist', 'Hardy Defense', 'Ultimate Flame'],
    ['Stormsinger', 'Eye of the Storm', 'Skaldic Scream'],
    ['Wild Mage', 'Wildstrike', 'Elemental Apotheosis: Fire']
  ])('trains split-tree enhancement goals as %s', async (name, tierName, coreName) => {
    const cls = [...data.classes.values()].find((c) => c.kind === 'archetype' && c.name === name)
    if (!cls) throw Error('Missing archetype ' + name)
    const entries = [...data.treeIndex.values()].filter((t) => t.kind === 'class' && t.classIds?.includes(cls.id))
    const trees = await Promise.all(entries.map((t) => data.loadTree(t.id)))
    const catalog = { ...data, trees: new Map(trees.map((t) => [t.id, t])) }
    const goals = trees.flatMap((tree) =>
      tree.nodes
        .filter((n) => n.tier === 5 || n.tier === 0)
        .flatMap((node) =>
          node.ranks[0].choices
            .filter((c) => c.name === (node.tier === 5 ? tierName : coreName))
            .map((c) => ({ tree, node, choice: c.id }))
        )
    )
    expect(goals).toHaveLength(2)
    const { sheet } = previewQuickStart(newBuild(), catalog, {
      raceId: 1879048432,
      classId: cls.id,
      primary: null,
      secondary: null,
      increases: null,
      skills: name === 'Stormsinger' ? [1879048609] : [],
      through: 20,
      goals
    })
    expect(sheet.issues).toEqual([])
    expect(sheet.tierFive.heroic?.id).toBe(goals.find((g) => g.node.tier === 5)?.tree.id)
    expect(sheet.capstone?.id).toBe(goals.find((g) => g.node.tier === 0)?.tree.id)
    expect(goals.every((g) => sheet.ownedChoices.has(g.choice))).toBe(true)
  })
  it('fills the Kensei capstone spending gate while reserving Tier 5 for Stalwart Defender', async () => {
    const goals = await Promise.all(
      [
        ['Stalwart Defender (Ftr)', 'The Thick of Battle'],
        ['Kensei (Ftr)', 'Alacrity']
      ].map(async ([treeName, target]) => {
        const entry = [...data.treeIndex.values()].find((t) => t.name === treeName)
        if (!entry) throw Error('Missing ' + treeName)
        const tree = await data.loadTree(entry.id)
        const node = tree.nodes.find((n) => n.name === target)
        if (!node) throw Error('Missing ' + target)
        return { tree, node, choice: node.ranks[0].choices[0].id }
      })
    )
    const catalog = { ...data, trees: new Map(goals.map((g) => [g.tree.id, g.tree])) }
    const draft = previewQuickStart(newBuild(), catalog, {
      classId: fighter,
      raceId: 1879048432,
      goals,
      primary: null,
      secondary: null,
      increases: null,
      skills: [],
      through: 20
    })
    const sheet = calculate(parseBuild(JSON.stringify(draft.build)), catalog, 20, true)
    expect(sheet.issues).toEqual([])
    expect(goals.map((g) => sheet.ownedChoices.has(g.choice))).toEqual([true, true])
    expect(sheet.spent.get(goals[0].tree.id)).toBe(31)
    expect(sheet.spent.get(goals[1].tree.id)).toBe(41)
  })
  it.each([
    [30, null],
    [30, 'Strength'],
    [36, null]
  ] as const)('retains a Quick Start target of %i when level-up increases are %s', (through, increases) => {
    const draft = previewQuickStart(newBuild(), data, {
      classId: fighter,
      raceId: 1879048432,
      goals: [],
      primary: null,
      secondary: null,
      increases,
      skills: [],
      through
    })
    const restored = parseBuild(JSON.stringify(draft.build))
    expect(lastPlannedLevel(restored)).toBe(through)
    expect(draft.sheet.level).toBe(through)
    expect(characterExport(restored, data, draft.sheet).discord).toContain(' · L' + String(through))
    expect(draft.sheet.classHP.postHeroic).toBe((through - 20) * 10)
    expect(restored.levels[through - 1].decisions).toEqual([])
  })
  it('trains Kensei prerequisite feats at their first legal levels and reserves AP for a second tree', async () => {
    const entries = [...data.treeIndex.values()].filter((t) => t.classIds?.includes(fighter) && t.kind === 'class')
    const trees = await Promise.all(entries.map((t) => data.loadTree(t.id)))
    const catalog = { ...data, trees: new Map(trees.map((t) => [t.id, t])) }
    const kensei = trees.find((t) => t.name.startsWith('Kensei'))
    const stalwart = trees.find((t) => t.name.startsWith('Stalwart'))
    if (!kensei || !stalwart) throw Error('Missing Fighter trees')
    const master = kensei.nodes.find((n) => n.name === 'Weapon Master')
    const core = stalwart.nodes.find((n) => n.tier === 0 && n.pointsSpentInTree === 40)
    if (!master || !core || master.ranks[0].choices[0].apCost === undefined) throw Error('Missing Fighter goals')
    const goals = [
      { tree: kensei, node: master, choice: master.ranks[0].choices[0].id },
      { tree: stalwart, node: core, choice: core.ranks[0].choices[0].id }
    ]
    const settings = {
      raceId: 1879048432,
      classId: fighter,
      primary: null,
      secondary: null,
      increases: null,
      skills: [],
      through: 20,
      goals
    }
    const base = newBuild()
    const draft = previewQuickStart(base, catalog, settings)
    expect(draft.sheet.issues).toEqual([])
    expect(draft.feats.map(({ level, name }) => [level, name])).toEqual([
      [1, 'Weapon Focus: Piercing Weapons'],
      [4, 'Weapon Specialization: Piercing Weapons'],
      [8, 'Greater Weapon Focus: Piercing Weapons']
    ])
    expect(draft.sheet.spent.get(kensei.id)).toBe(30 + master.ranks[0].choices[0].apCost)
    expect(draft.sheet.spent.get(stalwart.id)).toBe(41)
    expect(previewQuickStart(draft.build, catalog, settings).feats).toEqual([])
    expect(base).toEqual(newBuild())
    const handPicked = newBuild()
    handPicked.levels[0].decisions.push({ kind: 'feat', slot: 'Class', id: 1879062515 })
    const repeat = previewQuickStart(handPicked, catalog, { ...settings, goals: [...goals].reverse() })
    expect(repeat.feats.map((f) => f.name)).toEqual([
      'Weapon Specialization: Slashing Weapons',
      'Greater Weapon Focus: Slashing Weapons'
    ])
    expect(repeat.build.levels[0].decisions).toContainEqual(handPicked.levels[0].decisions[0])
    expect(repeat.sheet.issues).toEqual([])
    const third = trees.find((t) => t.id !== kensei.id && t.id !== stalwart.id)
    if (!third) throw Error('Missing Vanguard tree')
    const node = third.nodes.find((n) => n.tier === 3 && n.ranks[0].choices.length === 1)
    if (!node) throw Error('Missing Vanguard goal')
    const existing = previewQuickStart(newBuild(), catalog, {
      ...settings,
      goals: [{ tree: third, node, choice: node.ranks[0].choices[0].id }]
    }).build
    expect(() => previewQuickStart(existing, catalog, settings)).toThrow(/AP available at level 20/)
    const tight = newBuild()
    const picks = [
      [31, 1],
      [1, 1],
      [2, 1],
      [2, 2],
      [2, 3],
      [3, 1],
      [4, 1]
    ]
    for (const [location, rankNumber] of picks) {
      const choice = third.nodes.find((n) => n.location === location)?.ranks.find((r) => r.rank === rankNumber)
        ?.choices[0]
      if (!choice) throw Error('Missing Vanguard rank')
      tight.levels[1].decisions.push({
        kind: 'rank',
        tree: third.id,
        location,
        rank: rankNumber,
        choice: choice.id,
        pool: 'Ordinary AP'
      })
    }
    const exact = previewQuickStart(tight, catalog, settings)
    expect(exact.build.levels[0].decisions.some((d) => d.kind === 'rank')).toBe(false)
    expect(exact.build.levels[1].decisions.filter((d) => d.kind === 'rank')).toEqual(tight.levels[1].decisions)
    expect(exact.sheet.pools['Ordinary AP']).toBe(0)
    expect(exact.sheet.issues).toEqual([])
  })
  it.each([
    ['Swashbuckler', 'Thread the Needle'],
    ['Warchanter', 'Skaldic Scream'],
    ['Kensei', 'Alacrity'],
    ['Renegade Mastermaker', 'Mass Unbreakable Forcefield'],
    ['Enlightened Spirit', 'Ultimate Enlightenment'],
    ['Henshin Mystic', 'Every Light Casts a Shadow']
  ])('satisfies the feat, skill, and spending prerequisites for %s: %s', async (name, target) => {
    const index = [...data.treeIndex.values()].find((t) => t.kind === 'class' && t.name.startsWith(name))
    if (!index?.classIds?.[0]) throw Error('Missing class tree ' + name)
    const tree = await data.loadTree(index.id)
    const catalog = { ...data, trees: new Map(data.trees).set(tree.id, tree) }
    const node = tree.nodes.find((n) => n.ranks[0].choices.some((f) => f.name === target))
    const choice = node?.ranks[0].choices.find((f) => f.name === target)
    if (!node || !choice) throw Error('Missing goal ' + target)
    const settings = {
      raceId: 1879048432,
      classId: index.classIds[0],
      primary: 'Charisma',
      secondary: 'Constitution',
      increases: null,
      skills: [],
      through: 20,
      goals: [{ tree, node, choice: choice.id }]
    }
    const draft = previewQuickStart(newBuild(), catalog, settings)
    expect(draft.sheet.issues).toEqual([])
    expect(draft.sheet.ownedChoices.has(choice.id)).toBe(true)
    if (name === 'Swashbuckler') {
      expect(draft.feats.some((f) => f.name === 'Precision')).toBe(true)
      expect(draft.build.abilities.Dexterity).toBe(13)
    }
    if (name === 'Warchanter') expect(draft.training.reduce((sum, l) => sum + l.performPoints, 0)).toBe(4)
    if (name === 'Henshin Mystic')
      expect(draft.feats).toContainEqual({
        level: 3,
        name: 'Philosophy: Path of Harmonious Balance',
        slot: 'Class',
        provisional: true
      })
    if (node.tier === 0) expect(draft.sheet.spent.get(tree.id)).toBe(41)
  })
  it('counts Arcane Trickster levels for Tier 5 and capstone purchases in its class trees', async () => {
    const trickster = 1879301942
    const entries = [...data.treeIndex.values()].filter((t) => t.kind === 'class' && t.classIds?.includes(trickster))
    const trees = await Promise.all(entries.map((t) => data.loadTree(t.id)))
    const catalog = { ...data, trees: new Map(trees.map((t) => [t.id, t])) }
    expect(trees.map((t) => t.name).sort()).toEqual(['Arcane Trickster (Rog)', 'Mechanic (Rog)', 'Thief-Acrobat (Rog)'])
    for (const tierTree of trees) {
      const tier = tierTree.nodes.find((n) => n.tier === 5)
      if (!tier) throw Error('Missing Tier 5 in ' + tierTree.name)
      for (const coreTree of trees) {
        const core = coreTree.nodes.find((n) => n.tier === 0 && n.pointsSpentInTree === 40)
        if (!core) throw Error('Missing capstone in ' + coreTree.name)
        const goals = [
          { tree: tierTree, node: tier, choice: tier.ranks[0].choices[0].id },
          { tree: coreTree, node: core, choice: core.ranks[0].choices[0].id }
        ]
        const { build: draft, sheet } = previewQuickStart(newBuild(), catalog, {
          raceId: 1879048432,
          classId: trickster,
          primary: null,
          secondary: null,
          increases: null,
          skills: [],
          through: 20,
          goals
        })
        expect(sheet.tierFive.heroic?.id).toBe(tierTree.id)
        expect(sheet.capstone?.id).toBe(coreTree.id)
        expect(goals.every((g) => sheet.ownedChoices.has(g.choice))).toBe(true)
        expect(sheet.issues).toEqual([])
        if (coreTree.id !== tierTree.id) {
          expect(sheet.spent.get(coreTree.id)).toBe(41)
          expect(sheet.spent.get(tierTree.id)).toBe(30 + (tier.ranks[0].choices[0].apCost ?? 0))
        }
        draft.levels[19].classId = fighter
        expect(calculate(draft, catalog, 20).capstone).toBeNull()
      }
    }
  })
  it.each([
    ['Intelligence', 'Charisma', 'Intelligence'],
    ['Strength', 'Intelligence', 'Intelligence'],
    ['Charisma', 'Intelligence', 'Charisma']
  ])('prioritizes %s then %s in enhancement ability selections', (primary, secondary, expected) => {
    const tree = data.trees.get(scholar)
    const capstone = tree?.nodes.find((n) => n.name === 'Heretical Lore')
    if (!tree || !capstone) throw Error('Missing Tainted Scholar capstone')
    const settings = {
      raceId: 1879048432,
      classId: warlock,
      primary,
      secondary,
      increases: null,
      through: 20,
      skills: [],
      goals: [{ tree, node: capstone, choice: capstone.ranks[0].choices[0].id }]
    }
    const draft = previewQuickStart(newBuild(), data, settings)
    const abilityNodes = tree.nodes.filter((n) => n.name === 'Ability Score')
    expect(abilityNodes).toHaveLength(2)
    for (const node of abilityNodes) {
      const choiceId = draft.sheet.ranks.get(String(tree.id) + '/' + String(node.location))?.choice
      expect(node.ranks[0].choices.find((c) => c.id === choiceId)?.name).toBe(expected)
    }
    expect(draft.sheet.spent.get(scholar)).toBe(41)
    expect(draft.sheet.issues).toEqual([])
  })
  it('prefers Charisma for an optional prerequisite while honoring an explicit Wisdom goal', async () => {
    const index = [...data.treeIndex.values()].find((t) => t.name === 'Radiant Servant (Clr)')
    const tree = index && (await data.loadTree(index.id))
    const node = tree?.nodes.find((n) => n.tier === 4 && n.name === 'Ability Score Selection')
    const wisdom = node?.ranks[0].choices.find((c) => c.name === '+1 Wisdom')
    const charisma = tree?.nodes
      .find((n) => n.tier === 3 && n.name === 'Ability Score Selection')
      ?.ranks[0].choices.find((c) => c.name === '+1 Charisma')
    if (!tree || !index?.classIds?.[0] || !node || !wisdom || !charisma)
      throw Error('Missing Radiant Servant ability choices')
    const catalog = { ...data, trees: new Map(data.trees).set(tree.id, tree) }
    const draft = previewQuickStart(newBuild(), catalog, {
      raceId: 1879048432,
      classId: index.classIds[0],
      primary: 'Charisma',
      secondary: null,
      increases: null,
      skills: [],
      through: 20,
      goals: [{ tree, node, choice: wisdom.id }]
    })
    expect(draft.sheet.ownedChoices.has(wisdom.id)).toBe(true)
    expect(draft.sheet.ownedChoices.has(charisma.id)).toBe(true)
    expect(draft.sheet.issues).toEqual([])
  })
  it('reserves rank capacity for hand-picked skill points on a later level', () => {
    const b = newBuild()
    const spellcraft = 1879048602
    const existing = { kind: 'skill', id: spellcraft, points: 2 } as const
    b.levels[1].decisions.push(existing)
    const draft = previewQuickStart(b, data, {
      classId: warlock,
      raceId: 1879048432,
      primary: null,
      secondary: null,
      increases: null,
      through: 20,
      skills: [spellcraft],
      goals: []
    })
    expect(draft.training[0].points).toEqual([3])
    expect(draft.build.levels[1].decisions).toEqual([existing])
    expect(calculate(draft.build, data, 2).skills.get(spellcraft)).toBe(5)
    expect(draft.sheet.issues).toEqual([])
  })
  it('retains an imported capstone at its purchased level when Quick Start requests it again', () => {
    const tree = data.trees.get(scholar)
    const node = tree?.nodes.find((n) => n.name === 'Heretical Lore')
    if (!tree || !node) throw Error('Missing Heretical Lore')
    const choice = node.ranks[0].choices[0].id
    const options = {
      classId: warlock,
      raceId: 1879048432,
      primary: null,
      secondary: null,
      increases: null,
      through: 20,
      skills: [],
      goals: [{ tree, node, choice }]
    }
    const b = previewQuickStart(newBuild(), data, options).build
    const heroic = b.levels[19].decisions
    const index = heroic.findIndex((d) => d.kind === 'rank' && d.choice === choice)
    expect(index).toBeGreaterThanOrEqual(0)
    b.levels[20].decisions.push(...heroic.splice(index, 1))
    const imported = parseBuild(JSON.stringify(b))
    const draft = previewQuickStart(imported, data, options)
    expect(draft.build.levels).toEqual(imported.levels)
    expect(draft.sheet.spent.get(scholar)).toBe(41)
    expect(draft.sheet.ownedChoices.has(choice)).toBe(true)
    expect(draft.sheet.issues).toEqual([])
  })
  it('previews a Warlock caster with two enhancement goals and preserves hand-picked levels', async () => {
    const base = newBuild()
    base.levels[3].decisions.push({ kind: 'ability', ability: 'Intelligence' })
    const original = structuredClone(base)
    const soul = [...data.treeIndex.values()].find((tree) => tree.name.startsWith('Soul Eater'))
    if (!soul) throw Error('Missing Soul Eater tree')
    const soulTree = await data.loadTree(soul.id)
    const catalog = { ...data, trees: new Map(data.trees).set(soul.id, soulTree) }
    const goals = [
      [soul.id, 'Eldritch Wave'],
      [scholar, 'Heretical Lore']
    ].map(([id, name]) => {
      const tree = catalog.trees.get(Number(id))
      const node = tree?.nodes.find((n) => n.name === name)
      if (!tree || !node) throw Error('Missing Warlock enhancement ' + String(name))
      return { tree, node, choice: node.ranks[0].choices[0].id }
    })
    const priorities = ['Spellcraft', 'Use Magic Device'].map((name) => {
      const skill = [...data.skills.values()].find((s) => s.name === name)
      if (!skill) throw Error('Missing skill ' + name)
      return skill.id
    })
    const settings = {
      raceId: 1879048432,
      classId: warlock,
      primary: 'Charisma',
      secondary: 'Constitution',
      increases: 'Charisma',
      skills: priorities,
      through: 36,
      goals
    }
    const { build: draft, sheet, enhancementLevels } = previewQuickStart(base, catalog, settings)
    expect(base).toEqual(original)
    expect(sheet.issues).toEqual([])
    expect(sheet.pending).toEqual([])
    expect(sheet.tierFive.heroic?.id).toBe(soul.id)
    expect(sheet.capstone?.id).toBe(scholar)
    expect(sheet.spent.get(soul.id)).toBe(32)
    expect(sheet.spent.get(scholar)).toBe(41)
    expect(sheet.pools['Ordinary AP']).toBe(7)
    const allTierFive = soulTree.nodes
      .filter((n) => n.tier === 5)
      .map((node) => ({ tree: soulTree, node, choice: node.ranks[0].choices[0].id }))
    const combined = [goals[1], ...allTierFive]
    for (const order of [combined, [...combined].reverse()]) {
      const result = previewQuickStart(newBuild(), catalog, {
        ...settings,
        primary: null,
        secondary: null,
        increases: null,
        skills: [],
        goals: order
      })
      expect(result.sheet.spent.get(soul.id)).toBe(38)
      expect(result.sheet.spent.get(scholar)).toBe(41)
      expect(result.sheet.pools['Ordinary AP']).toBe(1)
      expect(result.sheet.issues).toEqual([])
      expect(result.build.abilities).toEqual(newBuild().abilities)
      expect(result.build.levels.flatMap((l) => l.decisions).every((d) => d.kind === 'rank')).toBe(true)
    }
    expect(enhancementLevels[0].level).toBe(1)
    expect(enhancementLevels.at(-1)?.level).toBe(20)
    expect(enhancementLevels.find((l) => l.purchases.some((p) => p.name === 'Eldritch Wave'))?.level).toBe(12)
    expect(enhancementLevels.find((l) => l.purchases.some((p) => p.name === 'Heretical Lore'))?.level).toBe(20)
    let spent = 0
    for (const { level, purchases, spent: cost } of enhancementLevels) {
      const ranks = draft.levels[level - 1].decisions.filter((d) => d.kind === 'rank')
      expect(purchases.map((p) => [p.name, p.rank])).toEqual(
        ranks.map((d) => [
          catalog.trees
            .get(d.tree)
            ?.nodes.find((n) => n.location === d.location)
            ?.ranks[d.rank - 1]?.choices.find((c) => c.id === d.choice)?.name,
          d.rank
        ])
      )
      spent += cost
      expect(calculate(draft, catalog, level).ordinarySpent).toBe(spent)
      expect(spent).toBeLessThanOrEqual(4 * level)
    }
    expect(spent).toBe(73)
    expect(draft.levels[3].decisions.filter((d) => d.kind === 'ability')).toEqual(original.levels[3].decisions)
    expect(draft.levels[35].decisions).toContainEqual({ kind: 'ability', ability: 'Charisma' })
    expect(priorities.every((id) => (sheet.skills.get(id) ?? 0) > 0)).toBe(true)
    expect(previewQuickStart(draft, catalog, settings).build).toEqual(draft)
  })
  it('derives Heroic and Racial Completionist from past lives and awards each at its level', () => {
    const b = build([fighter, fighter, fighter])
    const { rows } = pastLifeProgress(data, [])
    const baseLives = rows.Heroic.filter((row) => !row.name.includes('(')).map((row) => row.id)
    expect(baseLives).toHaveLength(15)
    expect(rows.Heroic).toHaveLength(25)
    expect(rows.Racial).toHaveLength(17)
    expect(rows.Iconic).toHaveLength(12)
    const heroic = baseLives.filter((id) => id !== 1879103409).concat(1879289416)
    b.pastLives = heroic
    const partial = calculate(b, data, 2)
    expect(partial.feats.has(1879106761)).toBe(false)
    expect(calculate(b, data, 3).automatic.get(1879106761)).toEqual([3])
    b.pastLives = [...heroic, ...rows.Racial.flatMap((row) => row.ids)]
    const sheet = calculate(b, data, 3)
    expect(sheet.automatic.get(1879238428)).toEqual([1])
    expect(sheet.pools['Racial AP']).toBe(17)
    expect(sheet.totals.get('Jump')).toBeGreaterThanOrEqual(4)
    const human = rows.Racial.find((row) => row.name === 'Human')
    if (!human) throw Error('Missing Human racial past life')
    const restored = parseBuild(JSON.stringify(b))
    restored.pastLives = setPastLifeCount(restored.pastLives, human, 2)
    const adjusted = calculate(restored, data)
    expect(adjusted.feats.has(1879238428)).toBe(false)
    expect(adjusted.pools['Racial AP']).toBe(16)
    expect(human.ids.map((id) => adjusted.feats.get(id) ?? 0)).toEqual([1, 1, 0])
  })
  it('awards completionist only when training reaches the qualifying level', () => {
    const b = build(Array<number>(20).fill(fighter))
    b.levels.push(...Array.from({ length: 16 }, () => newLevel()))
    const { rows } = pastLifeProgress(data, [])
    b.pastLives = [
      ...rows.Heroic.filter(row => !row.name.includes('(')).map(row => row.id),
      ...rows.Epic.flatMap(row => Array<number>(row.max).fill(row.id))
    ]
    expect(calculate(b, data, 36).feats.get(1879201601)).toBe(4)
    b.levels[1].classId = null
    expect(calculate(b, data, 3).feats.has(1879106761)).toBe(false)
    const sheet = calculate(b, data, 36)
    expect(sheet.automatic.get(1879106761)).toEqual([4])
    expect(sheet.feats.has(1879201601)).toBe(false)
  })

  it('tracks unfinished choices by level and clears the marker when available training is complete', () => {
    const b = build(Array<number>(20).fill(wizard))
    b.levels.push(...Array.from({ length: 4 }, () => newLevel()))
    const progress = () => calculate(b, data, undefined, false, false, { levelProgress: true }).incompleteLevels
    expect(progress().get(4)).toEqual(['Choose an ability increase', 'Spend remaining skill points'])
    expect(progress().get(22)).toContain('Choose feats (Destiny)')
    expect(progress().has(23)).toBe(false)
    b.levels[3].decisions = [
      { kind: 'ability', ability: 'Strength' },
      { kind: 'skill', id: 1879048601, points: 2 }
    ]
    expect(progress().has(4)).toBe(false)
    b.levels[3].decisions.shift()
    expect(progress().get(4)).toEqual(['Choose an ability increase'])
  })

  function caster(name: string, level = 1) {
    const cls = [...data.classes.values()].find((c) => c.name === name)
    const book = data.books.get(cls?.spellcasting?.spellbookFile ?? '')
    if (!cls || !book) throw Error('Missing spellbook for ' + name)
    const b = build(Array<number>(level).fill(cls.id))
    b.alignment = eligibleAlignments(b, data)[0]
    return { cls, book, b }
  }

  it.each([
    [1, [2]],
    [2, [3]],
    [3, [3, 2]],
    [15, [5, 5, 5, 5, 5, 4, 3, 2]],
    [20, [6, 5, 5, 5, 5, 5, 5, 5, 5]]
  ] as const)('prepares Cleric %i by actual spell level', (level, expected) => {
    const { cls, book, b } = caster('Cleric', level)
    const s = calculate(b, data)
    expect(expected.map((_, i) => spellCapacity(s, cls, book, i + 1).limit)).toEqual(expected)
    expect(s.learned.filter((v) => v.spellLevel === 1)).toHaveLength(15)
    expect(s.learned.filter((v) => v.prepared).map((v) => data.spells.get(v.spellId)?.name)).toEqual(
      [
        'Cure Light Wounds',
        'Cure Moderate Wounds',
        'Cure Serious Wounds',
        'Cure Critical Wounds',
        'Cure Light Wounds, Mass',
        'Cure Moderate Wounds, Mass',
        'Cure Serious Wounds, Mass',
        'Cure Critical Wounds, Mass'
      ].slice(0, expected.length)
    )
    for (const [i, n] of expected.entries()) {
      const refs = book.spellsByLevel[i + 1].filter((r) => !resolveCasting(data, r)?.alwaysPrepared)
      for (const ref of refs.slice(0, n + 1))
        b.levels[level - 1].decisions.push({ kind: 'spell', action: 'prepare', ...ref })
    }
    const replay = calculate(b, data)
    expect(expected.map((_, i) => spellCapacity(replay, cls, book, i + 1).used)).toEqual(expected)
    expect(replay.issues.filter((i) => i.reason.includes('No preparation'))).toHaveLength(expected.length)
  })

  it('replays legacy Morninglord choices, flags excess and exchanges without forgetting', () => {
    const { b, book, cls } = caster('Cleric', 2)
    b.iconicId = 1879183569
    b.levels[0].classId = fighter
    const refs = book.spellsByLevel[1].filter((r) => !resolveCasting(data, r)?.alwaysPrepared)
    b.levels[0].decisions = refs.slice(0, 3).map((r) => ({ kind: 'spell', ...r }))
    const saved = parseBuild(JSON.stringify(b))
    expect(saved.levels[0].decisions).toEqual(b.levels[0].decisions)
    const s = calculate(saved, data, 1, true)
    expect(s.issues.find((i) => i.index === 2)?.reason).toContain('No preparation')
    expect(spellCapacity(s, cls, book, 1).used).toBe(2)
    saved.levels[0].decisions.pop()
    saved.levels[1].decisions = [
      { kind: 'spell', action: 'unprepare', ...refs[0] },
      { kind: 'spell', action: 'prepare', ...refs[2] }
    ]
    const result = calculate(parseBuild(JSON.stringify(saved)), data, 2, true)
    expect(result.learned).toHaveLength(15)
    expect(result.learned.filter((x) => x.prepared === 'manual').map((x) => x.castingId)).toEqual(
      refs.slice(1, 3).map((x) => x.castingId)
    )
    expect(characterExport(saved, data, result).forum).toContain('Cure Light Wounds (automatic)')
  })

  it('separates multiclass books and protects automatic spells after class edits', () => {
    const { cls, book } = caster('Cleric')
    const druid = caster('Druid')
    const b = build([cls.id, druid.cls.id, cls.id])
    const refs = book.spellsByLevel[1].filter((r) => !resolveCasting(data, r)?.alwaysPrepared)
    for (const ref of refs.slice(0, 3))
      b.levels[2].decisions.push({ kind: 'spell', classId: cls.id, action: 'prepare', ...ref })
    const auto = druid.book.spellsByLevel[1].find((r) => resolveCasting(data, r)?.alwaysPrepared)
    if (!auto) throw Error('Missing automatic Druid casting')
    expect(data.spells.get(auto.spellId)?.name).toBe("Summon Nature's Ally I")
    b.levels[1].decisions.push({ kind: 'spell', action: 'unprepare', ...auto })
    expect(spellCapacity(calculate(b, data), cls, book, 1).used).toBe(3)
    b.levels.shift()
    const edited = calculate(parseBuild(JSON.stringify(b)), data, 2, true)
    expect(edited.learned.find((x) => x.castingId === auto.castingId)?.prepared).toBe('automatic')
    expect(edited.issues.filter((i) => i.index >= 0)).toHaveLength(2)
    expect(spellCapacity(edited, cls, book, 1).used).toBe(2)
    expect(spellCapacity(edited, druid.cls, druid.book, 1).used).toBe(0)
  })

  it.each(['Sorcerer', 'Favored Soul'])('limits %s to two standard choices', (name) => {
    const { b, book } = caster(name)
    for (const ref of book.spellsByLevel[1].slice(0, 3)) b.levels[0].decisions.push({ kind: 'spell', ...ref })
    b.levels[0].decisions.push({ kind: 'spell', action: 'inscribe', ...book.spellsByLevel[1][3] })
    const s = calculate(b, data)
    expect(s.learned).toHaveLength(2)
    expect(s.issues.filter((i) => i.index >= 0)).toHaveLength(2)
  })

  it.each(['Wizard', 'Artificer', 'Alchemist'])('separates %s inscription from level awards and slots', (name) => {
    const { b, book, cls } = caster(name)
    const refs = book.spellsByLevel[1].filter((r) => !resolveCasting(data, r)?.alwaysPrepared)
    const n = book.slotsByClassLevel?.[0][1]
    if (!n) throw Error('Missing preparation slots')
    const decisions = b.levels[0].decisions
    decisions.push({ kind: 'spell', ...refs[n + 1] })
    for (const ref of refs.slice(0, n + 1))
      decisions.push({ kind: 'spell', action: 'inscribe', ...ref }, { kind: 'spell', action: 'prepare', ...ref })
    const auto = book.spellsByLevel[1].filter((r) => resolveCasting(data, r)?.alwaysPrepared)
    for (const ref of auto) decisions.push({ kind: 'spell', action: 'inscribe', ...ref })
    const s = calculate(parseBuild(JSON.stringify(b)), data, 1, true)
    expect(s.pending).toHaveLength(1)
    expect(s.learned).toHaveLength(n + 1 + auto.length)
    expect(spellCapacity(s, cls, book, 1).used).toBe(n)
    expect(s.learned.filter((v) => v.prepared === 'automatic')).toHaveLength(auto.length)
    expect(s.issues.filter((i) => i.index >= 0)).toHaveLength(2)
  })

  it('uses each published book and the first unlocked class row, including archetypes', () => {
    expect(data.books.size).toBe(20)
    for (const book of data.books.values()) {
      const cls = data.classes.get(book.classId)
      if (!cls || !book.slotsByClassLevel) throw Error('Missing class progression')
      const first = book.slotsByClassLevel.findIndex((row) => row[1] > 0) + 1
      const { b } = caster(cls.name, first)
      const s = calculate(b, data)
      expect(spellModel(cls, book), cls.name).not.toBe('unknown')
      expect(spellCapacity(s, cls, book, 1).unlocked, cls.name).toBe(true)
      if (spellModel(cls, book) === 'full') {
        expect(
          s.learned.map((v) => v.castingId),
          cls.name
        ).toEqual([...new Set(book.spellsByLevel[1].map((r) => r.castingId))])
        expect(s.learned.filter((v) => v.prepared).map((v) => v.castingId)).toEqual(
          book.spellsByLevel[1].filter((r) => resolveCasting(data, r)?.alwaysPrepared).map((r) => r.castingId)
        )
      }
      if (first > 1) {
        b.levels[first - 2].decisions.push({ kind: 'spell', ...book.spellsByLevel[1][0] })
        const early = calculate(b, data, first - 1)
        expect(early.learned).toHaveLength(0)
        expect(early.issues.some((i) => i.reason.includes('unavailable'))).toBe(true)
      }
    }
  })

  it('resolves all casting iconics through their starting class, including Wild Mage', () => {
    const starts = [...data.classes.values()].filter(
      (c) => c.kind === 'iconic' && data.classes.get(c.startingClassId ?? -1)?.spellcasting
    )
    expect(starts).toHaveLength(7)
    for (const iconic of starts) {
      const b = build([fighter])
      b.iconicId = iconic.id
      b.alignment = eligibleAlignments(b, data)[0]
      const s = calculate(b, data)
      expect(s.trainingClass, iconic.name).toBe(iconic.startingClassId)
      expect(s.classes.size).toBe(1)
    }
  })

  it('keeps the Bard known award on a zero base cast row and stops heroic progression at 20', () => {
    const { b, cls, book } = caster('Bard', 4)
    expect(book.slotsByClassLevel?.[3][2]).toBe(0)
    expect(spellCapacity(calculate(b, data), cls, book, 2).remaining).toBe(2)
    const cleric = caster('Cleric', 20)
    const heroic = calculate(cleric.b, data)
    cleric.b.levels.push(...Array.from({ length: 16 }, () => newLevel(cleric.cls.id)))
    const legendary = calculate(cleric.b, data)
    expect(legendary.classes.get(cleric.cls.id)).toBe(20)
    expect(legendary.learned).toEqual(heroic.learned)
  })

  it('tracks published spell-learning awards at the class level where they increase', () => {
    const b = build([warlock, warlock, warlock])
    const progress = () => calculate(b, data, undefined, false, false, { levelProgress: true }).incompleteLevels
    expect(progress().get(2)).toContain('Choose spells')
    expect(progress().get(3)).not.toContain('Choose spells')
    const initial = calculate(b, data, 1)
    const book = data.books.get(data.classes.get(warlock)?.spellcasting?.spellbookFile ?? '')
    const options = book?.spellsByLevel[1]?.filter((ref) => !initial.granted.has(ref.castingId))
    if (!options || options.length < 2) throw Error('Missing Warlock spell choices')
    b.levels[0].decisions.push({ kind: 'spell', ...options[0] })
    b.levels[1].decisions.push({ kind: 'spell', ...options[1] })
    expect(progress().get(2)).not.toContain('Choose spells')
  })

  it('reports trained and planned levels separately when importing a partial build', () => {
    const b = build([sorcerer])
    while (b.levels.length < 36) b.levels.push(newLevel())
    b.plannedLevel = 36
    const snapshot = snapshotCharacter(1, b, 36, data)
    expect(snapshot).toMatchObject({ trainedLevel: 1, level: 36, classes: 'Sorcerer 1' })
    expect(isImportedCharacter(snapshot)).toBe(true)
    expect(isImportedCharacter({ ...snapshot, trainedLevel: 37 })).toBe(false)
  })

  it('cannot bank Sorcerer 1 spell choices for Sorcerer 2', () => {
    const b = build([sorcerer, sorcerer])
    const book = data.books.get(data.classes.get(sorcerer)?.spellcasting?.spellbookFile ?? '')
    if (!book) throw Error('Missing Sorcerer spellbook')
    const granted = calculate(b, data, 2).granted
    const choices = book.spellsByLevel[1].filter(ref => !granted.has(ref.castingId)).slice(0, 3)
    b.levels[1].decisions = choices.map(ref => ({ kind: 'spell', ...ref }))
    const sheet = calculate(b, data, 2, true, false, { levelProgress: true })
    expect(sheet.learned).toHaveLength(1)
    expect(sheet.issues.filter(i => i.reason.includes('No more choices'))).toHaveLength(2)
    expect(sheet.incompleteLevels.get(1)).toContain('Choose spells')
    b.levels[0].decisions = b.levels[1].decisions.splice(0, 2)
    expect(calculate(b, data, 2, true).learned).toHaveLength(3)
  })

  it('starts a Dark Bargainer as one Warlock with its linked race and spellbook', () => {
    const b = build([wizard])
    b.iconicId = 1879297150
    const origin = data.classes.get(b.iconicId)
    expect(data.races.get(origin?.raceId ?? 0)?.name).toBe('Dhampir Dark Bargainer')
    const s = calculate(b, data)
    expect([...s.classes]).toEqual([[warlock, 1]])
    expect(s.stats.Charisma).toBe(9)
    expect(data.books.get(data.classes.get(warlock)?.spellcasting?.spellbookFile ?? '')?.classId).toBe(warlock)
  })
  it('verifies one Warlock pact and one Dark Bargainer Dark Gift in separate first-level slots', () => {
    const b = build([warlock])
    b.iconicId = 1879297150
    b.raceId = 1879297063
    const pact = 1879297823,
      gift = 1879297761
    b.levels[0].decisions = [
      { kind: 'feat', slot: 'Class', id: pact },
      { kind: 'feat', slot: 'Racial choice', id: gift }
    ]
    const sheet = calculate(b, data, 1, true, true)
    expect(sheet.issues).toEqual([])
    expect(sheet.pending).toEqual([])
    expect(sheet.feats.get(pact)).toBe(1)
    expect(sheet.feats.get(gift)).toBe(1)
    expect(sheet.featOptions.has('General')).toBe(true)
    expect(snapshotCharacter(1, b, 1, data).issues).toEqual([])
    b.levels[0].decisions.push(
      { kind: 'feat', slot: 'Racial choice', id: 1879297763 },
      { kind: 'feat', slot: 'Class', id: 1879212768 }
    )
    expect(calculate(b, data, 1, true).issues.map((i) => i.index)).toEqual([2, 3])
  })
  it('reads all twelve iconic origins and Drow modifiers from the current package for starting point buy', () => {
    const b = build([wizard])
    const origins = [...data.classes.values()].filter((c) => c.kind === 'iconic')
    expect(origins).toHaveLength(12)
    for (const origin of origins) {
      b.iconicId = origin.id
      expect(calculate(b, data).pointBuy).toMatchObject({ tier: 'First life', budget: 32 })
    }
    b.iconicId = null
    b.raceId = 1879071100
    b.abilities.Intelligence = 16
    const sheet = calculate(parseBuild(JSON.stringify(b)), data, 1)
    expect(sheet.pointBuy).toMatchObject({ budget: 28, spent: 10, remaining: 18 })
    expect(sheet.stats).toMatchObject({ Intelligence: 18, Constitution: 6, Dexterity: 10, Charisma: 10 })
  })
  const optionsAt = (b: Build, level: number) => calculate(b, data, level, false, true)
  function offers(b: Build, level: number, slot: Extract<Decision, { kind: 'feat' }>['slot'], id: number) {
    return (
      optionsAt(b, level)
        .featOptions.get(slot)
        ?.some((f) => f.id === id) ?? false
    )
  }
  it('commits to a family on entry and rejects a fourth heroic class in both picker and replay', () => {
    for (const prefix of [[], [wizard], [wizard, warlock]]) {
      const b = build([...prefix, fighter, 1879289395])
      const n = b.levels.length
      expect(optionsAt(b, n).classOptions.map((c) => c.id)).not.toContain(1879289395)
      expect(calculate(b, data).issues[0]).toMatchObject({
        level: n,
        reason: 'Dragon Lord shares a class family with Fighter'
      })
    }
    const fourth = build([wizard, warlock, fighter, sorcerer])
    expect(calculate(fourth, data).issues[0].reason).toContain('fourth heroic class')
    const iconic = build([1879290973, fighter])
    iconic.iconicId = 1879291709
    iconic.raceId = 1879290673
    const s = calculate(iconic, data)
    expect(s.issues).toEqual([])
    expect([...s.classes]).toEqual([
      [1879290973, 1],
      [fighter, 1]
    ])
  })
  it('intersects class and pact alignments and validates exact pact species', () => {
    const monk = 1879075829,
      druid = 1879141083,
      paladin = 1879048303
    const b = build([monk, druid])
    expect(eligibleAlignments(b, data)).toEqual(['Lawful Neutral'])
    b.alignment = 'Lawful Neutral'
    expect(calculate(b, data).issues).toEqual([])
    b.alignment = 'Lawful Good'
    expect(calculate(b, data).issues[0].level).toBe(2)
    for (const pair of [
      [paladin, druid],
      [monk, 1879048300],
      [paladin, 1879048299]
    ])
      expect(eligibleAlignments(build(pair), data)).toEqual([])
    const pact = build([warlock, monk])
    pact.levels[0].decisions = [{ kind: 'feat', slot: 'Class', id: 1879212757 }]
    expect(eligibleAlignments(pact, data)).toEqual([])
    expect(calculate(pact, data).issues[0].level).toBe(2)
    pact.alignment = 'Lawful Neutral'
    expect(calculate(pact, data).issues[0]).toMatchObject({ level: 1, index: 0, reason: 'Excludes Lawful alignment' })
    pact.levels[0].decisions = []
    for (const [alignment, exclusions] of [
      ['Lawful Good', [1879212757, 1879212760, 1879260942]],
      ['Chaotic Neutral', [1879260943]]
    ] as const) {
      pact.alignment = alignment
      for (const id of exclusions) expect(offers(pact, 1, 'Class', id)).toBe(false)
      for (const id of [1879212768, 1879260939]) expect(offers(pact, 1, 'Class', id)).toBe(true)
    }
    pact.raceId = 1879297064
    expect(offers(pact, 1, 'Class', 1879297823)).toBe(false)
    pact.iconicId = 1879297150
    pact.raceId = 1879297063
    expect(offers(pact, 1, 'Class', 1879297823)).toBe(true)
  })
  it('checks existing body feats against Druidic Oath when entering Druid', () => {
    for (const id of [1879056423, 1879056424]) {
      const b = build([fighter, 1879141083])
      b.raceId = 1879048436
      expect(offers(b, 1, 'General', id)).toBe(true)
      b.levels[0].decisions = [{ kind: 'feat', slot: 'General', id }]
      const replay = optionsAt(b, 2)
      expect(replay.classOptions.map((c) => c.id)).not.toContain(1879141083)
      expect(replay.issues[0].level).toBe(2)
      expect(replay.issues[0].reason).toContain('Druidic Oath')
      b.levels = [newLevel(1879141083)]
      expect(offers(b, 1, 'General', id)).toBe(false)
    }
  })
  it('adds cumulative class rows once and opens spell tiers only on the Wizard row', () => {
    const b = build([fighter, wizard, wizard, wizard])
    expect(calculate(b, data, 2)).toMatchObject({ bab: 1, baseSaves: { fortitude: 2, reflex: 0, will: 2 } })
    const ref = data.books.get(data.classes.get(wizard)?.spellcasting?.spellbookFile ?? '')?.spellsByLevel[2]?.[0]
    if (!ref) throw Error('Missing level-2 Wizard spell')
    for (const i of [2, 3]) b.levels[i].decisions.push({ kind: 'spell', ...ref })
    const replay = calculate(b, data)
    expect(replay.issues).toEqual([{ level: 3, index: 0, reason: 'Spell level 2 unavailable at Wizard 2' }])
    expect(replay.learned.map((x) => x.castingId)).toEqual([ref.castingId])
  })
  it('separates class grants and elective prerequisites for fighting styles and Monk forms', () => {
    const ranger = build(Array<number>(11).fill(1879048304))
    const s = calculate(ranger, data)
    for (const [id, n] of [
      [1879049050, 2],
      [1879049051, 6],
      [1879052607, 11]
    ])
      expect(s.automatic.get(id)).toEqual([n])
    const b = build(Array<number>(6).fill(fighter))
    const improved = 1879049051
    b.abilities.Dexterity = 17
    expect(offers(b, 6, 'General', improved)).toBe(false)
    b.levels[0].decisions.push({ kind: 'feat', slot: 'General', id: 1879049050 })
    expect(offers(b, 4, 'Class', improved)).toBe(false)
    expect(offers(b, 6, 'General', improved)).toBe(true)
    b.abilities.Dexterity = 16
    expect(offers(b, 6, 'General', improved)).toBe(false)
    const m = build([1879075829, ...Array<number>(5).fill(fighter)])
    m.alignment = 'Lawful Neutral'
    expect(offers(m, 6, 'General', 1879180277)).toBe(true)
    expect(calculate(m, data).automatic.has(1879180277)).toBe(false)
    m.levels = Array.from({ length: 18 }, () => newLevel(1879075829))
    const monk = calculate(m, data)
    for (const [id, n] of [
      [1879180277, 6],
      [1879180287, 12],
      [1879180273, 18]
    ])
      expect(monk.automatic.get(id)).toEqual([n])
    const rogue = calculate(build([fighter, 1879048305, 1879048305]), data)
    expect(rogue.automatic.get(1879049690)).toEqual([3])
    const f = build(Array<number>(20).fill(fighter))
    for (let n = 1; n <= 20; n++) expect(optionsAt(f, n).featOptions.has('Class')).toBe(n === 1 || n % 2 === 0)
  })
  it('uses separate Epic, Destiny and Scion slots and the effective generic Epic Spell Focus record', () => {
    const b = build(Array<number>(20).fill(warlock))
    b.levels.push(...Array.from({ length: 16 }, () => newLevel()))
    expect(offers(b, 21, 'Epic', 1879213470)).toBe(false)
    expect(offers(b, 21, 'Destiny', 1879213468)).toBe(false)
    for (const n of [22, 25, 28, 31, 34]) expect(offers(b, n, 'Destiny', 1879213468)).toBe(true)
    expect(offers(b, 30, 'Legendary', 1879217599)).toBe(true)
    expect(offers(b, 31, 'Legendary', 1879217599)).toBe(false)
    b.levels[0].decisions.push({ kind: 'feat', slot: 'General', id: 1879048480 })
    expect(offers(b, 21, 'Epic', 1879307775)).toBe(false)
    b.levels[2].decisions.push({ kind: 'feat', slot: 'General', id: 1879074971 })
    expect(offers(b, 21, 'Epic', 1879307775)).toBe(true)
    expect(offers(b, 21, 'Epic', 1879144863)).toBe(false)
    const before = calculate(b, data, 21)
    b.levels[20].decisions.push({ kind: 'feat', slot: 'Epic', id: 1879307775 })
    const after = calculate(b, data, 21)
    for (const school of [
      'Evocation',
      'Necromancy',
      'Transmutation',
      'Abjuration',
      'Conjuration',
      'Enchantment',
      'Illusion'
    ]) {
      const stat = school + ' DC'
      expect((after.totals.get(stat) ?? 0) - (before.totals.get(stat) ?? 0)).toBe(2)
    }
    expect(offers(b, 28, 'Destiny', 1879280961)).toBe(false)
    expect(offers(b, 31, 'Destiny', 1879280961)).toBe(true)
    b.levels[0].decisions.push({ kind: 'feat', slot: 'Creation bonus', id: 1879048477 })
    expect(offers(b, 31, 'Destiny', 1879280961)).toBe(false)
  })
  it('awards skill points per character level using trained class, race, and permanent Intelligence', () => {
    const b = build([warlock, warlock, warlock, warlock, warlock])
    b.abilities.Intelligence = 14
    expect(calculate(b, data, 1).skillPointBudget).toBe(20)
    expect(calculate(b, data, 2).skillPointBudget).toBe(5)
    b.raceId = 1879048434
    expect(calculate(b, data, 1).skillPointBudget).toBe(16)
    expect(calculate(b, data, 2).skillPointBudget).toBe(4)
    b.tomes.Intelligence = 3
    expect(calculate(b, data, 3).skillPointBudget).toBe(5)
    b.levels[3].decisions = [
      { kind: 'skill', id: 1879048601, points: 6 },
      { kind: 'ability', ability: 'Intelligence' }
    ]
    expect(calculate(b, data, 4)).toMatchObject({ skillPointBudget: 6, skillPointsRemaining: 0, issues: [] })
    b.abilities.Intelligence = 8
    b.tomes.Intelligence = 0
    b.levels[1].decisions = [{ kind: 'skill', id: 1879048601, points: 2 }]
    expect(calculate(b, data, 2)).toMatchObject({
      skillPointBudget: 1,
      skillPointsRemaining: 1,
      issues: [{ level: 2, index: 0, reason: 'Skill points available at level 2: 1.' }]
    })
    const iconic = build([fighter])
    iconic.iconicId = 1879183568
    iconic.raceId = 1879182630
    iconic.abilities.Intelligence = 14
    expect(calculate(iconic, data, 1).skillPointBudget).toBe(20)
  })
  it('rejects feats and skill ranks that a sparse heroic plan has not earned', () => {
    const b = build(Array<number>(18).fill(fighter))
    for (const level of b.levels.slice(1, 17)) level.classId = null
    b.abilities.Intelligence = 14
    const skill = [...data.skills.values()].find((v) => v.name === 'Intimidate')
    const feat = [...data.feats.values()].find((v) => v.name === 'Toughness')
    if (!skill || !feat) throw Error('Missing Fighter training records')
    b.levels[0].decisions = [{ kind: 'skill', id: skill.id, points: 4 }]
    b.levels[17].classId = fighter
    b.levels[17].decisions = [
      { kind: 'skill', id: skill.id, points: 4 },
      { kind: 'feat', id: feat.id, slot: 'General' }
    ]
    const sparse = calculate(b, data, 18, true, true)
    expect(sparse.skills.get(skill.id)).toBe(4)
    expect(skillTraining(sparse, skill, data)?.cap).toBe(5)
    expect(sparse.feats.has(feat.id)).toBe(false)
    const report = characterExport(b, data, sparse)
    for (const text of [report.discord, report.forum]) {
      expect(text).not.toContain('Toughness')
      expect(text).toContain('L2 · Planned through L18')
      expect(text).toContain('L1 Fighter · L18 Fighter')
    }
    for (const level of b.levels.slice(1, 17)) level.classId = fighter
    const complete = calculate(b, data, 18, true, true)
    expect(complete.skills.get(skill.id)).toBe(8)
    expect(complete.feats.get(feat.id)).toBe(1)
    expect(characterExport(b, data, complete).discord).toContain('Toughness')
  })
  it('uses the full class history for rank caps and the training class for skill prices', () => {
    const b = build([1879048305, fighter])
    const lock = data.skills.get(1879048608)
    const spellcraft = data.skills.get(1879048602)
    if (!lock || !spellcraft) throw Error('Missing skills')
    const s = calculate(b, data, 2)
    expect(skillTraining(s, lock, data)).toMatchObject({ cap: 5, gain: 0.5 })
    expect(skillTraining(s, spellcraft, data)).toMatchObject({ cap: 2.5, gain: 0.5 })
    expect(s.skillPointBudget).toBe(2)
  })
  it('awards AP and Fate SP only for trained levels, including gear imports', () => {
    const b = build(Array<number>(20).fill(warlock))
    b.inherentFate = 3
    const trained = snapshotCharacter(1, b, 20, data)
    expect(trained.core.values.fateSP).toBe(3 * data.destinyRules.maxSpellPointsPerFatePoint)
    for (const level of b.levels.slice(1)) level.classId = null
    expect(calculate(b, data, 20, true).pools['Ordinary AP']).toBe(4)
    b.levels[19].decisions = [
      rank(scholar, 31),
      rank(scholar, 1),
      rank(scholar, 1, 2),
      rank(scholar, 1, 3),
      rank(scholar, 5)
    ]
    const sheet = calculate(b, data, 20, true)
    expect(sheet.ordinarySpent).toBe(4)
    expect(sheet.issues.some((issue) => issue.reason.includes('0 available at level 20'))).toBe(true)
    expect(snapshotCharacter(1, b, 20, data).core.values.fateSP).toBe(0)
  })
  it('earns four ordinary AP per planned heroic level and carries the remaining balance forward', () => {
    const b = build(Array<number>(20).fill(warlock))
    expect([1, 9, 10, 18, 19, 20].map((level) => calculate(b, data, level).pools['Ordinary AP'])).toEqual([
      4, 36, 40, 72, 76, 80
    ])
    b.levels[0].decisions = [
      rank(scholar, 31),
      rank(scholar, 1),
      rank(scholar, 1, 2),
      rank(scholar, 1, 3),
      rank(scholar, 5)
    ]
    b.racialAP = 3
    b.universalAPTomes = ['Demogorgon', 'Lamordia', 'Morgrave', 'Sharn']
    const first = calculate(b, data, 1)
    expect(first.issues[0].reason).toBe('Costs 1 Ordinary AP. 0 available at level 1.')
    expect(first.pools).toMatchObject({ 'Ordinary AP': 0, 'Racial AP': 3, 'Universal AP': 4 })
    expect(calculate(b, data, 2).pools['Ordinary AP']).toBe(4)
    b.levels.push(...Array.from({ length: 11 }, () => newLevel()))
    expect(calculate(b, data, 19).pools['Destiny Points']).toBe(0)
    expect(calculate(b, data, 20).pools['Destiny Points']).toBe(4)
    expect(calculate(b, data, 21).pools).toMatchObject({ 'Ordinary AP': 76, 'Destiny Points': 8 })
    expect([29, 30, 31].map((level) => calculate(b, data, level).pools['Destiny Points'])).toEqual([40, 44, 48])
  })
  it('checks trap access at the purchased level, fractional caps, trained use and racial awards', () => {
    const b = build([1879048304, 1879301942])
    const disable = data.skills.get(1879048605)
    if (!disable) throw Error('Missing Disable Device')
    const sheet = (n: number) => calculate(b, data, n)
    expect(skillTraining(sheet(1), disable, data)).toBeUndefined()
    expect(sheet(1).skillPointBudget).toBe(24)
    expect(sheet(2).skillPointBudget).toBe(8)
    expect(offers(b, 2, 'Creation bonus', 1879049044)).toBe(false)
    expect(skillTraining(sheet(2), disable, data)).toMatchObject({ gain: 1, cap: 5, usable: false })
    b.levels.forEach((l) => l.decisions.push({ kind: 'skill', id: disable.id, points: 1 }))
    expect(sheet(2).issues[0].level).toBe(1)
    expect(skillTraining(sheet(2), disable, data)).toMatchObject({ ranks: 1, usable: true })
    const cross = build([wizard, wizard])
    cross.abilities.Intelligence = 14
    const jump = 1879048601
    cross.levels[1].decisions.push({ kind: 'skill', id: jump, points: 5 }, { kind: 'skill', id: jump, points: 1 })
    expect(calculate(cross, data).skills.get(jump)).toBe(2.5)
    expect(calculate(cross, data).issues[0].reason).toBe('Exceeds rank cap 2.5')
  })
  it('revalidates Shining Through against attained Warlock levels after an earlier edit', async () => {
    const spirit = 1879212775
    data.trees.set(spirit, await data.loadTree(spirit))
    const b = build([...Array<number>(5).fill(warlock), ...Array<number>(7).fill(fighter)])
    const picks = b.levels[11].decisions
    const counts = new Map<number, number>()
    for (const loc of [31, 1, 1, 1, 2, 2, 2, 3, 3, 3, 5, 5, 5, 4, 6, 7, 7, 7, 8, 8, 8, 9, 10, 11, 12, 12, 12, 23]) {
      const n = (counts.get(loc) ?? 0) + 1
      counts.set(loc, n)
      picks.push(rank(spirit, loc, n))
    }
    expect(calculate(b, data).issues).toEqual([])
    b.levels[4].classId = fighter
    const restored = parseBuild(JSON.stringify(b))
    expect(calculate(restored, data).issues[0]).toEqual({
      level: 12,
      index: picks.length - 1,
      reason: 'Requires Warlock 5. This build has Warlock 4 at level 12.'
    })
    expect(restored.levels[11].decisions).toEqual(picks)
  })
  it('requires the per-tree spend and character level for Draconic purchases', async () => {
    const tree = 1879263451
    data.trees.set(tree, await data.loadTree(tree))
    const b = epic()
    b.unlocks.push(tree)
    b.levels.push(...Array.from({ length: 10 }, () => newLevel()))
    b.levels[19].decisions.push({ kind: 'slotTree', tree })
    for (const [loc, level, spend] of [
      [11, 23, 10],
      [16, 26, 20],
      [21, 30, 30]
    ]) {
      const d = rank(tree, loc)
      const earlier = calculate(b, data, level - 1)
      earlier.spent.set(tree, spend)
      expect(rankPurchase(d, earlier, b, data)).toContain('character level')
      const s = calculate(b, data, level)
      s.spent.set(tree, spend - 1)
      expect(rankPurchase(d, s, b, data)).toContain('points already spent')
      s.spent.set(tree, spend)
      expect(rankPurchase(d, s, b, data)).toMatchObject({ tree: { id: tree } })
    }
  })
  it('limits visible trees by race, attained class, archetype and racial unlock rank', () => {
    const b = build([fighter, wizard])
    function available(level: number) {
      const s = calculate(b, data, level)
      return [...data.treeIndex.values()].filter((t) => !treeProblem(t, s, b, b.raceId ?? undefined, data))
    }
    expect(
      available(1)
        .filter((t) => t.kind === 'race')
        .map((t) => t.name)
    ).toEqual(['Human'])
    expect(available(1).filter((t) => t.kind === 'class')).toHaveLength(3)
    expect(available(1).some((t) => t.name === 'Pale Master (Wiz)')).toBe(false)
    expect(available(2).some((t) => t.name === 'Pale Master (Wiz)')).toBe(true)
    b.levels[0].classId = sorcerer
    expect(available(1).filter((t) => t.kind === 'class')).toHaveLength(5)
    b.levels[0].classId = 1879282230
    b.alignment = 'Lawful Good'
    expect(
      available(1)
        .filter((t) => t.kind === 'class')
        .map((t) => t.name)
    ).toContain('Sacred Fist (Pal)')
    b.raceId = 1879048434
    expect(
      available(1)
        .filter((t) => t.kind === 'race')
        .map((t) => t.name)
    ).toEqual(['Elf'])
    const gate = data.treeIndex.get(1879183296)
    if (!gate) throw Error('Missing racial Arcane Archer')
    const s = calculate(b, data, 1)
    expect(treeProblem({ ...gate, unlockedByRankIds: [987654321] }, s, b, b.raceId, data)).toMatch(/^Requires enhancement [^0-9]+$/)
    const focus = data.feats.get(1879052461)
    if (!focus) throw Error('Missing Skill Focus: Jump')
    expect(treeProblem({ ...gate, unlockedByRankIds: [focus.id] }, s, b, b.raceId, data)).toContain(focus.name)
    expect(treeProblem({ ...gate, classIds: [987654321] }, s, b, b.raceId, data)).toBe('Requires a qualifying class')
    s.ownedChoices.add(1879152322)
    expect(treeProblem(gate, s, b, b.raceId, data)).toBeUndefined()
  })

  it('limits Sorcerer and multiclass plans to three class trees and preserves older purchases', async () => {
    const fire = 1879167185,
      earth = 1879167187,
      water = 1879167192,
      air = 1879167193,
      knight = 1879198950
    for (const id of [fire, earth, water, air, knight]) data.trees.set(id, await data.loadTree(id))
    const b = build([sorcerer, fighter])
    expect(calculate(b, data).classTrees).toEqual([fire, earth, water])
    expect(rankPurchase(rank(knight, 31), calculate(b, data), b, data)).toContain('three class tree slots')
    b.classTrees = [knight, fire, earth]
    b.levels[0].decisions.push(rank(knight, 31), rank(fire, 31), rank(earth, 31))
    const restored = calculate(parseBuild(JSON.stringify(b)), data, 1)
    expect(restored.issues).toEqual([])
    expect(restored.classTrees).toEqual([knight, fire, earth])
    const waterTree = await data.loadTree(water)
    expect(treeProblem(waterTree, restored, b, b.raceId ?? undefined, data, fire)).toBeUndefined()
    expect(treeProblem(waterTree, restored, b, b.raceId ?? undefined, data, knight)).toContain('Conflicts')
    delete b.classTrees
    b.levels[1].decisions.push(rank(scholar, 31))
    b.levels[1].classId = warlock
    const legacy = calculate(parseBuild(JSON.stringify(b)), data, 2)
    expect(legacy.classTrees).toEqual([knight, fire, earth])
    expect(legacy.issues).toEqual([
      { level: 2, index: 0, reason: 'Select Tainted Scholar (Wlk) in one of the three class tree slots' }
    ])
    expect(legacy.spent.has(scholar)).toBe(false)
    for (const ids of [
      [fire, earth, air, knight],
      [fire, fire]
    ]) {
      expect(() => parseBuild(JSON.stringify({ ...b, classTrees: ids }))).toThrow()
    }
  })

  it('restricts alignments across the planned classes including iconics and archetypes', () => {
    const b = build([fighter, 1879075829])
    expect(eligibleAlignments(b, data)).toEqual(['Lawful Good', 'Lawful Neutral'])
    b.levels.push(newLevel(1879048303))
    expect(eligibleAlignments(b, data)).toEqual(['Lawful Good'])
    b.levels[0].classId = 1879048300
    expect(eligibleAlignments(b, data)).toEqual([])
    b.levels = [newLevel(1879282224)]
    expect(eligibleAlignments(b, data)).not.toContain('Lawful Neutral')
    b.iconicId = 1879183572
    expect(eligibleAlignments(b, data)).toEqual(['Lawful Good'])
  })

  it('allows three selected universal trees and preserves purchases when the selection changes', async () => {
    const b = build([fighter])
    const ids = [...data.treeIndex.values()].filter((t) => t.kind === 'universal').map((t) => t.id)
    b.universalTrees = ids.slice(0, 3)
    b.universalAP = 3
    const [first, second, third, fourth] = ids
    expect(() => parseBuild(JSON.stringify({ ...b, universalTrees: [first, second, third, fourth] }))).toThrow()
    for (const id of [first, second, third, fourth]) {
      data.trees.set(id, await data.loadTree(id))
      const pick = rank(id, 31)
      if (pick.kind !== 'rank') throw Error('Expected a rank')
      b.levels[0].decisions.push({ ...pick, pool: 'Universal AP' })
    }
    const s = calculate(b, data)
    expect([...s.spent.keys()]).toEqual([first, second, third])
    expect(s.issues).toHaveLength(1)
    expect(s.issues[0].index).toBe(3)
    b.universalTrees = [second, third, fourth]
    const replay = calculate(parseBuild(JSON.stringify(b)), data)
    expect([...replay.spent.keys()]).toEqual([second, third, fourth])
    expect(replay.issues[0].index).toBe(0)
    expect(b.levels[0].decisions).toHaveLength(4)
    delete b.universalTrees
    expect([...calculate(b, data).universalTrees]).toEqual([first, second, third])
  })
  it('records automatic feats at their grant levels and recalculates pact follow-ups after an earlier edit', () => {
    const b = build(Array<number>(8).fill(warlock))
    b.levels[0].decisions.push({ kind: 'feat', slot: 'Class', id: 1879212768 })
    const first = calculate(b, data, 1, false, true)
    expect(first.automatic.get(1879064182)).toEqual([1])
    expect(first.featOptions.get('General')?.some((f) => f.id === 1879064182)).toBe(false)
    expect(first.totals.get('Spell Points')).toBe(80)
    expect(calculate(b, data, 3).feats.has(1879212766)).toBe(false)
    const fourth = calculate(b, data, 4, false, true)
    expect(fourth.automatic.get(1879212766)).toEqual([4])
    expect(fourth.featOptions.has('Class')).toBe(false)
    expect(calculate(b, data, 8).automatic.get(1879212766)).toEqual([4, 8])
    expect(calculate(b, data, 5).automatic.get(1879213036)).toEqual([5])
    b.levels[0].decisions = []
    expect(calculate(b, data, 8).feats.has(1879212766)).toBe(false)
    const f = calculate(build([fighter]), data, 1, false, true)
    expect(f.automatic.has(1879048418)).toBe(true)
    expect([...f.featOptions.values()].flat().some((v) => v.id === 1879048386)).toBe(false)
  })

  it('applies post-heroic grants on their documented levels without increasing purchased ranks', () => {
    const b = build(Array<number>(20).fill(fighter))
    b.levels.push(...Array.from({ length: 12 }, () => newLevel()))
    const epicSheet = calculate(b, data, 22)
    expect(epicSheet.automatic.get(1879206904)).toEqual([21, 22])
    expect(epicSheet.automatic.get(1879274152)).toEqual([22])
    expect(epicSheet.totals.get('Jump')).toBe(2)
    expect(epicSheet.skills.size).toBe(0)
    const legendary = calculate(b, data, 32)
    expect(legendary.automatic.get(1879281084)).toEqual([31, 32])
    expect(legendary.automatic.get(1879281083)).toEqual([32])
  })

  it('preserves Perform bonuses without granting a usable score until the character trains ranks', () => {
    const skill = [...data.skills.values()].find(s => s.name === 'Perform')
    const bard = [...data.classes.values()].find(c => c.name === 'Bard')
    if (!skill || !bard) throw Error('Missing Perform or Bard')
    const b = build([warlock, bard.id])
    b.abilities.Charisma = 18
    b.skillTomes[skill.id] = 1
    b.levels[1].decisions = [{ kind: 'skill', id: skill.id, points: 1 }]
    const equipment = createEmptyGearPlannerEquipment()
    equipment.Head = { id: 'hat', slot: 'Head', minimumLevel: 1, sourceFile: '', source: { name: 'Hat', enchantments: [{ name: 'Skill: Perform', modifier: 2, bonus: 'Competence' }] } }
    const gear = collectEquippedEffects(equipment)
    for (const level of [1, 2]) {
      const score = skillScore(calculate(b, data, level), skill)
      const snapshot = snapshotCharacter(1, b, level, data)
      expect(isImportedCharacter(snapshot)).toBe(true)
      expect(score.total).toBe(level === 1 ? null : 6)
      const totals = aggregateEffectSummary(combinedLoadoutEffects(gear, snapshot, equipment, 'Character'))
      const perform = totals.find(row => row.name === 'Skill: Perform')
      if (!perform) throw Error('Missing Perform summary')
      expect(perform.groups.flatMap(g => g.entries).some(e => e.characterSource === 'Skill tome')).toBe(true)
      expect(statValue(perform).text).toBe(level === 1 ? 'Requires training' : '8')
    }
  })

  it('combines half ranks, the adjusted governing ability and skill bonuses without counting a tome twice', () => {
    const b = build([fighter, wizard])
    b.abilities.Strength = 14
    b.tomes.Strength = 2
    const jump = data.skills.get(1879048601)
    if (!jump) throw Error('Missing Jump')
    b.skillTomes[jump.id] = 2
    b.levels[0].decisions = [{ kind: 'feat', id: 1879052461, slot: 'General' }]
    b.levels[1].decisions = [{ kind: 'skill', id: jump.id, points: 1 }]
    expect(skillScore(calculate(b, data), jump)).toEqual({
      abilityModifier: 3,
      breakdown: [
        { name: 'Trained ranks', value: 0.5 },
        { name: 'Strength modifier', value: 3 },
        { name: 'Skill Focus: Jump', value: 3 },
        { name: 'Skill tome', value: 2 }
      ],
      total: 8.5
    })
  })

  it('applies consumed ability and skill tomes by level while keeping starting purchases and trained ranks separate', () => {
    const b = build(Array<number>(20).fill(fighter))
    b.levels.push(newLevel(), newLevel())
    b.supremeTome = 6
    b.tomes.Intelligence = 8
    b.skillTomes[1879048601] = 5
    b.abilities.Dexterity = 11
    const first = calculate(b, data, 1, false, true)
    expect(first.featOptions.get('General')?.some((f) => f.name === 'Dodge')).toBe(false)
    expect(first.stats.Dexterity).toBe(13)
    expect(first.pointBuy.spent).toBe(3)
    for (const [level, bonus] of [
      [1, 2],
      [3, 3],
      [7, 4],
      [11, 5],
      [15, 6],
      [19, 7],
      [22, 8]
    ]) {
      const s = calculate(b, data, level)
      expect(s.stats.Intelligence).toBe(8 + bonus)
      expect(s.skillTomes.get(1879048601)).toBe(Math.min(5, bonus))
      expect(s.skills.has(1879048601)).toBe(false)
    }
    expect(calculate(b, data, 11).totals.get('Jump')).toBe(5)
  })
  it('prices a half rank by the training class, caps by class history, and uses attained progression rows', () => {
    const b = build([fighter, fighter, wizard, wizard, wizard])
    b.levels[2].decisions = [
      { kind: 'skill', id: 1879048601, points: 1 },
      { kind: 'skill', id: 1879048601, points: 12 },
      { kind: 'skill', id: 1879048601, points: 1 }
    ]
    const s = calculate(b, data)
    expect(s.skills.get(1879048601)).toBe(1)
    expect(s.skillPointsSpent.get(1879048601)).toBe(2)
    expect(calculate(b, data, 2).skillPointsSpent.size).toBe(0)
    expect(s.pending).toEqual([])
    expect(calculate(b, data, 5, true).skills.get(1879048601)).toBe(1)
    expect(s.issues).toEqual([{ level: 3, index: 1, reason: 'Exceeds rank cap 6' }])
    expect(s.classes.get(wizard)).toBe(3)
    expect(s.bab).toBe(3)
  })
  it('separates character and class prerequisites and keeps later valid choices after a class edit', () => {
    const druid = 1879141083
    const b = build([...Array<number>(5).fill(druid), ...Array<number>(7).fill(fighter)])
    const alpha: Decision = { kind: 'feat', slot: 'General', id: 1879180612 }
    for (const index of [5, 11]) {
      b.levels[index].decisions.push(alpha)
    }
    expect(calculate(b, data).issues).toEqual([{ level: 6, index: 0, reason: 'Requires character level 12' }])
    b.levels[0].classId = fighter
    expect(calculate(b, data).issues.at(-1)).toEqual({
      level: 12,
      index: 0,
      reason: 'Requires Druid 5. This build has Druid 4 at level 12.'
    })
    expect(b.levels[11].decisions).toEqual([alpha])
  })
  it('offers identifiable, qualified feats in open slots and removes one-time choices across slots', () => {
    const b = build([fighter, fighter, fighter])
    const choices = (n: number) => calculate(b, data, n, false, true).featOptions
    const ids = (slot: 'General' | 'Class' | 'Creation bonus') =>
      choices(1)
        .get(slot)
        ?.map((f) => f.id) ?? []
    expect(ids('General')).not.toContain(1879049044)
    b.abilities.Dexterity = 13
    expect(ids('General')).toContain(1879049044)
    expect(ids('General')).not.toContain(1879049040)
    expect(
      choices(1)
        .get('General')
        ?.filter((f) => f.name === 'Athletic')
        .map((f) => f.id)
    ).toEqual([1879060297])
    b.levels[0].decisions.push({ kind: 'feat', slot: 'General', id: 1879049044 })
    expect(choices(1).has('General')).toBe(false)
    expect(ids('Class')).not.toContain(1879049044)
    expect(ids('Class')).toContain(1879049040)
    b.levels[0].decisions.push({ kind: 'feat', slot: 'Class', id: 1879049044 })
    expect(calculate(b, data).issues.at(-1)?.reason).toBe('Maximum acquisitions reached')
    expect(choices(2).has('General')).toBe(false)
    expect(
      choices(3)
        .get('General')
        ?.some((f) => f.id === 1879049040)
    ).toBe(true)
  })
  it('keeps level 20 skill ranks and blocks skill purchases on epic and legendary levels', () => {
    const b = build(Array<number>(20).fill(fighter))
    const point: Decision = { kind: 'skill', id: 1879048601, points: 1 }
    b.levels[19].decisions.push(point)
    b.levels.push(...Array.from({ length: 16 }, () => newLevel()))
    b.levels[20].decisions.push(point)
    b.levels[35].decisions.push(point)
    const before = calculate(b, data, 20)
    const end = calculate(b, data)
    expect(before.skills.size).toBe(1)
    expect(end.skills).toEqual(before.skills)
    expect(end.issues.map((v) => [v.level, v.reason])).toEqual([
      [21, 'Skill training ends at level 20'],
      [36, 'Skill training ends at level 20']
    ])
    b.levels[20].decisions.push({ kind: 'feat', slot: 'Epic', id: 1879144637 })
    const epicLevel = calculate(b, data, 21, false, true)
    expect(epicLevel.feats.get(1879144637)).toBe(1)
    expect(epicLevel.featOptions.has('General')).toBe(false)
    expect(epicLevel.featOptions.has('Epic')).toBe(false)
    expect(calculate(b, data, 22, false, true).featOptions.has('Destiny')).toBe(true)
  })
  it('learns Resist Energy once and exposes every element even in a save with an old cast-time choice', () => {
    const b = build([wizard, wizard, wizard])
    const book = data.books.get(data.classes.get(wizard)?.spellcasting?.spellbookFile ?? '')
    const ref = book?.spellsByLevel[2]?.find((cast) => cast.spellId === 1879072299)
    if (!ref) throw Error('Missing Wizard Resist Energy')
    const cast = resolveCasting(data, ref)
    const option = cast?.castingChoices?.[0]
    if (!option) throw Error('Missing Resist Energy options')
    b.levels[2].decisions.push({ kind: 'spell', ...ref, option }, { kind: 'spell', ...ref })
    const sheet = calculate(parseBuild(JSON.stringify(b)), data, 3)
    expect(sheet.learned).toEqual([{ ...ref, classId: wizard, spellLevel: 2 }])
    expect(sheet.issues).toEqual([{ level: 3, index: 1, reason: 'Casting already learned' }])
    expect(castingChoiceNames(data, resolveCasting(data, sheet.learned[0]))).toEqual(
      ['Acid', 'Cold', 'Electricity', 'Fire', 'Sonic'].map((element) => 'Resist Energy: ' + element)
    )
  })
  it('resolves both Fireball castings through their respective spellbooks', () => {
    const casts = [wizard, sorcerer].map((id, i) => {
      const b = build(Array<number>(5 + i).fill(id))
      const book = data.books.get(data.classes.get(id)?.spellcasting?.spellbookFile ?? '')
      const ref = book?.spellsByLevel['3'].find((v) => data.spells.get(v.spellId)?.name === 'Fireball')
      if (!ref) throw Error('Missing Fireball')
      const l = b.levels[b.levels.length - 1]
      l.decisions.push({ kind: 'spell', ...ref })
      const s = calculate(b, data)
      expect(s.issues).toEqual([])
      expect(s.learned[0].castingId).toBe(ref.castingId)
      return resolveCasting(data, ref)
    })
    expect(casts.map((c) => c?.castingId)).toEqual([1879048205, 1879048202])
    expect(casts.map((c) => c?.cooldownSeconds)).toEqual([3.5, 2])
  })
  it('unlocks a rank only when the selected level meets every purchase prerequisite', () => {
    const b = build([warlock, warlock])
    const chain = rank(scholar, 7)
    const availability = (level: number) => rankPurchase(chain, calculate(b, data, level), b, data)
    b.levels[0].decisions = [rank(scholar, 31), rank(scholar, 1), rank(scholar, 1, 2), rank(scholar, 1, 3)]
    expect(availability(2)).toContain('5 points already spent')
    b.levels[1].decisions.push(rank(scholar, 5))
    b.levels[1].classId = fighter
    expect(availability(2)).toBe('Requires Warlock 2. This build has Warlock 1 at level 2.')
    b.levels[1].classId = warlock
    expect(availability(2)).toMatchObject({ cost: 2 })
    b.levels[1].decisions.push(chain)
    expect(availability(2)).toContain('previous rank')
    b.levels[1].decisions.shift()
    expect(availability(2)).toContain('5 points already spent')
  })
  it('requires matching upstream ranks for the confirmed Spiritual Bastion link', async () => {
    const spirit = 1879212775
    data.trees.set(spirit, await data.loadTree(spirit))
    const b = build(Array<number>(5).fill(warlock))
    const purchases = b.levels[4].decisions
    const buy = (loc: number, n = 1) => rank(spirit, loc, n)
    purchases.push(buy(31), buy(1), buy(1, 2), buy(1, 3), buy(3), buy(3, 2), buy(3, 3), buy(5), buy(5, 2), buy(5, 3))
    const check = (loc: number, n: number) => rankPurchase(buy(loc, n), calculate(b, data), b, data)
    expect(check(7, 1)).toBe('Spiritual Bastion rank 1 requires Spiritual Defense rank 1.')
    for (const n of [1, 2, 3]) {
      purchases.push(buy(2, n))
      expect(check(7, n)).toMatchObject({ cost: 1 })
      purchases.push(buy(7, n))
      if (n < 3)
        expect(check(7, n + 1)).toBe(
          'Spiritual Bastion rank ' + String(n + 1) + ' requires Spiritual Defense rank ' + String(n + 1) + '.'
        )
      expect(check(12, n)).toMatchObject({ cost: 1 })
      purchases.push(buy(12, n))
      if (n < 3) expect(check(12, n + 1)).toMatchObject({ cost: 1 })
    }
    // The same row's unlinked Power of Enlightenment can advance independently.
    const independent = build([warlock, warlock, warlock])
    independent.levels[2].decisions = [buy(31), buy(1), buy(1, 2), buy(1, 3), buy(2), buy(8), buy(8, 2), buy(8, 3)]
    expect(calculate(independent, data).issues).toEqual([])
    const before = calculate(b, data)
    expect(before.issues).toEqual([])
    const next = parseBuild(JSON.stringify(b))
    next.levels[4].decisions = purchases.filter((d) => d.kind !== 'rank' || d.location !== 2 || d.rank !== 3)
    expect(removalBlocker(next, b, before, data)).toMatchObject({
      level: 5,
      decision: buy(7, 3),
      reason: 'Spiritual Bastion rank 3 requires Spiritual Defense rank 3.'
    })
  })
  it('keeps invalid saved Bastion ranks for repair without spending their AP or counting their effects', async () => {
    const spirit = 1879212775
    data.trees.set(spirit, await data.loadTree(spirit))
    const b = build([warlock, warlock, warlock])
    const buy = (location: number, n = 1) => rank(spirit, location, n)
    b.levels[0].decisions = [buy(31), buy(1), buy(1, 2), buy(1, 3)]
    b.levels[1].decisions = [buy(2)]
    b.levels[2].decisions = [buy(7)]
    const valid = calculate(b, data, 3)
    b.levels.push(newLevel(warlock))
    b.levels[2].decisions.push(buy(7, 2), buy(7, 3))
    b.levels[3].decisions = [buy(2, 2), buy(2, 3)]
    const saved = parseBuild(JSON.stringify(b))
    const beforeReplay = JSON.stringify(saved)
    const sheet = calculate(saved, data)
    expect(sheet.issues).toEqual(
      [2, 3].map((n) => ({
        level: 3,
        index: n - 1,
        reason: 'Spiritual Bastion rank ' + String(n) + ' requires Spiritual Defense rank ' + String(n) + '.'
      }))
    )
    expect(JSON.stringify(saved)).toBe(beforeReplay)
    expect(sheet.ranks.get(String(spirit) + '/7')?.rank).toBe(1)
    expect(sheet.ownedChoices.has(buy(7, 2).choice)).toBe(false)
    expect(calculate(saved, data, 3).spent).toEqual(valid.spent)
    saved.levels[1].decisions.push(...saved.levels[3].decisions.splice(0))
    expect(calculate(saved, data).issues).toEqual([])
    expect(calculate(saved, data).ranks.get(String(spirit) + '/7')?.rank).toBe(3)
  })
  it('does not impose an unverified matching-rank rule on another multi-rank arrow', async () => {
    const eater = 1879212776
    data.trees.set(eater, await data.loadTree(eater))
    const b = build([warlock, warlock])
    const buy = (location: number, n = 1) => rank(eater, location, n)
    b.levels[0].decisions = [buy(31), buy(2), buy(2, 2), buy(2, 3)]
    b.levels[1].decisions = [buy(5), buy(10), buy(10, 2), buy(10, 3)]
    expect(calculate(b, data).issues).toEqual([])
  })
  it('allows all three Toxin Affinity ranks from the single Venomed Blades rank', async () => {
    const assassin = 1879146378,
      rogue = 1879048305
    data.trees.set(assassin, await data.loadTree(assassin))
    const b = build([rogue, rogue])
    const buy = (location: number, n = 1) => rank(assassin, location, n)
    b.levels[0].decisions = [buy(31), buy(2), buy(5), buy(5, 2)]
    b.levels[1].decisions = [buy(5, 3), buy(7), buy(7, 2), buy(7, 3)]
    const sheet = calculate(b, data)
    expect(sheet.issues).toEqual([])
    expect(sheet.ranks.get(String(assassin) + '/7')?.rank).toBe(3)
  })
  it('reserves class Tier 5 on the first valid purchase and releases it after the last refund', async () => {
    const spirit = 1879212775,
      eater = 1879212776
    for (const id of [spirit, eater]) data.trees.set(id, await data.loadTree(id))
    const b = build(Array<number>(20).fill(warlock))
    const prepare = (tree: number, locations: number[]) => {
      const ranks = new Map<number, number>()
      for (const location of locations) {
        const n = (ranks.get(location) ?? 0) + 1
        b.levels[18].decisions.push(rank(tree, location, n))
        ranks.set(location, n)
      }
    }
    prepare(spirit, [31, 1, 1, 1, 2, 2, 2, 3, 3, 3, 5, 5, 5, 4, 6, 7, 7, 7, 8, 8, 8, 9, 10, 11, 12, 12, 12])
    prepare(scholar, [31, 1, 1, 1, 2, 2, 2, 3, 4, 5, 5, 5, 6, 7, 8, 9, 10, 10, 10, 11, 13, 14, 32])
    const check = (tree: number, location: number) => rankPurchase(rank(tree, location), calculate(b, data), b, data)
    expect(calculate(b, data).issues).toEqual([])
    expect(check(spirit, 22)).toMatchObject({ cost: 1 })
    expect(check(scholar, 21)).toMatchObject({ cost: 1 })
    const picks = b.levels[19].decisions
    picks.push(rank(spirit, 22), rank(spirit, 25))
    expect(check(scholar, 31)).toContain('previous rank')
    expect(check(eater, 31)).toMatchObject({ cost: 1 })
    const blocked = 'Remove all Tier 5 ranks from Enlightened Spirit (Wlk) to train Tier 5 in another enhancement tree'
    expect(check(eater, 21)).toBe(blocked)
    picks.push(rank(scholar, 21))
    const restored = calculate(parseBuild(JSON.stringify(b)), data)
    expect(restored.issues).toEqual([{ level: 20, index: 2, reason: blocked }])
    expect(restored.ranks.has(String(scholar) + '/21')).toBe(false)
    picks.pop()
    picks.pop()
    expect(check(scholar, 21)).toBe(blocked)
    picks.pop()
    expect(check(scholar, 21)).toMatchObject({ cost: 1 })
  })
  it('keeps the heroic capstone gate independent of Tier 5 and checks Heretical Lore against its preceding core', async () => {
    const spirit = 1879212775
    const b = build(Array<number>(20).fill(warlock))
    const s = calculate(b, data)
    const capstone = rank(scholar, 36)
    const check = () => rankPurchase(capstone, s, b, data)
    const spiritTree = await data.loadTree(spirit)
    s.tierFive.heroic = spiritTree
    expect(check()).toContain('40 points')
    s.spent.set(scholar, 40)
    expect(check()).toContain('rank 1')
    s.ranks.set(String(scholar) + '/35', rank(scholar, 35))
    s.classes.set(warlock, 19)
    expect(check()).toContain('Requires Warlock 20')
    s.classes.set(warlock, 20)
    expect(check()).toMatchObject({ capstone: true })
    s.capstone = spiritTree
    expect(check()).toContain('capstone in Enlightened Spirit')
  })
  it('blocks each published whole-tree exclusion even with only the first core bought', async () => {
    for (const [first, second] of [
      [1879149573, 1879183296],
      [1879198950, 1879198951],
      [1879167206, 1879182618],
      [1879167185, 1879167192],
      [1879167193, 1879167187]
    ]) {
      const tree = await data.loadTree(second)
      const b = build(tree.classIds?.slice(0, 1) ?? [fighter])
      b.unlocks.push(tree.id)
      const s = calculate(b, data)
      for (const id of tree.unlockedByRankIds ?? []) s.ownedChoices.add(id)
      s.spent.set(first, 1)
      expect(treeProblem(tree, s, b, tree.raceIds?.[0] ?? b.raceId ?? undefined, data)).toBe(
        'Conflicts with ' + (data.treeIndex.get(first)?.name ?? String(first))
      )
    }
  })
  it('protects trained ranks across levels and ignores unrelated pre-existing issues on removal', () => {
    const b = build([warlock, warlock])
    const power = rank(scholar, 1)
    const focus = rank(scholar, 5)
    const chain = rank(scholar, 7)
    b.levels[0].decisions = [rank(scholar, 31), power, rank(scholar, 1, 2), rank(scholar, 1, 3)]
    b.levels[1].decisions = [focus, chain, { kind: 'toggle', id: 1, active: true }]
    function without(target: Decision) {
      return { ...b, levels: b.levels.map((l) => ({ ...l, decisions: l.decisions.filter((d) => d !== target) })) }
    }
    const before = calculate(b, data)
    expect(removalBlocker(without(power), b, before, data)).toMatchObject({
      level: 1,
      decision: b.levels[0].decisions[2]
    })
    expect(removalBlocker(without(focus), b, before, data)).toMatchObject({
      level: 2,
      decision: chain,
      reason: 'Requires 5 points already spent in Tainted Scholar (Wlk)'
    })
    expect(removalBlocker(without(chain), b, before, data)).toBeUndefined()
    b.levels[1].decisions.splice(1, 1)
    const next = without(focus)
    expect(removalBlocker(next, b, calculate(b, data), data)).toBeUndefined()
    expect(calculate(next, data).spent.get(scholar)).toBe(4)
  })
  it('switches trained blast shapes and essences independently across levels and saved builds', () => {
    const b = build([warlock, warlock, warlock, warlock])
    const focus = 1879212036,
      chain = rank(scholar, 7),
      utterdark = rank(scholar, 6),
      faltering = rank(scholar, 11)
    const on = (id: number): Decision => ({ kind: 'toggle', id, active: true })
    b.levels[0].decisions = [rank(scholar, 31), rank(scholar, 1), rank(scholar, 1, 2), rank(scholar, 1, 3), on(focus)]
    b.levels[1].decisions = [rank(scholar, 5), chain, on(chain.choice)]
    b.levels[2].decisions = [utterdark, rank(scholar, 5, 2), faltering, on(utterdark.choice)]
    const before = calculate(b, data, 3)
    expect(before.issues).toEqual([])
    expect(before.active).toEqual(new Set([chain.choice, utterdark.choice]))
    expect(before.activeChanges.get('Eldritch Blast: Pact Dice')).toBe(-1)
    b.levels[3].decisions = [on(focus), on(faltering.choice), { kind: 'toggle', id: chain.choice, active: false }]
    const restored = calculate(parseBuild(JSON.stringify(b)), data, 4)
    expect(restored.issues).toEqual([])
    expect(restored.active).toEqual(new Set([focus, faltering.choice]))
    expect(restored.activeChanges.get('Eldritch Blast: Pact Dice')).toBeUndefined()
    b.levels[3].decisions.push({ kind: 'toggle', id: focus, active: false })
    expect(calculate(b, data, 4).active).toEqual(new Set([faltering.choice]))
  })

  it('preserves compatible past-life spheres and handles cross-class stance conflicts in both directions', async () => {
    const b = build([warlock])
    b.pastLives = [1879198527, 1879198556, 1879198559]
    for (const id of b.pastLives) b.levels[0].decisions.push({ kind: 'toggle', id, active: true })
    expect(calculate(b, data).active).toEqual(new Set([1879198556, 1879198559]))
    const choices = new Map<number, Feature>(data.feats)
    const trees = [
      scholar,
      1879212776,
      1879212775,
      1879284688,
      1879297069,
      1879149573,
      1879198951,
      1879198950,
      1879255842,
      1879255843,
      1879152193,
      1879167198
    ]
    for (const record of await Promise.all(trees.map((id) => data.loadTree(id)))) {
      for (const node of record.nodes) {
        for (const f of node.ranks.flatMap((option) => option.choices)) choices.set(f.id, f)
      }
    }
    const feature = (id: number) => {
      const f = choices.get(id)
      if (!f) throw Error('Missing published stance ' + String(id))
      return f
    }
    for (const id of [1879212036, 1879284855, 1879212847, 1879213190, 1879213145, 1879213091])
      expect(stanceFamily(feature(id))).toBe('Eldritch Blast Shape')
    for (const id of [1879297280, 1879213072, 1879213101, 1879213137])
      expect(stanceFamily(feature(id))).toBe('Eldritch Essence Stance')
    for (const [a, other, conflict] of [
      [1879213358, 1879147745, true],
      [1879147745, 1879149537, false],
      [1879149537, 1879149538, true],
      [1879250135, 1879212847, true],
      [1879250233, 1879060196, true],
      [1879212036, 1879060196, false],
      [1879212768, 1879242470, true],
      [1879212768, 1879212036, false],
      [1879146614, 1879146589, true],
      [1879146614, 1879284489, false],
      [1879256212, 1879256168, true],
      [1879150011, 1879180352, true],
      [1879291179, 1879291177, true],
      [1879049037, 1879061784, true]
    ] as const) {
      const first = feature(a),
        second = feature(other)
      expect(stancesConflict(first, second), first.name + ' with ' + second.name).toBe(conflict)
      expect(stancesConflict(second, first), second.name + ' with ' + first.name).toBe(conflict)
    }
  })

  it('checks Chain before spending and only applies its Pact Die adjustment while active', () => {
    const b = build([warlock, warlock])
    b.levels[0].decisions = [rank(scholar, 31), rank(scholar, 1), rank(scholar, 1, 2), rank(scholar, 1, 3)]
    const chain = rank(scholar, 7)
    b.levels[1].decisions = [rank(scholar, 5), chain]
    let s = calculate(b, data)
    expect(s.issues).toEqual([])
    expect(s.spent.get(scholar)).toBe(7)
    expect(
      (s.totals.get('Spell Points') ?? 0) - (calculate(build([warlock, warlock]), data).totals.get('Spell Points') ?? 0)
    ).toBe(90)
    expect(s.totals.get('Eldritch Blast: Pact Dice')).toBe(1)
    b.levels[1].decisions.push({ kind: 'toggle', id: 1879213145, active: true })
    s = calculate(b, data)
    expect(s.activeChanges.get('Eldritch Blast: Pact Dice')).toBe(-1)
    expect(s.totals.get('Eldritch Blast: Pact Dice')).toBe(0)
    expect(snapshotCharacter(1, b, 2, data).modifiers).toContainEqual(
      expect.objectContaining({ stat: 'Eldritch Blast: Pact Dice', value: -1, bonus: 'Unique' })
    )
    b.levels[1].classId = fighter
    expect(calculate(b, data).issues[0]).toMatchObject({
      level: 2,
      reason: 'Requires Warlock 2. This build has Warlock 1 at level 2.'
    })
    b.levels[1].classId = warlock
    b.levels[0].decisions.pop()
    expect(calculate(b, data).issues[0].reason).toContain('5 points already spent')
  })
  function epic() {
    const b = build(Array<number>(20).fill(warlock))
    b.unlocks = [magus, angel, 1879263441, 1879263442]
    b.inherentFate = 3
    b.destinyPointTomes = ['Dread', 'Feywild', 'Historic']
    b.pastLives = [...data.feats.values()]
      .filter((f) => f.category === 'Epic Past Lives' && f.id !== 1879201601)
      .slice(0, 4)
      .flatMap((f) => [f.id, f.id, f.id])
    return b
  }
  it('attributes enhancement castings and description-only SLAs to the purchased tree', async () => {
    const archmage = 1879155459
    data.trees.set(archmage, await data.loadTree(archmage))
    const b = build([wizard, wizard, wizard])
    b.levels[0].decisions.push(rank(archmage, 31, 1, 6), rank(archmage, 1), rank(archmage, 2))
    b.levels[1].decisions.push(rank(archmage, 4))
    b.levels[2].decisions.push(rank(archmage, 32, 1, 6))
    const s = calculate(b, data, 3, true)
    expect(s.issues).toEqual([])
    expect(s.granted.get(1879048959)).toMatchObject([
      { origin: { tree: { id: archmage }, choice: { name: 'Abjuration I: Shield' } } }
    ])
    expect(s.descriptionSLAs.get(1879155068)).toMatchObject({
      tree: { id: archmage },
      choice: { name: 'Abjuration II: Resist Energy' }
    })
    b.levels[2].decisions.pop()
    expect(calculate(b, data).descriptionSLAs.size).toBe(0)
  })
  it('requires trained heroic levels before slotting a destiny or spending its points', async () => {
    const shadow = 1879263441
    data.trees.set(shadow, await data.loadTree(shadow))
    const b = epic()
    const core = rank(shadow, 31)
    b.levels[19].decisions.push({ kind: 'slotTree', tree: shadow }, core)
    b.levels.push(newLevel())
    for (const level of b.levels.slice(1, 20)) level.classId = null
    for (const through of [20, 21]) {
      const sheet = calculate(b, data, through, true)
      expect(sheet.destinyPointBudget).toBe(0)
      expect(sheet.slotted.size).toBe(0)
      expect(sheet.ownedChoices.has(core.choice)).toBe(false)
      expect(sheet.spent.has(shadow)).toBe(false)
      expect(sheet.issues.filter((issue) => issue.index >= 0).map((issue) => issue.reason)).toEqual([
        'Train 20 heroic class levels to unlock Epic Destinies.',
        'Train 20 heroic class levels to unlock Epic Destinies.'
      ])
    }
    for (const level of b.levels.slice(1, 20)) level.classId = fighter
    const complete = calculate(b, data, 20, true)
    expect(complete.issues).toEqual([])
    expect(complete.ownedChoices.has(core.choice)).toBe(true)
    expect(complete.spent.get(shadow)).toBe(1)
  })
  it('keeps a purchased Shadowdancer spell separate from a trained Dimension Door when replaying a build', async () => {
    const shadow = 1879263441
    data.trees.set(shadow, await data.loadTree(shadow))
    const b = epic()
    b.levels[6].decisions.push({ kind: 'spell', spellId: 1879072302, castingId: 1879212504 })
    b.levels.push(newLevel(), newLevel(), newLevel())
    b.levels[22].decisions.push(
      { kind: 'slotTree', tree: shadow },
      ...[31, 1, 2, 3, 4, 32].map((loc) => rank(shadow, loc))
    )
    const replay = () => calculate(parseBuild(JSON.stringify(b)), data, 23, true)
    const sheet = replay()
    expect(sheet.issues).toEqual([])
    expect(sheet.learned).toContainEqual({
      classId: warlock,
      spellId: 1879072302,
      castingId: 1879212504,
      spellLevel: 3
    })
    expect(sheet.granted.get(1879162540)).toMatchObject([
      {
        spellId: 1879162540,
        origin: {
          tree: { name: 'Shadowdancer' },
          choice: { name: 'Step through Shadow' }
        }
      }
    ])
    b.levels[22].decisions.pop()
    const refunded = replay()
    expect(refunded.granted.has(1879162540)).toBe(false)
    expect(refunded.learned).toEqual(sheet.learned)
  })
  it('rejects a trainable feat entered as a past life while retaining selectable passive lives', () => {
    const b = build([fighter])
    const active = 1879106174 // Acolyte of Divine Secrets
    const passive = 1879103416 // Favored Soul
    b.pastLives = [passive]
    const baseline = calculate(b, data)
    expect(baseline.pointBuy.budget).toBe(34)
    b.pastLives.push(active)
    const imported = parseBuild(JSON.stringify(b))
    const sheet = calculate(imported, data)
    expect(sheet.pointBuy.budget).toBe(34)
    expect(sheet.issues.map(issue => issue.reason)).toContain('Remove the unavailable saved selection in Past Lives.')
    expect(sheet.feats.has(active)).toBe(false)
    expect(sheet.feats.get(passive)).toBe(1)
    expect(sheet.totals.get('Diplomacy')).toBe(baseline.totals.get('Diplomacy'))
    const { selectableIds } = pastLifeProgress(data, imported.pastLives)
    expect(imported.pastLives.filter(id => selectableIds.has(id))).toEqual([passive])
    const share = characterExport(imported, data, sheet)
    for (const text of [share.discord, share.forum]) expect(text).not.toContain('Acolyte of Divine Secrets')
  })

  it('explains retired creation selections and omits them from both share formats', () => {
    const b = build([fighter])
    b.skillTomes = { 987654321: 2 }
    b.pastLives = [987654321]
    b.levels[0].decisions.push({ kind: 'feat', slot: 'General', id: 987654321 })
    const sheet = calculate(b, data)
    expect(sheet.issues.map(i => i.reason)).toEqual(expect.arrayContaining([
      'Remove the unavailable saved selection in Past Lives.', 'Remove the unavailable skill tome in Tomes.',
      'Choose a replacement feat at this level. The saved feat is missing from the catalog.'
    ]))
    const share = characterExport(b, data, sheet)
    for (const text of [share.discord, share.forum]) expect(text).not.toMatch(/987654321|unknown|past lives|tomes:/i)
  })

  it('exports the complete level plan, purchased ranks, spends and consumed tomes in both share formats', () => {
    const b = epic()
    b.name = 'Mira [b] [/CODE] ``` @everyone'
    b.abilities.Charisma = 18
    const skill = [...data.skills.values()].find((s) => s.name === 'Spellcraft')
    if (!skill) throw Error('Missing Spellcraft')
    b.skillTomes[skill.id] = 2
    b.levels[0].decisions.push(rank(scholar, 31), rank(scholar, 1), rank(scholar, 1, 2), {
      kind: 'skill',
      id: skill.id,
      points: 2
    })
    for (const level of b.levels.slice(1, 4)) level.decisions.push({ kind: 'skill', id: skill.id, points: 1 })
    b.levels[3].decisions.push({ kind: 'ability', ability: 'Charisma' })
    b.levels[19].decisions.push({ kind: 'slotTree', tree: magus }, rank(magus, 31), rank(magus, 5))
    b.levels.push({ ...newLevel(), decisions: [rank(magus, 5, 2), rank(magus, 5, 3)] })
    const sheet = calculate(b, data)
    expect(sheet.issues).toEqual([])
    const { discord, forum, messages } = characterExport(b, data, sheet)
    for (const report of [discord, forum]) {
      for (const text of [
        'L1–20 Warlock',
        'CHA 18',
        '3 AP',
        'Planar Power ×2',
        'L20, L21 ×2',
        'slot L20',
        'Spellcraft +2',
        'Destiny +1 (Dread)',
        'Destiny +1 (Feywild)',
        'Destiny +1 (Historic)',
        'Tome of Fate +3',
        '4 destinies unlocked'
      ])
        expect(report).toContain(text)
      expect(report).toContain('CHA +1 at L4')
      expect(report).toMatch(/L1 +Spellcraft 2/)
      expect(report).toMatch(/L2–4 +Spellcraft 1/)
      expect(report.match(/Planar Power/g)).toHaveLength(1)
      expect(report).not.toMatch(/Level 22|Skill spends|Automatic grants/)
    }
    expect(forum.match(/\[\/CODE\]/gi)).toHaveLength(1)
    expect(forum.startsWith('[CODE]\n')).toBe(true)
    expect(discord).not.toContain('@everyone')
    expect(messages).toEqual([discord])
    expect(discord.match(/```/g)).toHaveLength(2)
    const empty = newBuild()
    expect(characterExport(empty, data, calculate(empty, data)).discord).not.toMatch(
      /Tomes:|Level choices|Skill points/
    )
  })
  it('shares only accepted class levels and keeps a trained class with unrelated creation errors', () => {
    const b = build([1879048303, 1879048299, fighter])
    b.alignment = 'Lawful Good'
    b.raceId = null
    const sheet = calculate(b, data)
    expect(sheet.issues.map((issue) => issue.level)).toEqual(expect.arrayContaining([1, 2]))
    const report = characterExport(b, data, sheet)
    for (const text of [report.forum, report.discord]) {
      expect(text).toContain('L1 Paladin · L3 Fighter')
      expect(text).not.toContain('Barbarian')
    }
  })
  it('identifies the damage die of the selected Venomed Blades in each sharing format', () => {
    const b = build([fighter])
    for (const [id, die] of [
      [1879175323, '1d4'],
      [1879175326, '1d6']
    ] as const) {
      b.levels[0].decisions = [{ kind: 'feat', slot: 'General', id }]
      const sheet = calculate(b, data)
      expect(sheet.issues).toEqual([])
      const report = characterExport(b, data, sheet)
      for (const text of [report.discord, report.forum]) {
        expect(text).toContain('Venomed Blades')
        expect(text).toContain(die)
        expect(text).not.toContain(String(id))
      }
    }
  })
  it('omits stance activation history and keeps the levels that purchased a stance', () => {
    const b = build([warlock])
    const stance = [...data.feats.values()].find((feat) => feat.name === 'Power Attack')
    if (!stance) throw Error('Missing Power Attack')
    b.abilities.Strength = 15
    b.levels[0].decisions.push({ kind: 'feat', slot: 'General', id: stance.id })
    const exportPlan = () => characterExport(b, data, calculate(b, data))
    const trained = exportPlan()
    expect(trained.discord).toContain('Power Attack')
    b.levels.push(...Array.from({ length: 35 }, () => newLevel()))
    b.levels[35].decisions.push({ kind: 'toggle', id: stance.id, active: true })
    expect(exportPlan()).toEqual(trained)
  })
  it('keeps every Discord part independently fenced through the 2,000 character limit', () => {
    const b = build([warlock, fighter, warlock])
    b.name = 'x'.repeat(1991) + '🧙' + 'y'.repeat(2000)
    const { discord, messages } = characterExport(b, data, calculate(b, data))
    expect(discord).toContain('L1 Warlock · L2 Fighter · L3 Warlock')
    expect(messages.length).toBeGreaterThan(2)
    for (const message of messages) {
      expect(message.length).toBeLessThanOrEqual(2000)
      expect(message).toMatch(/^```\n[\s\S]+\n```$/)
      expect(message).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u)
    }
    expect(
      messages
        .map((part) => part.slice(4, -4))
        .join('')
        .replace(/\s/g, '')
    ).toBe(discord.slice(4, -4).replace(/\s/g, ''))
  })
  it('keeps slotted trees first in older four-unlock builds and retains their Fate Points when editing', () => {
    const b = epic()
    const fourth = b.unlocks[3]
    b.levels[19].decisions = [{ kind: 'slotTree', tree: fourth }]
    const before = calculate(b, data)
    const selected = plannedDestinies(b, data, before.slotted)
    expect(selected).toEqual([fourth, magus, angel])
    const restored = parseBuild(
      JSON.stringify({ ...b, unlockedDestinyCount: destinyUnlockCount(b, data), unlocks: selected.slice(0, 2) })
    )
    expect(plannedDestinies(restored, data, before.slotted)).toHaveLength(2)
    expect(calculate(restored, data).fate).toBe(before.fate)
  })
  it('ranks published destiny bonuses from the planned classes and valid heroic choices', async () => {
    const trees = await Promise.all(
      [...data.treeIndex.values()].filter((t) => t.kind === 'epic-destiny').map((t) => data.loadTree(t.id))
    )
    const recommend = (b: Build) => recommendDestinies(b, calculate(b, data), data, trees)
    expect(recommend(newBuild())).toEqual([])
    const rogue = build([1879048305])
    const roguePicks = recommend(rogue)
    expect(roguePicks).toHaveLength(3)
    expect(roguePicks[0].name).toBe('Shadowdancer')
    expect(roguePicks[0].reason).toContain('Rogue')
    const bard = build([1879048300])
    expect(recommend(bard)[0].name).toBe('Fatesinger')
    const b = build([warlock])
    b.levels[0].decisions = [rank(scholar, 31)]
    const coreOnly = recommend(b)
    b.levels[0].decisions.push(rank(scholar, 1))
    const trained = recommend(b)
    expect(
      trained.some((pick) => pick.reason?.includes('Tainted Spellcasting') || pick.reason?.includes('Planar Power'))
    ).toBe(true)
    expect(trained[0].score).toBeGreaterThan(coreOnly[0].score)
    b.levels[0].decisions = [rank(scholar, 1, 3)]
    expect(recommend(b)).toEqual(recommend(build([warlock])))
  })
  it('combines 19 Fate, one feat point and three tome points and enforces slot and mantle limits', () => {
    const b = epic(),
      l = b.levels[19]
    l.decisions = b.unlocks.map((tree) => ({ kind: 'slotTree', tree }))
    l.decisions.push(rank(magus, 31), rank(magus, 4), rank(angel, 31), rank(angel, 3))
    for (const tree of [magus, angel]) {
      const pick = l.decisions.find((d) => d.kind === 'rank' && d.tree === tree && d.location < 30)
      if (pick?.kind === 'rank') l.decisions.push({ kind: 'toggle', id: pick.choice, active: true })
    }
    const s = calculate(parseBuild(JSON.stringify(b)), data, 20)
    expect(s.fate).toBe(19)
    expect(s.permanent).toBe(10)
    expect(s.slotted.size).toBe(3)
    expect(s.active.size).toBe(1)
    expect(s.issues.map((v) => v.reason)).toEqual([
      'Maximum 3 slotted destinies',
      'Deactivate the current mantle first'
    ])
    const early = calculate(b, data, 19)
    expect(early.permanent).toBe(0)
    b.unlocks = []
    l.decisions = []
    expect(calculate(b, data, 20).permanent).toBe(3)
  })
  it('refunds a swapped destiny across levels including its active mantle and preserves Fate and slot order', () => {
    const b = epic()
    const mantle = rank(magus, 4)
    b.levels[19].decisions.push(
      { kind: 'slotTree', tree: magus },
      rank(magus, 31),
      mantle,
      { kind: 'toggle', id: mantle.choice, active: true },
      { kind: 'slotTree', tree: angel },
      rank(angel, 31)
    )
    b.levels.push({ ...newLevel(), decisions: [rank(magus, 5)] })
    const before = calculate(b, data)
    expect(before.issues).toEqual([])
    expect(before.active.has(mantle.choice)).toBe(true)
    const next = refundTree(b, magus, data, {
      destinySlots: [null, angel, 1879263441],
      unlocks: [angel, 1879263441],
      unlockedDestinyCount: destinyUnlockCount(b, data)
    })
    const saved = parseBuild(JSON.stringify(next))
    const after = calculate(saved, data, b.levels.length)
    expect(saved.destinySlots).toEqual([null, angel, 1879263441])
    expect(after.issues).toEqual([])
    expect(after.fate).toBe(before.fate)
    expect(after.active.has(mantle.choice)).toBe(false)
    expect([...after.slotted]).toEqual([angel])
    expect(after.pools['Destiny Points'] - before.pools['Destiny Points']).toBe(before.spent.get(magus))
    expect(b.levels[20].decisions).toHaveLength(1)
  })
  it('preserves a multiselector branch and flags its dependent rank after an earlier edit', () => {
    const b = epic()
    b.levels[19].decisions = [{ kind: 'slotTree', tree: magus }, rank(magus, 31), rank(magus, 5)]
    b.levels.push({ ...newLevel(), decisions: [rank(magus, 5, 2), rank(magus, 5, 3)] })
    const saved = parseBuild(JSON.stringify(b)),
      s = calculate(saved, data)
    expect(s.issues).toEqual([])
    expect(s.totals.get('Will Save')).toBe(6)
    expect(s.ranks.get(String(magus) + '/5')?.rank).toBe(3)
    saved.levels[19].decisions[2] = rank(magus, 5, 1, 1)
    const replay = calculate(saved, data)
    expect(replay.issues[0]).toMatchObject({ level: 21, index: 0 })
    expect(replay.issues[0].reason).toBe('Requires Impregnable Mind (rank 1)')
    expect(replay.ranks.get(String(magus) + '/5')?.rank).toBe(1)
  })
})
