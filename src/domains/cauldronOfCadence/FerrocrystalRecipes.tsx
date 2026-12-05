import { createCraftingSelection } from '../../shared/layout/craftingSession'
import IngredientLabel from '../../shared/items/IngredientLabel'
import { Badge, Group, List, Paper, SegmentedControl, Select, Stack, Text, Title } from '@mantine/core'
import styles from '../../shared/layout/workspace.module.css'
import type { WeaponRecipe } from './catalog'

const useTier = createCraftingSelection(() => 'heroic')
const useSelection = createCraftingSelection<string | null>(() => null)

export default function FerrocrystalRecipes({ weapons }: Readonly<{ weapons: WeaponRecipe[] }>) {
  const [tier, setTier] = useTier()
  const [selection, setSelection] = useSelection()
  const options = weapons.filter((weapon) => weapon.tier === tier).toSorted((a, b) => a.name.localeCompare(b.name))
  const current = options.find((weapon) => String(weapon.id) === selection)
  return (
    <div className={styles.recipeDesk}>
      <Stack className={styles.recipeControls}>
        <SegmentedControl
          aria-label='Weapon tier'
          value={tier}
          onChange={(value) => {
            setTier(value)
            setSelection(null)
          }}
          data={[
            { value: 'heroic', label: 'Heroic' },
            { value: 'legendary', label: 'Legendary' }
          ]}
        />
        <Select
          label='Ferrocrystal weapon'
          placeholder='Choose a weapon'
          searchable
          clearable
          data={options.map((weapon) => ({ value: String(weapon.id), label: weapon.name }))}
          value={selection}
          onChange={setSelection}
        />
      </Stack>
      <Paper className={styles.surface} withBorder p='lg'>
        {current ? (
          <Stack>
            <Title order={2}>{current.name}</Title>
            <Group>
              <Badge variant='light'>ML {current.minimumLevel}</Badge>
            </Group>
            <Text>{current.description}</Text>
            <Title order={3} size='h4'>
              Required Items
            </Title>
            {current.requirements.map((input) => (
              <Group key={input.name}>
                <Text>
                  <IngredientLabel name={input.name} />
                </Text>
                <Badge variant='light'>×{input.quantity}</Badge>
              </Group>
            ))}
            <Title order={3} size='h4'>
              Weapon effects
            </Title>
            <List>
              {current.effects.map((effect) => (
                <List.Item key={effect}>{effect}</List.Item>
              ))}
            </List>
            {Boolean(current.discrepancies?.length) && (
              <section aria-label='Known in-game discrepancies'>
                <Title order={3} size='h4'>
                  Known in-game discrepancies
                </Title>
                <List>
                  {current.discrepancies?.map((note) => (
                    <List.Item key={note}>{note}</List.Item>
                  ))}
                </List>
              </section>
            )}
          </Stack>
        ) : (
          <Text c='dimmed'>Choose a weapon to view its ingredients and effects.</Text>
        )}
      </Paper>
    </div>
  )
}
