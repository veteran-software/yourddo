import type { ReactNode } from 'react'
import styles from '../../../shared/layout/craftingTools.module.css'
import TierBadges from '../TierBadges'
import { Alert, Stack, Text } from '@mantine/core'
import BonusDetails from '../BonusDetails.tsx'
import KnownDiscrepancies from '../../../shared/items/KnownDiscrepancies'
import EffectList from '../../../shared/items/EffectList.tsx'
import type { LgsActiveAugment, LgsBaseItem, LgsBonusEffect, LgsTierAugment } from '../legendaryGreenSteel.types.ts'

const TierDetails = ({ label, tier }: { label: string; tier: LgsTierAugment | undefined }) => (
  <Stack gap='xs' component='section' className={styles.stage}>
    <h3>{label}</h3>
    {tier ? (
      <>
        <Text fw={600} size='sm'>
          {tier.name}
        </Text>
        <TierBadges tier={tier} />
        <EffectList effects={[...tier.effects, ...tier.details]} empty='No published effects.' />
        <KnownDiscrepancies separated notes={tier.discrepancies} />
      </>
    ) : (
      <Text c='dimmed' size='sm'>
        {label} is incomplete.
      </Text>
    )}
  </Stack>
)

const DetailsTool = ({
  header,
  baseItem,
  tier1,
  tier2,
  tier3,
  bonusEffect,
  weaponResult,
  activeAugment,
  heart
}: {
  header: ReactNode
  baseItem?: LgsBaseItem
  tier1?: LgsTierAugment
  tier2?: LgsTierAugment
  tier3?: LgsTierAugment
  weaponResult?: string
  bonusEffect?: LgsBonusEffect
  heart?: string
  activeAugment?: LgsActiveAugment
}) => (
  <Stack gap='md' p='md'>
    {!baseItem ? (
      <Alert color='blue' title='No base item selected'>
        Select a Legendary Green Steel base item to begin the build.
      </Alert>
    ) : (
      <Stack gap='xs' component='section' className={styles.stage}>
        {header}
        <h3>Base Item</h3>
        <EffectList effects={[...baseItem.effects, ...baseItem.details]} />
        {heart && <Text size='sm'>Cleansed with {heart}</Text>}
        <KnownDiscrepancies separated notes={baseItem.discrepancies} />
      </Stack>
    )}
    <TierDetails label='Tier 1' tier={tier1} />
    <TierDetails label='Tier 2' tier={tier2} />
    <TierDetails label='Tier 3' tier={tier3} />
    <Stack gap='xs' component='section' className={styles.stage}>
      <h3>Bonus Effect</h3>
      {weaponResult && <Text size='sm'>{weaponResult}</Text>}
      {bonusEffect ? (
        <>
          <Text fw={600} size='sm'>
            {bonusEffect.name}
          </Text>
          <BonusDetails key={bonusEffect.name} bonus={bonusEffect} />
        </>
      ) : (
        !weaponResult && (
          <Text c='dimmed' size='sm'>
            No bonus selected for reference.
          </Text>
        )
      )}
    </Stack>
    <Stack gap='xs' component='section' className={styles.stage}>
      <h3>Active Augment</h3>
      {activeAugment ? (
        <>
          <Text fw={600} size='sm'>
            {activeAugment.displayName}
          </Text>
          {activeAugment.spellDetails ? (
            <Text c='dimmed' size='sm'>
              {activeAugment.spellDetails}
            </Text>
          ) : null}
          {activeAugment.description ? (
            <Text size='sm' style={{ whiteSpace: 'pre-line' }}>
              {activeAugment.description}
            </Text>
          ) : null}
          <KnownDiscrepancies separated notes={activeAugment.discrepancies} />
        </>
      ) : (
        <Text c='dimmed' size='sm'>
          Active Augment is incomplete.
        </Text>
      )}
    </Stack>
  </Stack>
)

export default DetailsTool
