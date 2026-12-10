import { Button, Checkbox, Group, Radio, SimpleGrid, Stack, Text, TextInput, Title } from '@mantine/core'
import { useState } from 'react'
import type { Catalog } from './catalog'
import { Amount } from './controls'
import { destinyUnlockCount } from './sheet'
import {
  abilities,
  maxAbilityTome,
  maxSkillTome,
  maxFateTome,
  ownedAbilityTome,
  firstLife,
  pointTomeBonuses,
  racialAPTomeNames,
  universalAPTomeSources,
  destinyTomeSources,
  type Build
} from './model'

interface SetupToolProps {
  build: Build
  update: (patch: Partial<Build>) => void
}

export function Tomes({ build: b, data, update }: SetupToolProps & { data: Pick<Catalog, 'skills'> }) {
  const [skillSearch, setSkillSearch] = useState('')
  const knownTomes = Object.entries(b.skillTomes).filter(([id]) => data.skills.has(Number(id)))
  const bonuses = pointTomeBonuses(b)
  return (
    <Stack p='md'>
      <Stack gap='xs'>
        <Title order={3} size='h5'>
          Ability tomes
        </Title>
        <Text size='sm' mb='xs'>
          Enter consumed tomes up to +8. Their inherent bonuses unlock as the character levels, beginning after
          creation.
        </Text>
        <Amount
          label='Supreme Tome of Ability'
          max={maxAbilityTome}
          value={b.supremeTome}
          change={(v) => {
            update({ supremeTome: v ?? 0 })
          }}
        />
        <Text size='xs' c='dimmed'>
          Applies to all six abilities. A higher individual tome takes precedence.
        </Text>
        <SimpleGrid cols={2}>
          {abilities.map((a) => (
            <div key={a}>
              <Amount
                label={a + ' tome'}
                max={maxAbilityTome}
                value={b.tomes[a] ?? 0}
                change={(v) => {
                  update({ tomes: { ...b.tomes, [a]: v ?? 0 } })
                }}
              />
              <Text size='xs' c='dimmed'>
                Owned +{ownedAbilityTome(b, a)}
              </Text>
            </div>
          ))}
        </SimpleGrid>
      </Stack>
      <Stack gap='xs'>
        <Title order={3} size='h5'>
          Enhancement tomes
        </Title>
        <Radio.Group
          label='Highest racial AP tome consumed'
          description='Available at level 1.'
          value={String(bonuses.racial)}
          onChange={(value) => {
            update({ racialAP: Number(value) })
          }}
        >
          <Stack gap='xs' mt='xs'>
            {racialAPTomeNames.map((name, bonus) => (
              <Radio key={bonus} value={String(bonus)} label={name || 'None'} />
            ))}
          </Stack>
        </Radio.Group>
        <Checkbox.Group
          label={'Universal enhancement tomes · +' + String(bonuses.universal) + ' AP'}
          description={!b.universalAPTomes && bonuses.universal > 0
            ? 'Choose the tomes you consumed to replace the saved total. Available at level 1.'
            : 'Available at level 1.'}
          value={b.universalAPTomes ?? []}
          onChange={(selected) => {
            update({
              universalAPTomes: universalAPTomeSources.filter((source) => selected.includes(source)),
              universalAP: 0
            })
          }}
        >
          <Stack gap='xs' mt='xs'>
            {universalAPTomeSources.map((source) => (
              <Checkbox key={source} value={source} label={`Tome of Universal Enhancement +1 (${source})`} />
            ))}
          </Stack>
        </Checkbox.Group>
        {!b.universalAPTomes && bonuses.universal > 0 && (
          <Button variant='subtle' onClick={() => {
            update({ universalAP: 0 })
          }}>
            Clear saved universal AP total
          </Button>
        )}
      </Stack>
      <Stack gap='xs'>
        <Title order={3} size='h5'>
          Epic Destiny tomes
        </Title>
        <Checkbox.Group
          label={'Destiny tomes · +' + String(bonuses.destiny) + ' Destiny Points'}
          description={!b.destinyPointTomes && bonuses.destiny > 0
            ? 'Choose the tomes you consumed to replace the saved total. Available at level 20 with Epic Destinies unlocked.'
            : 'Available at level 20 once Epic Destinies are unlocked.'}
          value={b.destinyPointTomes ?? []}
          onChange={(selected) => {
            update({
              destinyPointTomes: destinyTomeSources.filter((source) => selected.includes(source)),
              destinyTomes: 0
            })
          }}
        >
          <Stack gap='xs' mt='xs'>
            {destinyTomeSources.map((source) => (
              <Checkbox key={source} value={source} label={`Tome of Destiny +1 (${source})`} />
            ))}
          </Stack>
        </Checkbox.Group>
        {!b.destinyPointTomes && bonuses.destiny > 0 && (
          <Button variant='subtle' onClick={() => {
            update({ destinyTomes: 0 })
          }}>
            Clear saved Destiny Point total
          </Button>
        )}
        <Amount
          label='Highest Tome of Fate consumed'
          max={maxFateTome}
          value={bonuses.fate}
          change={(value) => {
            update({ inherentFate: value ?? 0 })
          }}
        />
      </Stack>
      <Stack gap='xs'>
        <Title order={3} size='h5'>
          Skill tomes
        </Title>
        <Text size='sm'>
          Record the highest consumed tome for each skill, up to +5. Its inherent bonus is separate from trained ranks.
        </Text>
        {knownTomes.length < Object.keys(b.skillTomes).length && (
          <Button variant='light' onClick={() => {
            update({ skillTomes: Object.fromEntries(knownTomes) })
          }}>
            Remove unavailable skill tomes
          </Button>
        )}
        <TextInput
          aria-label='Find a skill tome'
          placeholder='Find a skill'
          value={skillSearch}
          onChange={(e) => {
            setSkillSearch(e.currentTarget.value)
          }}
        />
        <SimpleGrid cols={2} spacing='xs'>
          {[...data.skills.values()]
            .filter((skill) => skill.name.toLowerCase().includes(skillSearch.trim().toLowerCase()))
            .map((skill) => (
              <Amount
                key={skill.id}
                label={skill.name + ' skill tome'}
                value={b.skillTomes[skill.id] ?? 0}
                max={maxSkillTome}
                change={(v) => {
                  update({ skillTomes: { ...b.skillTomes, [skill.id]: v ?? 0 } })
                }}
              />
            ))}
        </SimpleGrid>
      </Stack>
    </Stack>
  )
}

