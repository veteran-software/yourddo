import { createCraftingSelection } from '../../shared/layout/craftingSession'
import IngredientLabel from '../../shared/items/IngredientLabel'
import { keyedEntries } from '../../shared/ui/keyedEntries'
import {
  Alert,
  Badge,
  Button,
  Center,
  Divider,
  Group,
  List,
  Loader,
  Modal,
  Paper,
  Select,
  SimpleGrid,
  Stack,
  Text,
  Title
} from '@mantine/core'
import { IconPuzzle } from '@tabler/icons-react'
import { useEffect, useMemo, useState } from 'react'
import WorkspaceHeader from '../../shared/layout/WorkspaceHeader'
import styles from '../../shared/layout/workspace.module.css'
import ToolLayout from '../../shared/layout/ToolLayout.tsx'
import { getNearlyCompleteItems, loadNearlyCompleteItems, type NearlyCompleteDataset } from './data.ts'
import {
  getRecipeCategories,
  getRecipes,
  loadNearlyCompleteRecipes,
  type NearlyCompleteRecipes,
  type RecipeTier
} from './recipes.ts'

type ItemsState =
  { status: 'loading' } | { status: 'loaded'; items: NearlyCompleteDataset } | { status: 'error'; cause: unknown }

type RecipesState =
  { status: 'loading' } | { status: 'loaded'; recipes: NearlyCompleteRecipes } | { status: 'error'; cause: unknown }

function signedModifier(value: string | number) {
  const text = String(value)
  return /^\d/.test(text) ? '+' + text : text
}

const useTier = createCraftingSelection<RecipeTier>(() => 'Heroic')
const useCategory = createCraftingSelection(() => '')
const useRecipe = createCraftingSelection<string | null>(() => null)

