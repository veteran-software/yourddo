import { emptyGearCraftingData } from '../gearPlanner/crafting'
import { emptyGearPlannerReforgingData } from '../gearPlanner/reforging'
import { expect, it } from 'vitest'
import { referenceSets } from './sets'

it('indexes every tier and groups slot variants under the right same-name set', () => {
  const source = { name: 'Explorer Ring', catalogId: 30, setBonus: [{ id: 2, name: 'Explorer' }] }
  const sets = referenceSets({
    crafting: emptyGearCraftingData,
    reforging: emptyGearPlannerReforgingData,
    standardSets: new Map([
      [1, { name: 'Explorer', thresholds: [{ threshold: 5, effects: [{ name: 'Strength' }] }] }],
      [
        2,
        {
          name: 'Explorer',
          thresholds: [
            { threshold: 5, effects: [{ name: 'Dodge' }] },
            { threshold: 3, effects: [{ name: 'Fortification', modifier: '15%' }] }
          ]
        }
      ]
    ]),
    items: [
      { id: '1', slot: 'First Finger', sourceFile: '', minimumLevel: 3, source },
      { id: '2', slot: 'Second Finger', sourceFile: '', minimumLevel: 3, source }
    ],
    augments: [],
    filigrees: [],
    filigreeSetDefinitions: []
  })
  const result = sets.find((set) => set.search.includes('fortification 15%'))
  expect(result?.thresholds.map((tier) => tier.threshold)).toEqual([3, 5])
  expect(result?.members).toEqual([
    { name: 'Explorer Ring', level: 3, sources: new Set(['First Finger', 'Second Finger']) }
  ])
  expect(sets.find((set) => set.key === 'gear:1')?.members).toEqual([])
})

it('labels rolled and reforged memberships and excludes an ineligible same-name keeper', () => {
  const name = 'Legendary Divine Blessing'
  const host = {
    id: 'host',
    slot: 'Head' as const,
    minimumLevel: 8,
    sourceFile: '',
    source: { name: 'Test Helm', catalogId: 1 }
  }
  const sets = referenceSets({
    crafting: emptyGearCraftingData,
    reforging: {
      ...emptyGearPlannerReforgingData,
      recipesByItemName: new Map([
        [
          'Test Helm',
          [
            {
              itemName: 'Test Helm',
              stage: 'nearly-finished',
              kind: 'toggle',
              choices: [],
              native: {
                keeperId: 1,
                base: [],
                options: [{ name: 'Upgrade', added: [{ id: 7, setName: name, effects: [] }], removeIds: [] }]
              }
            }
          ]
        ]
      ])
    },
    standardSets: new Map([[name, { name, thresholds: [] }]]),
    items: [
      host,
      { ...host, id: 'other', minimumLevel: 10, source: { ...host.source, catalogId: 2 } },
      { ...host, id: 'gem', slot: 'Trinket', source: { name: 'Legendary Gem of Many Facets', setBonus: [{ name }] } }
    ],
    augments: [],
    filigrees: [],
    filigreeSetDefinitions: []
  })
  expect(sets[0].members).toHaveLength(2)
  expect([...sets[0].members[0].sources]).toEqual([expect.stringContaining('Trinket · Random set')])
  expect(sets[0].members[1]).toEqual({ name: 'Test Helm', level: 8, sources: new Set(['Head · Nearly Finished']) })
})
