import { expect, it } from 'vitest'
import { buildRevisionChanges, buildSnapshot, trackBuildSnapshot } from './buildRevision'
import { collectEquippedEffects } from './effects'
import type { GearPlannerItem } from './gearPlanner.types'
import { createEmptyGearPlannerEquipment } from './planner'
import { resolveGearPlannerSetState } from './sets'
import type { GearPlannerStandardSetDefinition } from './standardSetDefinitions'

it('reports per-source and stacked stat changes across data revisions and preserves the comparison after edits', () => {
  const snapshot = (dataVersion: number, jump: number, swim: number, threshold: number) => {
    const helm: GearPlannerItem = {
      id: 'head:test',
      slot: 'Head',
      minimumLevel: 5,
      sourceFile: 'items',
      source: {
        name: 'Testing Helmet',
        enchantments: [{ name: 'Jump', modifier: jump, bonus: 'Enhancement' }],
        augments: [{ augmentType: 'Colorless' }],
        setBonus: [{ name: 'Testing Set' }]
      }
    }
    const equipment = { ...createEmptyGearPlannerEquipment(), Head: helm }
    const slottedAugments = {
      [helm.id]: {
        0: {
          name: 'Test Diamond',
          augmentType: 'Colorless',
          minLevel: 1,
          effectsAdded: [{ name: 'Swim', modifier: swim, bonus: 'Enhancement' }],
          source: {}
        }
      }
    }
    const definitions = new Map<string, GearPlannerStandardSetDefinition>([
      [
        'Testing Set',
        { name: 'Testing Set', thresholds: [{ threshold, effects: [{ name: 'Dodge', modifier: '2%' }] }] }
      ]
    ])
    const sets = resolveGearPlannerSetState(equipment, slottedAugments, definitions)
    return buildSnapshot(
      { gameVersion: '82.1.0', dataVersion },
      { equipment, slottedAugments },
      collectEquippedEffects(equipment, slottedAugments),
      { Character: sets }
    )
  }

  const baseline = snapshot(1, 5, 2, 1)
  const current = snapshot(2, 8, 3, 2)
  const edited = snapshot(2, 10, 3, 2)
  const history = trackBuildSnapshot(trackBuildSnapshot(trackBuildSnapshot(undefined, baseline), current), edited)
  expect(history.comparison).toEqual({ before: baseline, after: current })
  expect(history.latest).toBe(edited)
  expect(buildRevisionChanges(baseline, current, 'Stats').map(({ label, delta }) => [label, delta])).toEqual([
    ['Dodge', '-2%'],
    ['Jump', '+3'],
    ['Swim', '+1']
  ])
  expect(buildRevisionChanges(baseline, current, 'Equipment')[0].after).toContain('Jump 8')
  expect(buildRevisionChanges(baseline, current, 'Augments')[0].after).toContain('Swim 3')
  expect(buildRevisionChanges(baseline, current, 'Set tiers')[0].after).toContain('2-piece · Inactive')
})
