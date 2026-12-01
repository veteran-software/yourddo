import { ActionIcon, Badge, Group, Paper, Text, Title } from '@mantine/core'
import { IconMinus, IconPlus } from '@tabler/icons-react'
import type { Build } from './model'
import type { PointBuy } from './pointBuy'
import { BuilderTooltip } from './BuilderTooltip'
import styles from './builder.module.css'

export function StartingAbilities({
  b,
  pointBuy,
  update
}: {
  b: Build
  pointBuy: PointBuy
  update: (patch: Partial<Build>) => void
}) {
  const { tier, budget, spent, remaining, rows, reason, invalid, complete } = pointBuy
  const over = remaining !== null && remaining < 0
  const status = invalid.length ? 'Invalid score' : over ? 'Over budget' : complete ? 'Complete' : 'Draft'
  function adjust(ability: string, change: number) {
    update({ abilities: { ...b.abilities, [ability]: Math.max(8, Math.min(18, b.abilities[ability] + change)) } })
  }
  return (
    <Paper withBorder component='section' aria-label='Starting ability scores' className={styles.panel}>
      <Title order={3} size='h5' className={styles.panelTitle}>
        Starting ability scores
      </Title>
      <div className={styles.panelBody}>
        <Group justify='space-between' gap={4}>
          <Text fw={650} size='sm'>
            {tier ?? 'Build tier unconfirmed'}
          </Text>
          <Badge size='sm' variant='light' color={complete ? 'green' : over || invalid.length ? 'red' : 'gray'}>
            {status}
          </Badge>
        </Group>
        <dl className={styles.pointBudget} aria-label='Ability-point budget'>
          {(
            [
              ['Budget', budget],
              ['Spent', spent],
              ['Remaining', remaining]
            ] as const
          ).map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value ?? '—'}</dd>
            </div>
          ))}
        </dl>
        <table className={styles.buyTable}>
          <thead>
            <tr>
              <th>Ability</th>
              <th>Bought</th>
              <th>Cost</th>
              <th>Race</th>
              <th>Start</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ ability, purchased, modifier, score, cost, increaseCost }) => (
              <tr key={ability}>
                <th scope='row'>
                  <BuilderTooltip label={ability} inline>
                    <abbr aria-label={ability} tabIndex={0}>
                      {ability.slice(0, 3).toUpperCase()}
                    </abbr>
                  </BuilderTooltip>
                </th>
                <td>
                  <div className={styles.buyStep}>
                    <ActionIcon
                      size='xs'
                      variant='subtle'
                      aria-label={'Decrease ' + ability}
                      disabled={purchased <= 8}
                      onClick={() => {
                        adjust(ability, -1)
                      }}
                    >
                      <IconMinus size={13} />
                    </ActionIcon>
                    <span>{purchased}</span>
                    <ActionIcon
                      size='xs'
                      variant='subtle'
                      aria-label={'Increase ' + ability}
                      disabled={
                        purchased >= 18 || (remaining !== null && (increaseCost === null || increaseCost > remaining))
                      }
                      onClick={() => {
                        adjust(ability, 1)
                      }}
                    >
                      <IconPlus size={13} />
                    </ActionIcon>
                  </div>
                </td>
                <td>{cost ?? '—'}</td>
                <td>{modifier > 0 ? '+' + String(modifier) : modifier}</td>
                <td>
                  <strong>{score}</strong>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div aria-live='polite'>
          {reason && (
            <Text size='xs' c='dimmed'>
              {reason}
            </Text>
          )}
          {invalid.length > 0 && (
            <Text size='xs' c='red'>
              Set {invalid.map((r) => r.ability).join(', ')} between 8 and 18 to calculate the cost.
            </Text>
          )}
          {over && (
            <Text size='sm' c='red'>
              Remove {Math.abs(remaining)} {remaining === -1 ? 'point' : 'points'} to fit this budget.
            </Text>
          )}
          {remaining !== null && remaining > 0 && (
            <Text size='xs' c='dimmed'>
              Allocate {remaining} more {remaining === 1 ? 'point' : 'points'} to complete ability selection.
            </Text>
          )}
        </div>
      </div>
    </Paper>
  )
}