const NearlyCompletePage = () => {
  const [tier, setTier] = useTier()
  const [chosenCategory, setCategory] = useCategory()
  const [selectedName, setSelectedName] = useRecipe()
  const [recipesState, setRecipesState] = useState<RecipesState>({ status: 'loading' })
  const [itemsState, setItemsState] = useState<ItemsState>({ status: 'loading' })
  const [recipeLoadAttempt, setRecipeLoadAttempt] = useState(0)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [recipeOpen, setRecipeOpen] = useState(false)

  const recipeDataset = useMemo(() => (recipesState.status === 'loaded' ? recipesState.recipes : []), [recipesState])
  const categories = useMemo(() => getRecipeCategories(recipeDataset, tier), [recipeDataset, tier])
  const category = categories.includes(chosenCategory) ? chosenCategory : (categories[0] ?? '')
  const recipes = useMemo(() => getRecipes(recipeDataset, tier, category), [category, recipeDataset, tier])
  const selectedRecipe = recipes.find((recipe) => recipe.name === selectedName)
  const eligibleItems = useMemo(() => {
    if (itemsState.status !== 'loaded') return []
    const keeperIds = new Set((selectedRecipe ? [selectedRecipe] : recipes).flatMap((recipe) => recipe.keeperIds ?? []))
    if (keeperIds.size)
      return itemsState.items
        .filter((item) => item.catalogId !== undefined && keeperIds.has(item.catalogId))
        .toSorted((a, b) => a.name.localeCompare(b.name))
    return getNearlyCompleteItems(itemsState.items, tier, category)
  }, [category, itemsState, recipes, selectedRecipe, tier])

  useEffect(() => {
    let active = true

    loadNearlyCompleteRecipes()
      .then((loadedRecipes) => {
        if (!active) return

        setRecipesState({ status: 'loaded', recipes: loadedRecipes })
      })
      .catch((cause: unknown) => {
        if (!active) return
        setRecipesState({ status: 'error', cause })
      })

    return () => {
      active = false
    }
  }, [recipeLoadAttempt])

  useEffect(() => {
    let active = true

    loadNearlyCompleteItems()
      .then((loadedItems) => {
        if (active) setItemsState({ status: 'loaded', items: loadedItems })
      })
      .catch((cause: unknown) => {
        if (!active) return
        setItemsState({ status: 'error', cause })
      })

    return () => {
      active = false
    }
  }, [loadAttempt])

  const changeTier = (value: string | null) => {
    if ((value !== 'Heroic' && value !== 'Legendary') || recipesState.status !== 'loaded') return

    const nextCategories = getRecipeCategories(recipesState.recipes, value)
    setTier(value)
    setCategory(nextCategories[0] ?? '')
    setSelectedName(null)
  }

  const renderEligibleItems = () => {
    if (itemsState.status === 'loading')
      return (
        <Center mih={104} role='status' aria-live='polite'>
          <Stack gap='xs' align='center'>
            <Loader size='sm' />
            <Text c='dimmed' size='sm'>
              Loading eligible items…
            </Text>
          </Stack>
        </Center>
      )
    if (itemsState.status === 'error')
      return (
        <Alert color='red' title='Eligible items are unavailable'>
          <Stack gap='sm' align='flex-start'>
            <Text size='sm'>
              We could not load the data needed to find eligible items. Check your connection and try again.
            </Text>
            {import.meta.env.DEV && (
              <Text c='dimmed' size='xs'>
                {itemsState.cause instanceof Error ? itemsState.cause.message : String(itemsState.cause)}
              </Text>
            )}
            <Button
              size='sm'
              variant='light'
              onClick={() => {
                setItemsState({ status: 'loading' })
                setLoadAttempt((attempt) => attempt + 1)
              }}
            >
              Retry
            </Button>
          </Stack>
        </Alert>
      )
    if (eligibleItems.length === 0)
      return (
        <Alert color='yellow' title='No eligible items found'>
          The loaded item data does not contain a {tier} item with Nearly Complete: {category}. Try another item tier or
          property.
        </Alert>
      )
    return (
      <List spacing='xs' size='sm'>
        {eligibleItems.map((item) => (
          <List.Item key={item.catalogId ?? `${item.pageTitle}-${item.minLevel}`}>
            {item.name} — {item.type}, ML {item.minLevel}
            {item.catalogId !== undefined &&
              keyedEntries(selectedRecipe?.hostEffects?.get(item.catalogId) ?? []).map(({ key, value: effect }) => (
                <Text key={key} size='sm'>
                  {effect.name} {effect.modifier != null && signedModifier(effect.modifier)} {effect.bonus}
                </Text>
              ))}
          </List.Item>
        ))}
      </List>
    )
  }

  const renderRecipes = () => {
    if (recipesState.status === 'loading')
      return (
        <Center mih={160} role='status' aria-live='polite'>
          <Stack gap='xs' align='center'>
            <Loader size='sm' />
            <Text c='dimmed' size='sm'>
              Loading recipes…
            </Text>
          </Stack>
        </Center>
      )
    if (recipesState.status === 'error')
      return (
        <Alert color='red' title='Recipes are unavailable'>
          <Stack gap='sm' align='flex-start'>
            <Text size='sm'>We could not load the recipe data. Check your connection and try again.</Text>
            {import.meta.env.DEV && (
              <Text c='dimmed' size='xs'>
                {recipesState.cause instanceof Error ? recipesState.cause.message : String(recipesState.cause)}
              </Text>
            )}
            <Button
              size='sm'
              variant='light'
              onClick={() => {
                setRecipesState({ status: 'loading' })
                setRecipeLoadAttempt((attempt) => attempt + 1)
              }}
            >
              Retry
            </Button>
          </Stack>
        </Alert>
      )
    return (
      <>
        <div className={styles.recipeDesk}>
          <Stack className={styles.recipeControls} gap='md'>
            <Title order={2} size='h3'>
              Select a Recipe
            </Title>

            <Stack gap='sm'>
              <Select
                label='Item Tier'
                data={['Heroic', 'Legendary']}
                value={tier}
                onChange={changeTier}
                allowDeselect={false}
              />

              <Select
                label='Nearly Complete Property'
                data={categories}
                value={category}
                onChange={(value) => {
                  setCategory(value ?? '')
                  setSelectedName(null)
                }}
                allowDeselect={false}
              />

              <Select
                label='Completed Property'
                placeholder='Select a property…'
                data={recipes.map((recipe) => recipe.name)}
                value={selectedRecipe?.name ?? null}
                onChange={setSelectedName}
                searchable
                clearable
              />
            </Stack>
          </Stack>

          <Paper className={styles.surface} withBorder p={{ base: 'md', sm: 'xl' }} shadow='sm'>
            {selectedRecipe ? (
              <Stack gap='lg'>
                <Group justify='space-between' align='flex-start'>
                  <Stack gap={4}>
                    <Title order={2}>{selectedRecipe.name}</Title>
                    <Text c='dimmed' size='sm'>
                      Crafted in: {selectedRecipe.craftedIn}
                    </Text>
                  </Stack>

                  <Group gap='xs'>
                    <Badge variant='light'>{tier}</Badge>
                    <Badge variant='outline'>{category}</Badge>
                  </Group>
                </Group>

                <Divider />

                <SimpleGrid cols={{ base: 1, md: 2 }} spacing={{ base: 'lg', md: 'xl' }}>
                  <Stack gap='sm'>
                    <Title order={3} size='h4'>
                      Recipe Requirements
                    </Title>
                    <List spacing='sm'>
                      {selectedRecipe.requirements.map((requirement) => (
                        <List.Item key={requirement.name}>
                          <Text component='span' size='sm'>
                            <IngredientLabel name={requirement.name} />
                          </Text>{' '}
                          <Badge variant='light' color='gray' size='sm'>
                            ×{requirement.quantity ?? 1}
                          </Badge>
                        </List.Item>
                      ))}
                    </List>
                  </Stack>

                  <Stack gap='sm'>
                    <Title order={3} size='h4'>
                      Resulting Effects
                    </Title>
                    <List spacing='sm'>
                      {keyedEntries(selectedRecipe.effectsAdded).map(({ key, value: effect }) => (
                        <List.Item key={key}>
                          <Text component='span' size='sm'>
                            {effect.name}
                          </Text>{' '}
                          <Badge variant='light' size='sm'>
                            {effect.modifier != null ? signedModifier(effect.modifier) : '—'}
                          </Badge>{' '}
                          {effect.bonus && (
                            <Badge variant='outline' color='gray' size='sm'>
                              {effect.bonus}
                            </Badge>
                          )}
                        </List.Item>
                      ))}
                    </List>
                  </Stack>
                </SimpleGrid>
              </Stack>
            ) : (
              <Stack gap='xs'>
                <Title order={2} size='h3'>
                  Select a completed property
                </Title>
                <Text c='dimmed'>
                  Select a Completed Property above to view its requirements and resulting effects.
                </Text>
              </Stack>
            )}
          </Paper>
        </div>

        <Divider />

        <Stack gap='sm'>
          <Title order={2} size='h3'>
            Eligible Items
          </Title>
          <Text c='dimmed' size='sm'>
            Items matching the selected tier and Nearly Complete property.
          </Text>

          {renderEligibleItems()}
        </Stack>
      </>
    )
  }

  return (
    <ToolLayout>
      <WorkspaceHeader
        title='Nearly Complete'
        icon={IconPuzzle}
        description='Choose a Nearly Complete property and completed effect to view its Duergar Completion Forge recipe.'
        actions={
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
            Complete a Legendary Flamewhip Belt with Evocation Focus +13
          </Title>
          <List type='ordered' size='sm' spacing='xs'>
            <List.Item>Start with a Legendary Flamewhip Belt that has the Nearly Complete: Spell Focus property.</List.Item>
            <List.Item>
              In the planner, choose Legendary, then Spell Focus, then Evocation Focus +13. Check that Legendary
              Flamewhip Belt appears under Eligible Items.
            </List.Item>
            <List.Item>
              Take the belt and 25 Legendary Abyssal Gems to the Duergar Completion Forge on the upper floor of
              Gravenhollow. Apply Evocation Focus +13 to replace the unfinished property with a +13 Equipment bonus
              to Evocation spell DCs.
            </List.Item>
          </List>
          <Text size='sm'>Ingredient totals for one upgrade</Text>
          <List size='sm' spacing='xs'>
            <List.Item>1 Legendary Flamewhip Belt with Nearly Complete: Spell Focus</List.Item>
            <List.Item>25 Legendary Abyssal Gems</List.Item>
          </List>
        </Stack>
      </Modal>

      {renderRecipes()}
    </ToolLayout>
  )
}

export default NearlyCompletePage
