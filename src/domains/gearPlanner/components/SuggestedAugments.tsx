import { Stack, Text } from '@mantine/core'
import type { AugmentSelection } from '../augmentRecommendations'

export default function SuggestedAugments({ augments }: Readonly<{ augments: readonly AugmentSelection[] }>) {
  if (!augments.length) return null

  return (
    <Stack gap={3} px='sm' py='xs'>
      <Text size='xs' fw={600}>
        Suggested augments
      </Text>
      {augments.map(({ index, socket, augment, focusGain }) => (
        <Text key={index} size='xs' c='dimmed'>
          {socket.name ?? socket.augmentType} {index + 1} · {augment.name}
          {focusGain && ' · ' + focusGain}
        </Text>
      ))}
    </Stack>
  )
}
