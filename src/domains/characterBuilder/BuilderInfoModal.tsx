import { Modal } from '@mantine/core'
import type { ReactNode } from 'react'
import styles from './builder.module.css'

interface Props {
  title?: string
  context: string
  art: ReactNode
  close: () => void
  closeLabel: string
  size?: 'sm' | 'md'
  children: ReactNode
}

export function BuilderInfoModal({ title, context, art, close, closeLabel, size = 'md', children }: Readonly<Props>) {
  return (
    <Modal.Root opened={Boolean(title)} onClose={close} centered size={size}>
      <Modal.Overlay />
      <Modal.Content className={styles.infoDialog}>
        <Modal.Header className={styles.infoHeader}>
          <span className={styles.infoArt} aria-hidden='true'>
            {art}
          </span>
          <div className={styles.infoHeading}>
            <span className={styles.infoContext}>{context}</span>
            <Modal.Title className={styles.infoTitle}>{title}</Modal.Title>
          </div>
          <Modal.CloseButton
            aria-label={closeLabel}
            data-autofocus
            data-mantine-stop-propagation='true'
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.stopPropagation()
                close()
              }
            }}
          />
        </Modal.Header>
        <Modal.Body className={styles.infoBody}>{children}</Modal.Body>
      </Modal.Content>
    </Modal.Root>
  )
}
