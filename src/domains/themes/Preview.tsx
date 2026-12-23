import { Center, Group, Loader, Text, UnstyledButton } from '@mantine/core'
import { IconPhotoOff, IconZoomIn } from '@tabler/icons-react'
import { useRef, useState } from 'react'
import Lightbox, { type ZoomRef } from 'yet-another-react-lightbox'
import Zoom from 'yet-another-react-lightbox/plugins/zoom'
import 'yet-another-react-lightbox/styles.css'
import { snapshot } from './snapshot'
import styles from './themes.module.css'

export default function Preview({
  name,
  images,
  featured
}: Readonly<{ name: string; images: string[]; featured: boolean }>) {
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  const zoom = useRef<ZoomRef>(null)
  const thumb = snapshot?.images[images[0]]
  const [original, setOriginal] = useState(false)
  const thumbnail = thumb && !original
  const multiple = images.length > 1
  if (!images.length || (!multiple && status === 'failed'))
    return (
      <Center className={styles.placeholder}>
        <IconPhotoOff aria-hidden />
        No preview available
      </Center>
    )
  return (
    <>
      <UnstyledButton
        className={styles.preview}
        onClick={() => {
          setOpen(true)
        }}
        aria-label={`Enlarge ${name} screenshots`}
      >
        {status === 'loading' && <Loader pos='absolute' role='status' aria-label='Loading screenshot' />}
        {status === 'failed' ? (
          <Text>Preview unavailable</Text>
        ) : (
          <img
            src={thumbnail ? thumb + '.webp' : images[0]}
            alt={`${name} interface`}
            loading={featured ? 'eager' : 'lazy'}
            onLoad={() => {
              setStatus('ready')
            }}
            onError={() => {
              if (thumbnail) setOriginal(true)
              else setStatus('failed')
            }}
          />
        )}
        <Group component='span' className={styles.enlarge} gap={6}>
          <IconZoomIn size={18} />
          {multiple ? `View ${String(images.length)} screenshots` : 'Enlarge'}
        </Group>
      </UnstyledButton>
      {open && (
        <Lightbox
          open
          close={() => {
            setOpen(false)
          }}
          slides={images.map((src, i) => ({
            src,
            alt: `${name} screenshot ${String(i + 1)} of ${String(images.length)}`
          }))}
          plugins={[Zoom]}
          styles={{ toolbar: { background: '#10131bee', gap: 4 } }}
          zoom={{ ref: zoom, scrollToZoom: true }}
          carousel={{ finite: true, preload: 0 }}
          labels={{ Lightbox: `${name} screenshots` }}
          render={{
            ...(!multiple && { buttonPrev: () => null, buttonNext: () => null }),
            iconError: () => <span role='alert'>Screenshot unavailable</span>
          }}
          toolbar={{
            buttons: [
              <button key='fit' type='button' className={styles.zoom} onClick={() => zoom.current?.changeZoom(1)}>
                Fit
              </button>,
              <button
                key='actual'
                type='button'
                className={styles.zoom}
                onClick={() => zoom.current?.changeZoom(zoom.current.maxZoom)}
              >
                100%
              </button>,
              'zoom',
              'close'
            ]
          }}
        />
      )}
    </>
  )
}
