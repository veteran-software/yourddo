import { Accordion, Badge, Group, SimpleGrid, Stack, Text } from '@mantine/core'
import { useMemo, type ReactNode } from 'react'
import type { EssenceCraftingData } from '../../essenceCrafting/essenceCrafting.types'
import classes from '../../../shared/layout/PlannerWorkspace.module.css'
import { collectRecommendationEffects } from '../augmentRecommendations'
import type { GearPlannerData, GearPlannerItem, GearPlannerSlot } from '../gearPlanner.types'
import { milestoneItemLevel } from '../levelMilestones'
import { loadoutSets } from '../loadoutComparison'
import { withoutMythicRolls } from '../mythicCrafting'
import { gearPlannerItemType } from '../planner'
import { getEffectiveGearPlannerAugmentSlots } from '../reforging'
import type { RegearResult } from '../regear'
import CandidateEnchantments from './CandidateEnchantments'
import CandidateEquipmentDetails from './CandidateEquipmentDetails'
import { TroveOwnership } from './TroveInventory'

export default function RegearLoadout({
  result,
  slots,
  view,
  data,
  essence,
  renderItemArt
}: Readonly<{
  result: RegearResult
  slots: readonly GearPlannerSlot[]
  view: 'list' | 'grid'
  data: GearPlannerData
  essence: EssenceCraftingData
  renderItemArt: (item: GearPlannerItem) => ReactNode
}>) {
  const setup = useMemo(() => withoutMythicRolls(result.setup), [result.setup])
  const effects = useMemo(
    () => Map.groupBy(collectRecommendationEffects(setup, essence, data.reforging), ({ itemId }) => itemId),
    [setup, essence, data.reforging]
  )
  const sets = useMemo(
    () => Map.groupBy(loadoutSets(setup.equipment, setup, data).memberships, ({ itemId }) => itemId),
    [setup, data]
  )
  return (
    <section aria-label='Proposed loadout' data-view={view}>
      <Accordion multiple>
        <SimpleGrid
          type='container'
          cols={view === 'grid' ? { base: 1, '31rem': 2, '47rem': 3, '63rem': 4 } : 1}
          spacing='xs'
          verticalSpacing='xs'
        >
          {slots.map((slot) => {
            const item = setup.equipment[slot]
            const changed = result.changed.includes(slot)
            if (!item) {
              return (
                <div className={classes.gearCard} key={slot}>
                  <Group px='md' py='sm' justify='space-between'>
                    <div>
                      <Text fw={600} size='sm'>
                        {slot}
                      </Text>
                      <Text size='xs' c='dimmed'>
                        Empty
                      </Text>
                    </div>
                    {changed && (
                      <Badge component='span' variant='light' size='xs'>
                        Unequipped
                      </Badge>
                    )}
                  </Group>
                </div>
              )
            }
            const material = setup.essenceCrafting[item.id]?.material
            const sockets = getEffectiveGearPlannerAugmentSlots(item, setup.reforging[item.id], data.reforging)
            const enchantments = Map.groupBy(effects.get(item.id) ?? [], ({ category }) =>
              category === 'equipped-item' || category === 'reforging-tier' ? 'native' : 'added'
            )
            const native = enchantments.get('native')?.map(({ effect }) => effect)
            const added = enchantments.get('added')?.map(({ effect }) => effect)
            const memberships = sets.get(item.id)
            return (
              <Accordion.Item className={classes.gearCard} key={slot} value={slot}>
                <Accordion.Control icon={renderItemArt(item)} px='sm' py='xs'>
                  <Group component='span' gap='xs' justify='space-between'>
                    <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                      <Text component='span' display='block' size='xs' c='dimmed'>
                        {slot}
                      </Text>
                      <Text component='span' display='block' size='sm' fw={600}>
                        {item.source.name}
                      </Text>
                      <Text component='span' display='block' size='xs' c='dimmed'>
                        ML {milestoneItemLevel(setup, item)} · {gearPlannerItemType(item)}
                      </Text>
                    </span>
                    {changed && (
                      <Badge component='span' variant='light' size='xs'>
                        Changed
                      </Badge>
                    )}
                  </Group>
                </Accordion.Control>
                <Accordion.Panel>
                  <Stack gap='xs'>
                    <TroveOwnership name={item} />
                    <CandidateEquipmentDetails item={item} material={material} sockets={sockets} setSources={[]} />
                    {memberships?.length ? (
                      <Text size='xs'>{[...new Set(memberships.map(({ setName }) => setName))].join(' · ')}</Text>
                    ) : null}
                    {Object.entries(setup.slottedAugments[item.id] ?? {}).map(([index, augment]) => (
                      <Text size='xs' key={index}>
                        {sockets[Number(index)]?.name ?? 'Socket ' + String(Number(index) + 1)} · {augment.name}
                      </Text>
                    ))}
                    {native?.length ? (
                      <>
                        <Text size='xs' fw={600}>
                          Native enchantments
                        </Text>
                        <CandidateEnchantments item={{ ...item, source: { ...item.source, enchantments: native } }} />
                      </>
                    ) : null}
                    {added?.length ? (
                      <>
                        <Text size='xs' fw={600}>
                          Added effects
                        </Text>
                        <CandidateEnchantments
                          item={{ ...item, source: { ...item.source, enchantments: added } }}
                          label={item.source.name + ' added effects'}
                        />
                      </>
                    ) : null}
                  </Stack>
                </Accordion.Panel>
              </Accordion.Item>
            )
          })}
        </SimpleGrid>
      </Accordion>
    </section>
  )
}