export function BuildSettings({ build, data, update }: SetupToolProps & { data: Catalog }) {
  const settings = build.creation ?? firstLife()
  const destinies = [...data.treeIndex.values()].filter((tree) => tree.kind === 'epic-destiny')
  const selectedDestinies = destinies.filter((tree) => build.unlocks.includes(tree.id)).length
  return (
    <Stack p='md'>
      <Checkbox
        label='32-point builds unlocked on this server'
        checked={settings.unlocked32}
        onChange={(event) => {
          update({ creation: { ...settings, unlocked32: event.currentTarget.checked } })
        }}
      />
      {build.iconicId !== null && (
        <Radio.Group
          label='Iconic starting profile'
          value={settings.iconicProfile}
          onChange={(value) => {
            if (value === 'default' || value === 'custom') update({ creation: { ...settings, iconicProfile: value } })
          }}
        >
          <Group mt={4}>
            <Radio value='default' label='Default profile' />
            <Radio value='custom' label='Custom build' />
          </Group>
        </Radio.Group>
      )}
      {build.creation === null && (
        <Button
          variant='light'
          onClick={() => {
            update({ creation: settings })
          }}
        >
          Confirm starting settings
        </Button>
      )}
      <Stack gap='xs'>
        <Title order={3} size='h5'>
          Equipment
        </Title>
        <Amount
          label='Flat HP from equipment'
          max={Number.MAX_SAFE_INTEGER}
          value={build.equipmentHP ?? 0}
          change={(hp) => {
            update({ equipmentHP: hp ?? 0 })
          }}
        />
        <Checkbox
          label='Medium armor equipped'
          checked={build.mediumArmorEquipped ?? false}
          onChange={(event) => {
            update({ mediumArmorEquipped: event.currentTarget.checked })
          }}
        />
      </Stack>
      <Stack gap='xs'>
        <Title order={3} size='h5'>
          Epic Destinies
        </Title>
        <Amount
          label='Total destinies unlocked for Fate Points'
          value={destinyUnlockCount(build, data)}
          max={destinies.length}
          change={(value) => {
            update({ unlockedDestinyCount: Math.max(selectedDestinies, value ?? 0) })
          }}
        />
        {selectedDestinies > 0 && (
          <Text size='xs' c='dimmed'>
            Includes {selectedDestinies} individually unlocked destinies.
          </Text>
        )}
      </Stack>
    </Stack>
  )
}
