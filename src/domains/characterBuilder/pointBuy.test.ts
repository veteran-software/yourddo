import { describe, expect, it } from 'vitest'
import type { Class, Race } from './catalog'
import { abilities, firstLife, newBuild, ownedAbilityTome, parseBuild } from './model'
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
      inputs.reincarnations.Racial = count
      const b = { ...newBuild(), creation: inputs }
      expect(startingPointBuy(b, human, undefined)).toMatchObject({
        tier,
        budget: standard,
        spent: 0,
        remaining: standard,
        complete: false
      })
      expect(startingPointBuy(b, drow, undefined)).toMatchObject({ tier, budget: drowBudget, remaining: drowBudget })
    }
  )

  it.each([0, 1, 2, 3, 4, 5, 6, 8, 10, 13, 16].map((cost, i) => [i + 8, cost]))(
    'charges purchased score %i a cumulative %i points',
    (score, cost) => {
      const b = newBuild()
      b.abilities.Intelligence = score
      b.tomes.Intelligence = 8
      b.levels[3].decisions.push({ kind: 'ability', ability: 'Intelligence' })
      const result = startingPointBuy(b, drow, undefined)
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
    expect(startingPointBuy(b, human, undefined)).toMatchObject({ budget: 32, spent: 32, remaining: 0, complete: true })
    const restored = parseBuild(JSON.stringify(b))
    const changed = startingPointBuy(restored, drow, undefined)
    expect(changed).toMatchObject({ budget: 28, spent: 32, remaining: -4, complete: false })
    expect(restored.abilities).toEqual(b.abilities)
    restored.abilities.Intelligence = 14
    expect(startingPointBuy(restored, drow, undefined)).toMatchObject({ remaining: 6, complete: false })
  })

  it('counts one Iconic True event with two awarded feats, and Epic leaves Hero unchanged', () => {
    const b = { ...newBuild(), creation: firstLife(), pastLives: [1879198558, 1879103414] }
    b.creation.reincarnations['Iconic True'] = 1
    expect(startingPointBuy(b, human, undefined)).toMatchObject({ tier: 'Hero', budget: 34 })
    b.creation.reincarnations.Epic = 4
    expect(startingPointBuy(parseBuild(JSON.stringify(b)), human, undefined)).toMatchObject({
      tier: 'Hero',
      budget: 34
    })
    b.creation.reincarnations['Heroic True'] = 1
    expect(startingPointBuy(b, human, undefined)).toMatchObject({ tier: 'Legend', budget: 36 })
  })

  it('allows a server unlock during an Epic-only rebuild', () => {
    const b = { ...newBuild(), creation: firstLife() }
    b.creation.reincarnations.Epic = 1
    expect(startingPointBuy(b, human, undefined).budget).toBe(28)
    b.creation.unlocked32 = true
    expect(startingPointBuy(b, human, undefined)).toMatchObject({ tier: 'First life', budget: 32 })
    expect(startingPointBuy(b, drow, undefined).budget).toBe(28)
  })

  it('uses the iconic default and withholds an unverified custom budget only for the locked first life', () => {
    const b = { ...newBuild(), iconicId: darkBargainer.id, creation: firstLife() }
    expect(startingPointBuy(b, dhampir, darkBargainer).budget).toBe(32)
    b.creation.iconicProfile = 'custom'
    expect(startingPointBuy(b, dhampir, darkBargainer)).toMatchObject({
      budget: null,
      remaining: null,
      complete: false
    })
    b.creation.unlocked32 = true
    expect(startingPointBuy(b, dhampir, darkBargainer).budget).toBe(32)
    b.creation.unlocked32 = false
    for (const profile of ['default', 'custom'] as const) {
      b.creation.iconicProfile = profile
      b.creation.reincarnations['Heroic True'] = 1
      expect(startingPointBuy(b, dhampir, darkBargainer).budget).toBe(34)
      b.creation.reincarnations['Heroic True'] = 2
      expect(startingPointBuy(b, dhampir, darkBargainer).budget).toBe(36)
    }
  })

  it('keeps legacy purchases, asks for missing history, and flags out-of-range scores', () => {
    const b = newBuild()
    b.abilities.Strength = 19
    const saved = parseBuild(
      JSON.stringify({ ...b, creation: undefined, pointBuy: 36, pastLives: [1879198558, 1879103414] })
    )
    expect(saved.abilities.Strength).toBe(19)
    const result = startingPointBuy(saved, human, undefined)
    expect(result).toMatchObject({ tier: null, budget: null, spent: null, complete: false })
    expect(result.invalid.map((r) => r.ability)).toEqual(['Strength'])
    expect(() =>
      parseBuild(JSON.stringify({ ...b, creation: { ...firstLife(), reincarnations: { Epic: -1 } } }))
    ).toThrow()
  })
})

it('applies the Supreme Tome to all six abilities, retains higher tomes and leaves starting point buy unchanged', () => {
  const b = newBuild()
  b.supremeTome = 6
  b.tomes.Intelligence = 8
  b.tomes.Wisdom = 2
  const restored = parseBuild(JSON.stringify(b))
  expect(abilities.map((a) => ownedAbilityTome(restored, a))).toEqual([6, 6, 6, 8, 6, 6])
  expect(startingPointBuy(restored, human, undefined).rows.map((r) => r.score)).toEqual([8, 8, 8, 8, 8, 8])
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
