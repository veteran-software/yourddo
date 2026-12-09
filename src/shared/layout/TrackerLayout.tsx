import { Box, Button, Container, Modal, Paper, Stack } from '@mantine/core'
import { IconListCheck } from '@tabler/icons-react'
import { useState, type ReactNode } from 'react'
import WorkspaceHeader from './WorkspaceHeader'
import styles from './workspace.module.css'

interface TrackerLayoutProps {
  title: string
  description?: ReactNode
  summary?: ReactNode
  controls?: ReactNode
  actions?: ReactNode
  guide?: ReactNode
  children: ReactNode
}

const TrackerLayout = ({ title, description, summary, controls, actions, guide, children }: TrackerLayoutProps) => {
  const [helpOpen, setHelpOpen] = useState(false)
  return (
    <Container size='xl' px='md' py='lg'>
      <Stack gap='md'>
        <WorkspaceHeader
          icon={IconListCheck}
          title={title}
          description={description}
          actions={
            guide === undefined ? (
              actions
            ) : (
              <>
                <Button
                  size='compact-sm'
                  variant='light'
                  aria-haspopup='dialog'
                  onClick={() => {
                    setHelpOpen(true)
                  }}
                >
                  Help
                </Button>
                {actions}
              </>
            )
          }
        />
        {(summary !== undefined || controls !== undefined) && (
          <div className={styles.trackerTools}>
            {summary !== undefined && <Paper className={styles.summary}>{summary}</Paper>}
            {controls !== undefined && <Box>{controls}</Box>}
          </div>
        )}
        <Box w='100%' miw={0}>
          {children}
        </Box>
      </Stack>
      {guide !== undefined && (
        <Modal
          opened={helpOpen}
          onClose={() => {
            setHelpOpen(false)
          }}
          title={title + ' help'}
          closeButtonProps={{ 'aria-label': 'Close help' }}
          keepMounted
          keepMountedMode='display-none'
          withinPortal={typeof document !== 'undefined'}
          centered
        >
          {guide}
        </Modal>
      )}
    </Container>
  )
}

export default TrackerLayout
