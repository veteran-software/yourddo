import { describe, expect, it } from 'vitest'
import type { Catalog, Class, Race } from './catalog'
import { abilities, firstLife, newBuild, ownedAbilityTome, parseBuild, pointTomeBonuses, type Build } from './model'
import { pastLifeProgress } from './pastLives'
import { startingPointBuy } from './pointBuy'

const human: Race = { id: 1879048432, name: 'Human', speciesId: 1, description: '' }
const drow: Race = {
  id: 1879071100,
  name: 'Drow Elf',
  speciesId: 105,
  description: '',
  abilityModifiers: { Dexterity: 2, Intelligence: 2, Charisma: 2, Constitution: -2 }
}
const darkBargainer: Class = {
  id: 1879297150,
  name: 'Dark Bargainer',
  kind: 'iconic',
  description: '',
  startingClassId: 1879098842,
  raceId: 1879297063
}
const dhampir: Race = { id: 1879297063, name: 'Dhampir Dark Bargainer', speciesId: 219, description: '' }

const heroicLife = 1879103414
const iconicLife = 1879198558
const epicLife = 1879201602
const racialRanks = [1, 2, 3].map((rank) => ({ id: rank, name: 'Human', rank }))
const pastLifeCatalog: Pick<Catalog, 'classes' | 'races' | 'feats'> = {
  classes: new Map(),
  races: new Map([[human.id, { ...human, file: '', racialPastLifeFeats: racialRanks }]]),
  feats: new Map([
    [heroicLife, { id: heroicLife, name: 'Fighter', maxAcquisitions: 3, file: 'feat/past-life/heroic-past-lives.json' }],
    [iconicLife, { id: iconicLife, name: 'Iconic', maxAcquisitions: 3, file: 'feat/past-life/iconic-past-lives.json' }],
    [epicLife, { id: epicLife, name: 'Epic', maxAcquisitions: 3, file: 'feat/past-life/epic-past-lives.json' }]
  ])
}

function pointBuy(build: Build, race: Race, iconic?: Class) {
  const { qualifyingReincarnations } = pastLifeProgress(pastLifeCatalog, build.pastLives)
  return startingPointBuy(build, race, iconic, qualifyingReincarnations)
}

describe('starting point buy', () => {
  it.each([
    [false, 0, 'First life', 28, 28],
    [true, 0, 'First life', 32, 28],
    [false, 1, 'Hero', 34, 30],
    [true, 1, 'Hero', 34, 30],
    [false, 2, 'Legend', 36, 32],
    [true, 5, 'Legend', 36, 32]
  ] as const)(
    'uses server unlock %s and %i qualifying lives for %s budgets',
    (unlocked32, count, tier, standard, drowBudget) => {
      const inputs = firstLife()
      inputs.unlocked32 = unlocked32
      const b = { ...newBuild(), creation: inputs }
      expect(startingPointBuy(b, human, undefined, count)).toMatchObject({
        tier,
        budget: standard,
        spent: 0,
        remaining: standard,
        complete: false
      })
      expect(startingPointBuy(b, drow, undefined, count)).toMatchObject({ tier, budget: drowBudget, remaining: drowBudget })
    }
  )

  it.each([0, 1, 2, 3, 4, 5, 6, 8, 10, 13, 16].map((cost, i) => [i + 8, cost]))(
    'charges purchased score %i a cumulative %i points',
    (score, cost) => {
      const b = newBuild()
      b.abilities.Intelligence = score
      b.tomes.Intelligence = 8
      b.levels[3].decisions.push({ kind: 'ability', ability: 'Intelligence' })
      const result = pointBuy(b, drow)
      expect(result.spent).toBe(cost)
      expect(result.rows.find((r) => r.ability === 'Intelligence')).toMatchObject({
        purchased: score,
        modifier: 2,
        score: score + 2
      })
    }
  )

  it('recalculates a saved allocation as complete, over budget, or unfinished without redistributing points', () => {
    const b = { ...newBuild(), creation: firstLife() }
    b.creation.unlocked32 = true
    b.abilities.Constitution = 18
    b.abilities.Intelligence = 18
    expect(pointBuy(b, human)).toMatchObject({ budget: 32, spent: 32, remaining: 0, complete: true })
    const restored = parseBuild(JSON.stringify(b))
    const changed = pointBuy(restored, drow)
    expect(changed).toMatchObject({ budget: 28, spent: 32, remaining: -4, complete: false })
    expect(restored.abilities).toEqual(b.abilities)
    restored.abilities.Intelligence = 14
    expect(pointBuy(restored, drow)).toMatchObject({ remaining: 6, complete: false })
  })

  it.each([
    [[heroicLife], 34],
    [[iconicLife], 34],
    [[heroicLife, iconicLife, epicLife], 34],
    [[heroicLife, heroicLife, iconicLife], 36],
    [[heroicLife, iconicLife, racialRanks[0].id], 36],
    [[racialRanks[0].id], 34],
    [racialRanks.slice(0, 2).map(({ id }) => id), 36],
    [[epicLife, 987654321], 28]
  ] as const)('derives starting point buy from saved past lives %j', (lives, budget) => {
    const b = parseBuild(JSON.stringify({ ...newBuild(), pastLives: lives }))
    expect(pointBuy(b, human).budget).toBe(budget)
  })

  it('allows a server unlock during an Epic-only rebuild', () => {
    const b = { ...newBuild(), creation: firstLife() }
    b.pastLives = [epicLife]
    expect(pointBuy(b, human).budget).toBe(28)
    b.creation.unlocked32 = true
    expect(pointBuy(b, human)).toMatchObject({ tier: 'First life', budget: 32 })
    expect(pointBuy(b, drow).budget).toBe(28)
  })

  it('uses the iconic default and withholds an unverified custom budget only for the locked first life', () => {
    const b = { ...newBuild(), iconicId: darkBargainer.id, creation: firstLife() }
    expect(pointBuy(b, dhampir, darkBargainer).budget).toBe(32)
    b.creation.iconicProfile = 'custom'
    expect(pointBuy(b, dhampir, darkBargainer)).toMatchObject({
      budget: null,
      remaining: null,
      complete: false
    })
    b.creation.unlocked32 = true
    expect(pointBuy(b, dhampir, darkBargainer).budget).toBe(32)
    b.creation.unlocked32 = false
    for (const profile of ['default', 'custom'] as const) {
      b.creation.iconicProfile = profile
      b.pastLives = [heroicLife]
      expect(pointBuy(b, dhampir, darkBargainer).budget).toBe(34)
      b.pastLives.push(heroicLife)
      expect(pointBuy(b, dhampir, darkBargainer).budget).toBe(36)
    }
  })

  it('keeps legacy purchases, derives a budget for recorded past lives, and flags out-of-range scores', () => {
    const b = newBuild()
    b.abilities.Strength = 19
    const saved = parseBuild(
      JSON.stringify({ ...b, creation: undefined, pointBuy: 36, pastLives: [iconicLife, heroicLife] })
    )
    expect(saved.abilities.Strength).toBe(19)
    const result = pointBuy(saved, human)
    expect(result).toMatchObject({ tier: 'Hero', budget: 34, spent: null, complete: false })
    expect(result.invalid.map((r) => r.ability)).toEqual(['Strength'])
    expect(pointBuy({ ...saved, pastLives: [] }, human)).toMatchObject({ tier: 'First life', budget: null })
    const oldSettings = { ...firstLife(), reincarnations: { 'Heroic True': 2, Racial: 0, 'Iconic True': 0, Epic: 0 } }
    const restored = parseBuild(JSON.stringify({ ...b, creation: oldSettings }))
    expect(restored.creation).toEqual(firstLife())
    expect(pointBuy(restored, human).budget).toBe(28)
  })
})

