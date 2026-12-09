import { createCraftingSelection } from '../../shared/layout/craftingSession'
import IngredientLabel from '../../shared/items/IngredientLabel'
import {
  Alert,
  Anchor,
  Badge,
  Button,
  Center,
  Divider,
  Group,
  List,
  Loader,
  Modal,
  Paper,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Text,
  Title
} from '@mantine/core'
import { IconFlame } from '@tabler/icons-react'
import { useEffect, useMemo, useState } from 'react'
import WorkspaceHeader from '../../shared/layout/WorkspaceHeader'
import styles from '../../shared/layout/workspace.module.css'
import ToolLayout from '../../shared/layout/ToolLayout.tsx'
import {
  type CauldronRecipes,
  findRecipeByItem,
  findRecipeBySetBonus,
  findSelectedRecipe,
  formatEffect,
  getEffectOptions,
  getItemOptions,
  getRequiredItemName,
  InvalidCauldronRecipesError,
  loadCauldronRecipes
} from './recipes.ts'

import type { CauldronCatalog } from './catalog'
import FerrocrystalRecipes from './FerrocrystalRecipes'

type RecipesState =
  | { status: 'loading' }
  | { status: 'loaded'; catalog: CauldronCatalog }
  | { status: 'error'; cause: unknown }
  | { status: 'invalid' }

const secondaryTextColor = 'light-dark(var(--mantine-color-gray-7), var(--mantine-color-gray-3))'

const formatBinding = ({ type, to, from }: CauldronRecipes[number]['binding']): string =>
  [type, to && 'to ' + to, from && 'on ' + from].filter(Boolean).join(' ')

const useCategory = createCraftingSelection(() => 'augments')
const useSelectedItem = createCraftingSelection<string | null>(() => null)
const useSelectedSetBonus = createCraftingSelection<string | null>(() => null)

