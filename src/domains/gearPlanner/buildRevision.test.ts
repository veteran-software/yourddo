import { expect, it } from 'vitest'
import { buildRevisionChanges, buildSnapshot, trackBuildSnapshot } from './buildRevision'
import { collectEquippedEffects } from './effects'
import type { GearPlannerItem } from './gearPlanner.types'
import { createEmptyGearPlannerEquipment } from './planner'
import { resolveGearPlannerSetState } from './sets'
import type { GearPlannerStandardSetDefinition } from './standardSetDefinitions'

it('keeps variant keys internal and hides obsolete item IDs in stored comparisons', () => {
  const revision = { gameVersion: '82.1.0', dataVersion: 1 }
  const equipment = createEmptyGearPlannerEquipment()
  const variants = [[64, 'Sunken Obscurity', 'Main Hand'], [65, 'Legendary Sunken Blasphemy', 'Off Hand']] as const
  const definitions = new Map<number, GearPlannerStandardSetDefinition>()
  for (const [id, name, slot] of variants) {
    equipment[slot] = { slot, id: name, minimumLevel: 1, sourceFile: '', source: { name, setBonus: [{ id, name: 'Balance' }] } }
    definitions.set(id, { name: 'Balance', thresholds: [{ threshold: 2, effects: [], requiredItemId: 123, requiredItemName: 'Planar Focus' }] })
  }
  const snapshot = buildSnapshot(revision, { equipment, slottedAugments: {} }, [], {
    Character: resolveGearPlannerSetState(equipment, {}, definitions)
  })
  const singleEquipment = { ...equipment, 'Off Hand': null }
  const single = buildSnapshot(revision, { equipment: singleEquipment, slottedAugments: {} }, [], {
    Character: resolveGearPlannerSetState(singleEquipment, {}, definitions)
  })
  const legacySingle = { ...single, sections: { ...single.sections, 'Set tiers': [
    ['Balance', single.sections['Set tiers'][0][1]]
  ] as typeof single.sections['Set tiers'] } }
  expect(buildRevisionChanges(legacySingle, single, 'Set tiers')).toEqual([])
  for (const original of [single, legacySingle]) {
    expect(buildRevisionChanges(original, snapshot, 'Set tiers').map(row => [row.label, row.direction]))
      .toEqual([['Balance (Legendary Sunken Blasphemy)', 'gain']])
    expect(buildRevisionChanges(snapshot, original, 'Set tiers').map(row => [row.label, row.direction]))
      .toEqual([['Balance (Legendary Sunken Blasphemy)', 'loss']])
  }
  const older = { ...snapshot, sections: { ...snapshot.sections, 'Set tiers': [
    ['Balance #64', { text: '2-piece · Inactive ·  · Requires item #123' }]
  ] as typeof snapshot.sections['Set tiers'] } }
  const changes = buildRevisionChanges(older, snapshot, 'Set tiers')
  expect(changes.map(row => row.label)).toEqual(variants.map(([, name]) => 'Balance (' + name + ')'))
  for (const row of changes) {
    expect(row.after).toContain('Requires Planar Focus')
    expect(row.before).not.toContain('#123')
  }
})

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