it('applies the Supreme Tome to all six abilities, retains higher tomes and leaves starting point buy unchanged', () => {
  const b = newBuild()
  b.supremeTome = 6
  b.tomes.Intelligence = 8
  b.tomes.Wisdom = 2
  const restored = parseBuild(JSON.stringify(b))
  expect(abilities.map((a) => ownedAbilityTome(restored, a))).toEqual([6, 6, 6, 8, 6, 6])
  expect(pointBuy(restored, human).rows.map((r) => r.score)).toEqual([8, 8, 8, 8, 8, 8])
  restored.supremeTome = 0
  expect(abilities.map((a) => ownedAbilityTome(restored, a))).toEqual([0, 0, 0, 8, 2, 0])
})

it('caps imported tome bonuses and keeps older saves without skill tomes usable', () => {
  const b = { ...newBuild(), supremeTome: 10, tomes: { Intelligence: 9 }, skillTomes: { 1879048601: 7 } }
  expect(parseBuild(JSON.stringify(b))).toMatchObject({
    supremeTome: 8,
    tomes: { Intelligence: 8 },
    skillTomes: { 1879048601: 5 }
  })
  expect(parseBuild(JSON.stringify({ ...b, skillTomes: undefined, supremeTome: undefined }))).toMatchObject({
    supremeTome: 0,
    skillTomes: {}
  })
  expect(() => parseBuild(JSON.stringify({ ...b, skillTomes: { Jump: 4 } }))).toThrow()
})

it('preserves legacy tome totals within the caps and validates named selections on import', () => {
  const legacy = { ...newBuild(), racialAP: 5, universalAP: 2, destinyTomes: 7, inherentFate: 6 }
  expect(pointTomeBonuses(parseBuild(JSON.stringify(legacy)))).toEqual({ racial: 3, universal: 2, destiny: 3, fate: 3 })
  const named: Build = { ...legacy, universalAPTomes: ['Sharn', 'Lamordia', 'Morgrave', 'Demogorgon'], destinyPointTomes: ['Dread'] }
  const restored = parseBuild(JSON.stringify(named))
  expect(restored).toEqual(named)
  expect(pointTomeBonuses(restored)).toEqual({ racial: 3, universal: 4, destiny: 1, fate: 3 })
  expect(() => parseBuild(JSON.stringify({ ...named, destinyPointTomes: ['Dread', 'Dread'] }))).toThrow()
  expect(() => parseBuild(JSON.stringify({ ...named, universalAPTomes: ['Feywild'] }))).toThrow()
})