const CauldronOfCadencePage = () => {
  const [recipesState, setRecipesState] = useState<RecipesState>({ status: 'loading' })
  const [category, setCategory] = useCategory()
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [recipeOpen, setRecipeOpen] = useState(false)
  const [selectedItem, setSelectedItem] = useSelectedItem()
  const [selectedSetBonus, setSelectedSetBonus] = useSelectedSetBonus()

  const recipes = useMemo(() => (recipesState.status === 'loaded' ? recipesState.catalog.augments : []), [recipesState])
  const itemOptions = useMemo(() => getItemOptions(recipes, selectedItem), [recipes, selectedItem])
  const effectOptions = useMemo(() => getEffectOptions(recipes, selectedItem), [recipes, selectedItem])
  const selectedRecipe =
    selectedItem && selectedSetBonus ? findSelectedRecipe(recipes, selectedItem, selectedSetBonus) : undefined

  useEffect(() => {
    let active = true

    loadCauldronRecipes()
      .then((loadedRecipes) => {
        if (!active) return

        setRecipesState({ status: 'loaded', catalog: loadedRecipes })
      })
      .catch((cause: unknown) => {
        if (!active) return
        setRecipesState(
          cause instanceof InvalidCauldronRecipesError ? { status: 'invalid' } : { status: 'error', cause }
        )
      })

    return () => {
      active = false
    }
  }, [loadAttempt])

  const clearSelection = () => {
    setSelectedItem(null)
    setSelectedSetBonus(null)
  }

  const changeItem = (value: string | null) => {
    if (value === null) {
      clearSelection()
      return
    }

    setSelectedItem(value)
    setSelectedSetBonus(null)
  }

  const changeEffect = (value: string | null) => {
    if (value === null) {
      clearSelection()
      return
    }

    const recipe = findRecipeBySetBonus(recipes, value)
    setSelectedSetBonus(value)
    setSelectedItem(recipe ? getRequiredItemName(recipe) : selectedItem)
  }

  const retry = () => {
    clearSelection()
    setRecipesState({ status: 'loading' })
    setLoadAttempt((attempt) => attempt + 1)
  }

  const renderSelectedRecipe = () => {
    if (selectedRecipe)
      return (
        <Stack gap='lg'>
          <Group justify='space-between' align='flex-start' wrap='wrap'>
            <Stack gap={4}>
              <Title order={2}>{selectedRecipe.name}</Title>
              <Text c={secondaryTextColor} size='sm'>
                {selectedRecipe.description}
              </Text>
            </Stack>
            <Button variant='subtle' size='sm' onClick={clearSelection}>
              Clear selection
            </Button>
          </Group>

          <Group gap='xs'>
            <Badge variant='light'>{selectedRecipe.augmentType}</Badge>
            <Badge variant='light'>ML {selectedRecipe.minimumLevel}</Badge>
            <Badge variant='outline'>{formatBinding(selectedRecipe.binding)}</Badge>
            <Badge variant='outline'>Crafted in {selectedRecipe.craftedIn}</Badge>
          </Group>

          <Divider />

          <SimpleGrid cols={{ base: 1, md: 2 }} spacing={{ base: 'lg', md: 'xl' }}>
            <Stack gap='sm'>
              <Title order={3} size='h4'>
                Set Bonus
              </Title>
              {selectedRecipe.setBonus.map((setBonus) => (
                <Stack key={setBonus.name} gap='xs'>
                  <Group gap='xs'>
                    <Text fw={700}>{setBonus.name}</Text>
                    <Badge variant='light'>{setBonus.numPiecesEquipped} pieces</Badge>
                  </Group>
                  <List spacing='xs' size='sm'>
                    {setBonus.enhancements.map((effect) => (
                      <List.Item key={`${effect.name}-${String(effect.modifier)}-${effect.bonus ?? ''}`}>
                        {formatEffect(effect)}
                      </List.Item>
                    ))}
                  </List>
                </Stack>
              ))}
            </Stack>

            <Stack gap='sm'>
              <Title order={3} size='h4'>
                Required Items
              </Title>
              <List spacing='sm'>
                {selectedRecipe.requirements.map((requirement) => (
                  <List.Item key={requirement.name}>
                    <Group component='span' gap='xs' wrap='nowrap'>
                      <Text component='span' size='sm'>
                        <IngredientLabel name={requirement.name} />
                      </Text>
                      <Badge variant='light' color='gray' size='sm'>
                        ×{requirement.quantity}
                      </Badge>
                    </Group>
                  </List.Item>
                ))}
              </List>
              {selectedRecipe.restrictions && (
                <Text size='sm' c='dimmed'>
                  {selectedRecipe.restrictions}
                </Text>
              )}
            </Stack>
          </SimpleGrid>
          {selectedRecipe.setBonus.some((bonus) => bonus.discrepancies?.length) && (
            <>
              <Divider />
              <Stack gap={4}>
                <Text fw={700} size='sm'>
                  Discrepancy
                </Text>
                {selectedRecipe.setBonus
                  .flatMap((bonus) => bonus.discrepancies ?? [])
                  .map((note) => (
                    <Text key={note} size='sm'>
                      {note}
                    </Text>
                  ))}
              </Stack>
            </>
          )}
        </Stack>
      )
    if (selectedItem && selectedSetBonus)
      return (
        <Alert color='red' title='Invalid selection'>
          <Stack gap='sm' align='flex-start'>
            <Text size='sm'>The selected item and effect do not belong to the same Cauldron recipe.</Text>
            <Button size='sm' variant='light' onClick={clearSelection}>
              Reset selection
            </Button>
          </Stack>
        </Alert>
      )
    if (selectedItem)
      return (
        <Stack gap='xs'>
          <Title order={2} size='h3'>
            Select an upgrade effect
          </Title>
          <Text c={secondaryTextColor}>
            {findRecipeByItem(recipes, selectedItem)
              ? `Choose the available effect for ${selectedItem} to view its set augment recipe.`
              : 'The selected item is not available in the loaded recipe data.'}
          </Text>
        </Stack>
      )
    return (
      <Stack gap='xs'>
        <Title order={2} size='h3'>
          Select an item or effect
        </Title>
        <Text c={secondaryTextColor}>Choose either selection above to begin.</Text>
      </Stack>
    )
  }

  const renderRecipes = () => {
    if (recipesState.status === 'loading')
      return (
        <Center mih={180} role='status' aria-live='polite'>
          <Stack gap='xs' align='center'>
            <Loader size='sm' />
            <Text c={secondaryTextColor} size='sm'>
              Loading Cauldron recipes…
            </Text>
          </Stack>
        </Center>
      )
    if (recipesState.status === 'error')
      return (
        <Alert color='red' title='Cauldron recipes are unavailable'>
          <Stack gap='sm' align='flex-start'>
            <Text size='sm'>We could not load the recipe data. Check your connection and try again.</Text>
            {import.meta.env.DEV && (
              <Text c={secondaryTextColor} size='xs'>
                {recipesState.cause instanceof Error ? recipesState.cause.message : String(recipesState.cause)}
              </Text>
            )}
            <Button size='sm' variant='light' onClick={retry}>
              Retry
            </Button>
          </Stack>
        </Alert>
      )
    if (recipesState.status === 'invalid')
      return (
        <Alert color='red' title='Cauldron recipe data is invalid'>
          <Stack gap='sm' align='flex-start'>
            <Text size='sm'>The loaded data does not match the expected Cauldron recipe format.</Text>
            <Button size='sm' variant='light' onClick={retry}>
              Retry
            </Button>
          </Stack>
        </Alert>
      )
    if (category === 'weapons' && recipesState.status === 'loaded')
      return <FerrocrystalRecipes weapons={recipesState.catalog.weapons} />
    if (recipes.length === 0)
      return (
        <Alert color='yellow' title='No Cauldron recipes found'>
          The loaded recipe data is empty. Try again later.
        </Alert>
      )
    return (
      <div className={styles.recipeDesk}>
        <Stack className={styles.recipeControls} gap='md'>
          <Stack gap='xs'>
            <Title order={2} size='h3'>
              Item Selection
            </Title>
            <Text c={secondaryTextColor} size='sm'>
              Select the named item required by a Cauldron recipe.
            </Text>
            <Select
              label='Required item'
              placeholder='Select an item…'
              data={itemOptions}
              value={selectedItem}
              onChange={changeItem}
              searchable
              clearable
            />
          </Stack>

          <Stack gap='xs'>
            <Title order={2} size='h3'>
              Upgrade Effect Selection
            </Title>
            <Text c={secondaryTextColor} size='sm'>
              Choose an effect directly, or select an item first to show its available effect.
            </Text>
            <Select
              label='Set bonus effect'
              placeholder='Select an effect…'
              data={effectOptions}
              filter={({ search }) =>
                effectOptions.filter((option) => option.searchText?.includes(search.trim().toLowerCase()))
              }
              value={selectedSetBonus}
              onChange={changeEffect}
              searchable
              clearable
            />
          </Stack>
        </Stack>

        <Paper className={styles.surface} withBorder p={{ base: 'md', sm: 'xl' }} shadow='sm'>
          {renderSelectedRecipe()}
        </Paper>
      </div>
    )
  }

  return (
    <ToolLayout>
      <WorkspaceHeader
        title='Cauldron of Cadence'
        icon={IconFlame}
        description={
          <Text size='sm' c={secondaryTextColor}>
            Choose an item you have or an effect you want to find its set augment recipe, or browse Ferrocrystal
            weapons.
          </Text>
        }
        actions={
          <>
            <Button
              size='compact-sm'
              variant='light'
              aria-haspopup='dialog'
              onClick={() => {
                setRecipeOpen(true)
              }}
            >
              Recipe example
            </Button>
            <Anchor
              href='https://github.com/veteran-software/yourddo/issues?q=is%3Aissue%20state%3Aopen%20label%3A%22Cauldron%20of%20Cadence%22'
              target='_blank'
              rel='noreferrer'
              size='sm'
            >
              Known issues / bug reports
            </Anchor>
          </>
        }
      />

      <Modal
        opened={recipeOpen}
        onClose={() => {
          setRecipeOpen(false)
        }}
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
            Craft the Perfect Silence set augment
          </Title>
          <List type='ordered' size='sm' spacing='xs'>
            <List.Item>
              Select Vestments of Ravenloft under Set augments to find the recipe. Use a copy that is neither a gift
              nor a glamered version.
            </List.Item>
            <List.Item>
              Combine the vestments, the Empty Soul Vessel, and the Threads of Fate at the Cauldron of Cadence.
              This yields one minimum-level 30 Colorless Set Augment: Perfect Silence.
            </List.Item>
            <List.Item>
              Slot the augment into an item to replace its existing set bonus with Perfect Silence. Equip three
              items with Perfect Silence to gain a +3 Artifact bonus to Sneak Attack Dice.
            </List.Item>
          </List>
          <Text size='sm'>Ingredient totals for one augment</Text>
          <List size='sm' spacing='xs'>
            <List.Item>1 Vestments of Ravenloft</List.Item>
            <List.Item>1 Empty Soul Vessel</List.Item>
            <List.Item>50 Threads of Fate</List.Item>
          </List>
        </Stack>
      </Modal>

      <SegmentedControl
        aria-label='Recipe category'
        value={category}
        onChange={setCategory}
        data={[
          { value: 'augments', label: 'Set augments' },
          { value: 'weapons', label: 'Ferrocrystal weapons' }
        ]}
      />
      {category === 'augments' && (
        <Alert color='blue' title='ML 30'>
          All Cauldron set augments are ML 30 and require a three-piece set.
        </Alert>
      )}

      {renderRecipes()}
    </ToolLayout>
  )
}

export default CauldronOfCadencePage
