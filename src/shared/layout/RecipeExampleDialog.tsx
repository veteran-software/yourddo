import { Button, Modal, Stack, Title } from '@mantine/core'
import { useDisclosure } from '@mantine/hooks'
import type { ReactNode } from 'react'

export default function RecipeExampleDialog({ heading, children }: Readonly<{ heading: string; children: ReactNode }>) {
  const [opened, { open, close }] = useDisclosure(false)

  return (
    <>
      <Button size='compact-sm' variant='light' aria-haspopup='dialog' onClick={open}>
        Recipe example
      </Button>
      <Modal
        opened={opened}
        onClose={close}
        title='Recipe example'
        closeButtonProps={{ 'aria-label': 'Close recipe example' }}
        keepMounted
        keepMountedMode='display-none'
        withinPortal={typeof document !== 'undefined'}
        centered
        size='lg'
      >
        <Stack gap='md'>
          <Title order={2} size='h4'>
            {heading}
          </Title>
          {children}
        </Stack>
      </Modal>
    </>
  )
}
