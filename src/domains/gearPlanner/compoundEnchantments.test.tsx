// @vitest-environment jsdom
import { MantineProvider } from '@mantine/core'
import { fireEvent, render, within } from '@testing-library/react'
import { assert, expect, it, vi } from 'vitest'
import CandidateEnchantments from './components/CandidateEnchantments'
import { aggregateEffectSummary, collectEquippedEffects, resolveEffectConflicts } from './effects'
import { adaptItemCategory } from './itemCatalog'
import { statValue } from './loadoutComparison'
import { normalizeGearPlannerSources } from './normalize'
import { createEmptyGearPlannerEquipment, filterGearPlannerCandidates, prepareGearPlannerCandidates } from './planner'
import { EquippedEnchantmentList } from './tools/EnchantmentsTool'

const variant = '43a522e73558b37c0527df54'
const bluff = { displayName: 'Skill: Bluff', bonusType: 'Competence', value: 7 }
const categories = adaptItemCategory(
  [
    {
      id: 1879289119,
      name: "Liar's Fingers",
      minimumLevel: 4,
      itemType: 'Hands',
      type: 'Clothing',
      baseStats: { equipSlots: ['Hands'] },
      iconLayers: [],
      effects: [{ effectId: 1879272368, variant }, { effectId: 2 }]
    }
  ],
  [
    {
      id: 1879272368,
      variants: [
        { variant: 'other', displayName: 'Other', enchantments: [{ ...bluff, value: 21 }] },
        {
          variant,
          displayName: 'Improved Deception +7',
          description: 'Only mentions +7 Competence.',
          enchantments: [bluff, { ...bluff, bonusType: 'Enhancement', value: 5 }],
          procs: [
            {
              procChance: 0.1,
              durationSeconds: 4,
              outcomes: [{ displayName: 'Bluffed', value: true }, { type: 'scriptProperty' }]
            }
          ]
        }
      ]
    },
    { id: 2, displayName: 'Bluff +7', enchantments: [bluff] }
  ],
  new Map(),
  new Map()
)
const [item] = normalizeGearPlannerSources(categories, []).items
const sources = collectEquippedEffects({ ...createEmptyGearPlannerEquipment(), Hands: item })

it('resolves the requested variant and stacks only the best bonus per type', () => {
  const summary = aggregateEffectSummary(sources)
  const skill = summary.find((entry) => entry.name === 'Skill: Bluff')
  assert.isDefined(skill)
  expect(skill.groups.map((group) => [group.bonusType, group.effectiveValue, group.entries.length])).toEqual([
    ['competence', 7, 2],
    ['enhancement', 5, 1]
  ])
  expect(skill.total).toBe(12)
  expect(statValue(skill, true).text).toBe('+12')
  expect(summary.filter((entry) => entry.isNumeric)).toEqual([skill])
})

it('matches the parent, proc and child bonus filters', () => {
  const candidates = prepareGearPlannerCandidates([item])
  const find = (search: string, bonusType?: string) =>
    filterGearPlannerCandidates(candidates, {
      search,
      bonusType,
      minimumLevel: 1,
      maximumLevel: 4,
      type: null,
      setName: null,
      exactEffect: search !== 'Bluffed'
    })
  expect(find('Improved Deception +7', 'enhancement')).toHaveLength(1)
  expect(find('Skill: Bluff', 'enhancement')).toHaveLength(1)
  expect(find('Bluffed')).toHaveLength(1)
  expect(find('Skill: Bluff', 'quality')).toHaveLength(0)
})

it('groups both bonuses and the proc in each view and leaves the simple bonus flat', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  const view = render(
    <MantineProvider>
      <CandidateEnchantments item={item} label='Candidate' />
      <EquippedEnchantmentList sources={sources} conflicts={resolveEffectConflicts(sources)} label='Equipped' />
    </MantineProvider>
  )
  for (const name of ['Candidate', 'Equipped']) {
    const section = within(view.getByLabelText(name))
    const parent = section.getByText('Improved Deception +7')
    if (name === 'Candidate') {
      expect(section.getByText('Mixed')).toBeTruthy()
      expect(section.getByText('Varies')).toBeTruthy()
      fireEvent.click(parent)
    }
    const heading = parent.closest('summary') ?? parent
    expect([...(heading.nextElementSibling?.children ?? [])].map((child) => child.textContent)).toEqual([
      'Bluff +7 (Competence)' + (name === 'Equipped' ? 'Redundant (Hands)' : ''),
      'Bluff +5 (Enhancement)',
      '10% chance to inflict Bluffed for 4 seconds'
    ])
    expect(section.getAllByText(/^Skill: Bluff/)).toHaveLength(1)
    expect(section.queryByText('Bluff +7')).toBeNull()
  }
})

it.each([
  ['Insightful Spell Focus Mastery +2', 'Insight', 'Spell Focus Mastery'],
  ['Charisma Skills - Exceptional Bonus +2', 'Exceptional', 'Charisma Skills']
])('shows %s in three columns and expands its matching components', (name, bonus, label) => {
  const compound = { name }
  const enchantments = ['First', 'Second'].map((stat) => ({ name: stat, modifier: 2, bonus, compound }))
  const view = render(
    <CandidateEnchantments item={{ ...item, source: { ...item.source, enchantments } }} query='second' />
  )
  const summary = view.getByText(label).closest('summary')
  assert.isNotNull(summary)
  const details = summary.closest('details')
  expect(view.getByText(bonus).nextElementSibling).toBe(details)
  expect(within(summary).getByText('+2')).toBeTruthy()
  expect(summary.querySelector('mark')?.textContent).toBe(label)
  expect(details?.open).toBe(false)
  fireEvent.click(summary)
  expect(details?.open).toBe(true)
  expect(view.getByText('Second +2 (' + bonus + ')').tagName).toBe('MARK')
  fireEvent.click(summary)
  expect(details?.open).toBe(false)
})
