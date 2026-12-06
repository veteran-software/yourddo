import { splitMessages } from '../../../shared/serialization/forumText'
import SharingPanel from '../../../shared/layout/SharingPanel'
import { formatViktraniumExport } from '../export'
import type { FinishedViktraniumItem, IngredientCalculation } from '../viktranium.types.ts'

const SharingTool = ({
  finished,
  ingredients
}: {
  finished: FinishedViktraniumItem
  ingredients: IngredientCalculation
}) => {
  const discord = formatViktraniumExport('discord', finished, ingredients)
  return (
    <SharingPanel
      discord={discord}
      discordMessages={splitMessages(discord.split('\n\n'), 2000)}
      downloads={finished.item ? { discord: 'viktranium.md', forum: 'viktranium.bbcode.txt' } : undefined}
      forum={formatViktraniumExport('forum', finished, ingredients)}
      disableText={!finished.item}
      shareHint={!finished.item ? 'Select an item to share the current build.' : undefined}
      preview={Boolean(finished.item)}
    />
  )
}
export default SharingTool
