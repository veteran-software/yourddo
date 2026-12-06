import { keyedEntries } from '../../../shared/ui/keyedEntries'
import { useEffect, useRef, useState } from 'react'
import {
  Alert,
  Anchor,
  Badge,
  Button,
  Checkbox,
  Group,
  List,
  Modal,
  NativeSelect,
  Paper,
  Stack,
  Text
} from '@mantine/core'
import { IconUserPlus } from '@tabler/icons-react'
import { savedCharacters } from '../../characterBuilder/library'
import { lastPlannedLevel, type Build } from '../../characterBuilder/model'
import type { ImportedCharacter } from '../importedCharacter'

interface Props {
  snapshot?: ImportedCharacter
  aliases?: ReadonlyMap<string, string>
  onChange: (snapshot?: ImportedCharacter) => void
}

function importLevel(build: Build) {
  return Math.max(build.iconicId === null ? 0 : 1, lastPlannedLevel(build))
}

export default function CharacterImportPanel({ snapshot, aliases, onChange }: Readonly<Props>) {
  const [opened, setOpened] = useState(false)
  const [choices, setChoices] = useState<ReturnType<typeof savedCharacters>>([])
  const [id, setId] = useState(0)
  const [level, setLevel] = useState(1)
  const [blocking, setBlocking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const request = useRef(0)
  useEffect(
    () => () => {
      request.current++
    },
    []
  )
  const selected = choices.find((c) => c.id === id)
  const max = selected ? importLevel(selected.build) : 0

  function matchesSnapshot(character: (typeof choices)[number]) {
    return character.id === snapshot?.sourceId && character.generation === snapshot.sourceGeneration
  }

  function open() {
    setError('')
    setOpened(true)
    try {
      const characters = savedCharacters().filter(
        (c) => c.build.iconicId !== null || c.build.levels.some((l) => l.classId !== null)
      )
      const previous = characters.find(matchesSnapshot)
      const initial = previous ?? (snapshot ? undefined : characters[0])
      setChoices(characters)
      setId(initial?.id ?? 0)
      setBlocking((previous && snapshot?.core?.blocking) ?? initial?.build.activelyBlocking ?? false)
      const last = initial ? importLevel(initial.build) : 1
      setLevel(previous && snapshot ? Math.min(snapshot.level, last) : last)
    } catch {
      setChoices([])
      setError('The saved character library could not be read in this browser.')
    }
  }
  function close() {
    request.current++
    setBusy(false)
    setOpened(false)
  }
  async function apply() {
    if (!selected || busy) return
    const token = ++request.current
    setBusy(true)
    setError('')
    try {
      const { importSavedCharacter } = await import('../characterImport')
      const next = await importSavedCharacter(id, { ...selected.build, activelyBlocking: blocking }, level, aliases)
      if (request.current !== token) return
      onChange({ ...next, sourceGeneration: selected.generation })
      close()
    } catch (cause) {
      if (request.current === token) {
        setError(
          cause instanceof RangeError ? cause.message : 'Could not calculate this character. Check that a class is trained at this level and that the game data is available, then retry.'
        )
        setBusy(false)
      }
    }
  }
  return (
    <Paper withBorder p='sm' component='section' aria-label='Imported character'>
      <Stack gap='xs'>
        <Group justify='space-between' gap='xs'>
          <Text fw={600} size='sm'>
            Character build
          </Text>
          {snapshot && <Badge variant='light'>
            {snapshot.trainedLevel === undefined ? 'Through level ' + String(snapshot.level) : 'Level ' + String(snapshot.trainedLevel)}
          </Badge>}
        </Group>
        {snapshot ? (
          <>
            <div>
              <Text fw={600}>{snapshot.name}</Text>
              <Text size='xs' c='dimmed'>
                {snapshot.classes}
                {snapshot.trainedLevel !== undefined && snapshot.trainedLevel < snapshot.level &&
                  ' · Planned through level ' + String(snapshot.level)}
              </Text>
            </div>
            <Text size='xs' c='dimmed'>
              {snapshot.core
                ? 'View combined totals and their sources in Enchantments.'
                : 'Refresh this build to include class spell points, Ki and armor calculations.'}
            </Text>
            {snapshot.skipped > 0 && (
              <Alert
                color='orange'
                variant='light'
                role='region'
                title={String(snapshot.skipped) + (snapshot.skipped === 1 ? ' validation issue' : ' validation issues')}
              >
                {snapshot.issues ? (
                  <List size='sm' spacing='xs'>
                    {keyedEntries(snapshot.issues).map(({ value: issue, key }) => (
                      <List.Item key={key}>
                        <Text component='span' fw={600}>
                          Level {issue.level}
                          {issue.selection && ' · ' + issue.selection}
                        </Text>
                        <Text size='sm'>{issue.reason}</Text>
                      </List.Item>
                    ))}
                  </List>
                ) : (
                  <Text size='sm'>
                    This snapshot saved only the count. Choose <strong>Refresh or change build</strong> to see the
                    current issues.
                  </Text>
                )}
              </Alert>
            )}
          </>
        ) : (
          <Text size='sm' c='dimmed'>
            Include a saved character’s stats in this gear setup.
          </Text>
        )}
        <Group gap='xs'>
          <Button size='xs' variant='light' leftSection={<IconUserPlus size={15} />} onClick={open}>
            {snapshot ? 'Refresh or change build' : 'Import saved character'}
          </Button>
          {snapshot && (
            <Button
              variant='subtle'
              size='xs'
              onClick={() => {
                onChange(undefined)
              }}
            >
              Remove build
            </Button>
          )}
        </Group>
      </Stack>
      <Modal
        opened={opened}
        onClose={close}
        title={snapshot ? 'Refresh or change character build' : 'Import saved character'}
        centered
      >
        <Stack gap='md'>
          {error && (
            <Alert color='red' role='alert'>
              {error}
            </Alert>
          )}
          {choices.length ? (
            <>
              <NativeSelect
                label='Saved character'
                value={id}
                disabled={busy}
                data={[
                  ...(!selected ? [{ value: '0', label: 'Choose a saved character' }] : []),
                  ...choices.map((c) => ({
                    value: String(c.id),
                    label: (c.build.name.trim() || 'My character') + ' · Planned through level ' + String(importLevel(c.build))
                  }))
                ]}
                onChange={(e) => {
                  const next = choices.find((c) => c.id === Number(e.currentTarget.value))
                  if (next) {
                    setId(next.id)
                    setBlocking(next.build.activelyBlocking ?? false)
                    setLevel(importLevel(next.build))
                  }
                }}
              />
              <NativeSelect
                label='Import through level'
                value={level}
                disabled={busy || !selected}
                data={Array.from({ length: max }, (_, i) => String(i + 1))}
                onChange={(e) => {
                  setLevel(Number(e.currentTarget.value))
                }}
              />
              <Checkbox
                label='Actively blocking'
                disabled={busy || !selected}
                checked={blocking}
                onChange={(e) => {
                  setBlocking(e.currentTarget.checked)
                }}
              />
              <Text size='sm' c='dimmed'>
                This setup saves the bonuses the Character Builder can calculate through this level. Refresh the
                snapshot here after editing the build.
              </Text>
              <Group justify='flex-end'>
                <Button variant='default' onClick={close}>
                  Cancel
                </Button>
                <Button disabled={!selected} loading={busy} onClick={() => void apply()}>
                  {selected && matchesSnapshot(selected) ? 'Refresh snapshot' : 'Import character'}
                </Button>
              </Group>
            </>
          ) : (
            !error && (
              <Text size='sm'>
                No characters with a trained class are saved in this browser.{' '}
                <Anchor href='/character-builder'>Open Character Builder</Anchor> to create or restore one.
              </Text>
            )
          )}
        </Stack>
      </Modal>
    </Paper>
  )
}
