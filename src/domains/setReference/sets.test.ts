import { expect, it } from 'vitest'
import { referenceSets } from './sets'

it('indexes every tier and groups slot variants under the right same-name set', () => {
  const source = { name: 'Explorer Ring', catalogId: 30, setBonus: [{ id: 2, name: 'Explorer' }] }
  const sets = referenceSets({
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
