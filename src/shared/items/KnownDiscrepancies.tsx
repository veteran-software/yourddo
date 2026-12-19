import { Box, Text } from '@mantine/core'
import EffectList from './EffectList'

interface Props {
  notes?: readonly string[]
  separated?: boolean
}

export default function KnownDiscrepancies({ notes, separated }: Readonly<Props>) {
  if (!notes?.length) return null
  const size = separated ? 'sm' : 'xs'
  return (
    <>
      {separated && <Box component='hr' m={0} />}
      <aside aria-label='Known in-game discrepancies'>
        <details>
          <summary style={{ cursor: 'pointer' }}>
            <Text component='span' size={size} fw={600}>
              Known in-game {notes.length === 1 ? 'discrepancy' : 'discrepancies'}
            </Text>
          </summary>
          <EffectList effects={notes} size={size} />
        </details>
      </aside>
    </>
  )
}
