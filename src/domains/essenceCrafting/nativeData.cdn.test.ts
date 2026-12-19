import LZString from 'lz-string'
import { expect, it, vi } from 'vitest'
import { loadEssenceCraftingData } from './data'
import {
  plannedEffects,
  describeEssenceEffectTrait,
  essenceEffectDisplayName,
  resolveEnhancementEffects
} from './enhancementEffects'
import { decodeEssenceCraftingPermalink } from './permalink'
import { getAvailableEnhancementChoices } from './enhancementEligibility'
import { calculatePlanMaterials } from './materialCalculations'
import { hydrateEssencePlan } from './plannerTransitions'
import { getRemovedShardSelections } from './plannerStorage'
import { collectEquippedEffects } from '../gearPlanner/effects'
import {
  createGearPlannerEssenceCraftingConfiguration,
  getEssenceCraftedGearPlannerItems,
  resolveGearPlannerEssenceAffixes
} from '../gearPlanner/essenceCrafting'
import { gearPlannerSlots } from '../gearPlanner/gearPlanner.types'
import { createEmptyGearPlannerEquipment } from '../gearPlanner/planner'

it.runIf(import.meta.env.VITE_GEAR_PLANNER_CDN === '1')(
  'loads the live native shards and restores a saved plan',
  async () => {
    const requested: string[] = []
    const nativeFetch = globalThis.fetch
    vi.stubGlobal('fetch', (input: string | URL | Request, init?: RequestInit) => {
      const requestedUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const url = requestedUrl.replace('/data-cdn/', 'https://cdn.yourddo.com/')
      requested.push(url)
      return nativeFetch(url, init)
    })
    try {
      const data = await loadEssenceCraftingData()
      expect(requested.some((url) => url.endsWith('/essence/essenceCrafting.v2.json'))).toBe(true)
      expect(requested.some((url) => url.includes('/essence-crafting/'))).toBe(false)
      expect(data.enhancements).toHaveLength(368)
      expect(data.augments.length).toBeGreaterThan(800)
      expect(data.augments).toHaveLength(data.indexes.augmentById.size)
      expect(data.indexes.augmentById.get('augment-4a8d5bc634a20e0c')).toMatchObject({
        displayName: 'Sapphire of Good Luck +1',
        minimumItemLevel: 12
      })
      expect(requested.some((url) => url.endsWith('/essence/id-crosswalk.json'))).toBe(false)
      const oldSapphireLink = LZString.compressToEncodedURIComponent(
        JSON.stringify({
          v: 3,
          ml: 12,
          a: [4],
          c: [],
          i: [[4, 0, 0, 0, 0, 0, [[2, 899, 0, []]]]]
        })
      )
      expect(await decodeEssenceCraftingPermalink(data, oldSapphireLink)).toMatchObject({
        ok: true,
        plan: { itemsBySlotId: { armor: { augmentSlots: [{ augmentId: 'augment-4a8d5bc634a20e0c' }] } } }
      })
      expect(requested.some((url) => url.endsWith('/essence/id-crosswalk.json'))).toBe(true)
      for (const [name, value] of [
        ['Spell Penetration', 5],
        ['Insightful Spell Penetration', 3],
        ['Vampirism', 2]
      ] as const) {
        const shard = data.enhancements.find(({ displayName }) => displayName === name)
        if (!shard) throw new Error('Missing ' + name)
        expect(resolveEnhancementEffects(data, shard.id, 13).effects[0].modifier).toMatchObject({
          status: 'resolved',
          value
        })
      }
      expect(data.recipes).toHaveLength(808)
      const acidId = 'enhancement-aa015129bd857543'
      expect(data.indexes.enhancementById.get(acidId)?.effects[0].displayName).toBe('Elemental Resistance: Acid')
      expect(getAvailableEnhancementChoices(data, 'helmet', 'extra', 9).some(({ id }) => id === acidId)).toBe(false)
      expect(getAvailableEnhancementChoices(data, 'helmet', 'extra', 10).some(({ id }) => id === acidId)).toBe(true)
      const plan = hydrateEssencePlan(data, {
        masterMinimumLevel: 9,
        activeSlotIds: ['helmet'],
        itemsBySlotId: { helmet: { extraEnhancementId: acidId, hasCannithMark: true } }
      })
      expect(plan.itemsBySlotId.helmet).toMatchObject({ extraEnhancementId: acidId, minimumLevelOverride: 10 })
      const combustion = data.enhancements.find(({ displayName }) => displayName === 'Combustion')
      if (!combustion) throw new Error('Missing Combustion shard')
      const runeArm = hydrateEssencePlan(data, {
        masterMinimumLevel: 10,
        activeSlotIds: ['rune-arm'],
        itemsBySlotId: { 'rune-arm': { suffixEnhancementId: combustion.id } }
      })
      expect(calculatePlanMaterials(data, runeArm, 'bound').items[0].steps[1].status).toBe('resolved')
      expect(calculatePlanMaterials(data, runeArm, 'unbound').items[0].steps[1]).toMatchObject({
        status: 'unavailable',
        reason: { placementUnavailable: true }
      })
      const shardId = (name: string) => {
        const shard = data.enhancements.find(({ displayName }) => displayName === name)
        if (!shard) throw new Error('Missing ' + name)
        return shard.id
      }
      const weaponEffects = (name: string, traits: import('./itemTraits').ItemTraits) =>
        plannedEffects(data, shardId(name), 20, 'suffix', 'main-hand', traits)
      expect(weaponEffects('Keen/Impact', { baseTrait: 'bludgeoning-damage' }).map((e) => e.trait?.effect)).toEqual([
        'Impact'
      ])
      expect(weaponEffects('Keen/Impact', { baseTrait: 'other-damage' }).map((e) => e.trait?.effect)).toEqual(['Keen'])
      expect(weaponEffects('Doubleshot', { form: 'melee-weapon' })).toHaveLength(0)
      expect(weaponEffects('Doubleshot', { form: 'ranged-weapon' })).toHaveLength(1)
      expect(
        plannedEffects(data, shardId('Fletching'), 20, 'prefix', 'gloves', undefined, 'melee-weapon')
      ).toHaveLength(0)
      expect(
        plannedEffects(data, shardId('Twilight'), 1, 'prefix', 'armor', { baseTrait: 'no-arcane-spell-failure' })
      ).toHaveLength(0)
      expect(
        plannedEffects(data, shardId('Twilight'), 1, 'prefix', 'armor', { baseTrait: 'arcane-spell-failure' })
      ).toHaveLength(1)
      const keenImpact = resolveEnhancementEffects(data, shardId('Keen/Impact'), 20).effects
      expect(keenImpact.map(essenceEffectDisplayName)).toEqual([
        'Keen (Critical Threat Range)',
        'Impact (Critical Threat Range)'
      ])
      expect(keenImpact.map(({ trait }) => describeEssenceEffectTrait(trait))).toEqual([
        'Excludes bludgeoning damage',
        'Requires bludgeoning damage'
      ])
      const [melee, ranged] = getEssenceCraftedGearPlannerItems(gearPlannerSlots.mainHand, 20)
      const [gloves] = getEssenceCraftedGearPlannerItems(gearPlannerSlots.hands, 20)
      const [armor] = getEssenceCraftedGearPlannerItems(gearPlannerSlots.armor, 20)
      const configuration = createGearPlannerEssenceCraftingConfiguration(data, 20)
      const essenceCrafting = {
        [gloves.id]: { ...configuration, prefixId: shardId('Fletching') },
        [melee.id]: { ...configuration, suffixId: shardId('Doubleshot') }
      }
      const names = (weapon: typeof melee) =>
        collectEquippedEffects(
          { ...createEmptyGearPlannerEquipment(), 'Main Hand': weapon, Hands: gloves },
          {},
          {},
          {},
          { essenceData: data, essenceCrafting }
        ).map(({ effect }) => effect.name)
      expect(names(melee)).toEqual([])
      expect(names(ranged)).toEqual(['Ranged Attack Speed', 'Doubleshot'])
      const shatter = { ...configuration, suffixId: shardId('Shatter') }
      expect(resolveGearPlannerEssenceAffixes(data, ranged, shatter, null)[0].effects).toEqual([])
      expect(resolveGearPlannerEssenceAffixes(data, melee, shatter, null)[0].effects.map(({ name }) => name)).toEqual([
        'Tactical DC: Sunder',
        'Tactical DC: Improved Sunder'
      ])
      const keen = { ...configuration, suffixId: shardId('Keen/Impact') }
      expect(resolveGearPlannerEssenceAffixes(data, melee, keen, null)[0].effects).toEqual([])
      expect(
        resolveGearPlannerEssenceAffixes(data, melee, { ...keen, baseTrait: 'bludgeoning-damage' }, null)[0].effects
      ).toEqual([expect.objectContaining({ name: 'Critical Threat Range', notes: 'Impact' })])
      expect(
        resolveGearPlannerEssenceAffixes(data, melee, { ...keen, baseTrait: 'other-damage' }, null)[0].effects
      ).toEqual([expect.objectContaining({ name: 'Critical Threat Range', notes: 'Keen' })])
      const twilight = { ...configuration, prefixId: shardId('Twilight') }
      expect(
        resolveGearPlannerEssenceAffixes(data, armor, { ...twilight, baseTrait: 'no-arcane-spell-failure' }, null)[0]
          .effects
      ).toEqual([])
      expect(
        resolveGearPlannerEssenceAffixes(data, armor, { ...twilight, baseTrait: 'arcane-spell-failure' }, null)[0]
          .effects
      ).toEqual([expect.objectContaining({ name: 'Twilight' })])
      const savedItem = (name: string) => ({
        prefixEnhancementId: shardId(name),
        suffixEnhancementId: null,
        extraEnhancementId: null,
        hasCannithMark: false,
        minimumLevelOverride: null,
        augmentSlots: []
      })
      const source = {
        masterMinimumLevel: 20,
        activeSlotIds: ['orb', 'shield'],
        itemsBySlotId: {
          orb: savedItem('Convalescent'),
          shield: savedItem('Anchored')
        }
      }
      const restored = hydrateEssencePlan(data, source)
      expect(restored.itemsBySlotId.orb?.prefixEnhancementId).toBeNull()
      expect(restored.itemsBySlotId.shield?.prefixEnhancementId).toBeNull()
      expect(getRemovedShardSelections(data, source, restored)).toEqual([
        'Orb prefix · Convalescent',
        'Shield prefix · Anchored'
      ])
    } finally {
      vi.unstubAllGlobals()
    }
  }
)
