import { useMemo } from 'react'
import SharingPanel from '../../shared/layout/SharingPanel'
import { characterExport } from './buildExport'
import type { Catalog } from './catalog'
import { parseBuild, type Build } from './model'
import type { Sheet } from './sheet'

export function SharingTool({
  build,
  data,
  sheet,
  onImport
}: Readonly<{
  build: Build
  data: Catalog
  sheet: Sheet
  onImport: (build: Build) => string
}>) {
  const loadingTrees = build.levels.some((l) =>
    l.decisions.some((d) => d.kind === 'rank' && data.treeIndex.has(d.tree) && !data.trees.has(d.tree))
  )
  const report = useMemo(
    () => (loadingTrees || sheet.pointBuy.error ? null : characterExport(build, data, sheet)),
    [build, data, sheet, loadingTrees]
  )
  const filename =
    build.name
      .trim()
      .replace(/[^\p{L}\p{N} _-]+/gu, '')
      .slice(0, 75)
      .trim() || 'yourddo-character'
  let shareHint: string | undefined
  if (sheet.pointBuy.error) shareHint = sheet.pointBuy.error + '. Edit starting abilities to share this build.'
  else if (loadingTrees) shareHint = 'Waiting for purchased tree records.'
  else if (sheet.issues.length)
    shareHint = 'This build has validation issues. Share text omits rejected class levels and training choices.'
  return (
    <SharingPanel
      discord={report?.discord ?? ''}
      discordMessages={report?.messages}
      forum={report?.forum ?? ''}
      preview={report ? 'monospace' : false}
      disableText={!report}
      downloads={report ? { discord: filename + '.md', forum: filename + '-forum.txt' } : undefined}
      shareHint={shareHint}
      jsonExport={{ text: () => JSON.stringify(build, null, 2), filename: filename + '.json' }}
      jsonImport={{
        label: 'Character JSON',
        button: 'Import character',
        load: (text) => onImport(parseBuild(text))
      }}
    />
  )
}
