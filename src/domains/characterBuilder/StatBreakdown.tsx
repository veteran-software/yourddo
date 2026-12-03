import { keyedEntries } from '../../shared/ui/keyedEntries'
import { Text } from '@mantine/core'
import { IconSum } from '@tabler/icons-react'
import type { ReactNode } from 'react'
import { BuilderInfoModal } from './BuilderInfoModal'
import styles from './builder.module.css'

interface Props {
  title?: string
  close: () => void
  closeLabel: string
  totalLabel: string
  total: number | string
  rows: { name: string; detail?: string; amount?: string | number }[]
  empty: string
  children?: ReactNode
}

export function StatBreakdown({ title, close, closeLabel, totalLabel, total, rows, empty, children }: Readonly<Props>) {
  return (
    <BuilderInfoModal
      title={title}
      close={close}
      closeLabel={closeLabel}
      size='sm'
      context='Character sheet'
      art={<IconSum size={24} />}
    >
      <div className={styles.statSummary}>
        <span className={styles.statSummaryLabel}>{totalLabel}</span>
        <strong>{total}</strong>
      </div>
      {rows.length ? (
        <>
          <h3 className={styles.statSourcesHeading}>Sources</h3>
          <dl className={styles.statSources}>
            {keyedEntries(rows).map(({ value: { name, detail, amount }, key }) => (
              <div key={key}>
                <dt>
                  <span>{name}</span>
                  {detail && <small>{detail}</small>}
                </dt>
                <dd data-penalty={String(amount).startsWith('-') || undefined}>
                  {Number.parseFloat(String(amount)) > 0 && !String(amount).startsWith('+') ? '+' : ''}
                  {amount}
                </dd>
              </div>
            ))}
          </dl>
        </>
      ) : (
        <Text size='sm' c='dimmed' mt='md'>
          {empty}
        </Text>
      )}
      {children}
    </BuilderInfoModal>
  )
}
