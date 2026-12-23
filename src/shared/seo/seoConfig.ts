import { matchRoutes } from 'react-router-dom'
import { DEFAULT_DESCRIPTION, SITE_NAME } from './siteMeta.ts'

export interface SeoConfig {
  title: string
  description: string
  path?: string
  canonicalPath?: string
  noIndex?: boolean
  image?: { url: string; alt: string; width?: number; height?: number }
  pageType?: 'CollectionPage' | 'WebPage'
  mainEntity?: Record<string, unknown>
  breadcrumb?: Record<string, unknown>
}

const ROUTE_SEO_DATA = [
  [
    '/themes',
    'DDO UI Themes & Custom Skins | YourDDO',
    'Browse and download DDO UI themes and custom skins for Dungeons & Dragons Online. Preview screenshots, explore releases and learn how to install each skin.'
  ],
  ['/', 'YourDDO | DDO crafting tools and planners', DEFAULT_DESCRIPTION],
  [
    '/character-builder',
    'DDO Character Builder | YourDDO',
    'Plan your DDO character level by level. Draft a build with Quick Start, choose feats and enhancements, and import your character into the DDO Gear Planner.'
  ],
  [
    '/gear-planner',
    'DDO Gear Planner | YourDDO',
    'Plan DDO gear setups, augment slots, set bonuses, filigrees, and item conflicts with the YourDDO Gear Planner.'
  ],
  [
    '/inventory-explorer',
    'DDO Inventory Explorer | YourDDO',
    'Search your Dungeon Helper Trove inventory for DDO gear, ingredients, and storage locations.'
  ],
  [
    '/set-reference',
    'DDO Set & Effect Reference | YourDDO',
    'Find DDO set bonus effects, piece thresholds, and qualifying equipment, augments, and filigrees.'
  ],
  [
    '/essence-crafting',
    'DDO Essence Crafting Planner | YourDDO',
    'Looking for DDO Cannith Crafting? Use the Essence Crafting Planner to look up bound and unbound shard recipes and plan crafted gear.'
  ],
  [
    '/saga-tracker',
    'DDO Saga Tracker | YourDDO',
    'Track DDO saga progress, quests, and turn-ins with the YourDDO Saga Tracker.'
  ],
  [
    '/cauldron-of-cadence',
    'Cauldron of Cadence | YourDDO',
    'Look up Cauldron of Cadence items, effects, and set bonus associations in DDO.'
  ],
  [
    '/dinosaur-bone',
    'Dinosaur Bone Crafting | YourDDO',
    'Explore Dinosaur Bone crafting ingredients, item options, and upgrade paths.'
  ],
  [
    '/green-steel',
    'Heroic Green Steel | YourDDO',
    'Build and compare Heroic Green Steel recipes and ingredient requirements.'
  ],
  [
    '/legendary-green-steel',
    'Legendary Green Steel | YourDDO',
    'Build and compare Legendary Green Steel recipes and ingredient requirements.'
  ],
  [
    '/alchemical',
    'Alchemical Crafting | YourDDO',
    'Plan Original and Legendary Alchemical upgrades, compare their effects, and calculate the materials for each crafting stage.'
  ],
  [
    '/slave-lords',
    'Slave Lords Crafting | YourDDO',
    'Plan Heroic and Legendary Slave Lords upgrades, preview set bonuses, and calculate the materials for your equipment.'
  ],
  [
    '/thunder-forged',
    'Thunder-Forged Crafting | YourDDO',
    'Plan DDO Thunder-Forged weapons and Flawless Shadowscale armor. Preview Magma Forge upgrades and total the ingredients for your build.'
  ],
  [
    '/incredible-potential',
    'Incredible Potential | YourDDO',
    'Plan Incredible Potential item upgrades, materials, and results.'
  ],
  [
    '/nearly-complete',
    'Nearly Complete | YourDDO',
    'Review Nearly Complete crafting choices and Duergar Completion Forge requirements.'
  ],
  [
    '/nearly-finished',
    'Nearly Finished | YourDDO',
    'Track Nearly Finished crafting choices, upgrade paths, and item outcomes.'
  ],
  [
    '/viktranium-experiment',
    'Viktranium Experiment | YourDDO',
    'Work through the Viktranium Experiment crafting system and item options.'
  ],
  [
    '/monastery-of-the-scorpion',
    'Monastery of the Scorpion / Toxic Treatment | YourDDO',
    'Solve the 4 × 5 puzzle in Monastery of the Scorpion and Toxic Treatment.'
  ],
  ['/reavers-fate', "Reaver's Fate | YourDDO", "Use the Reaver's Fate puzzle helper for faster DDO puzzle solving."],
  [
    '/the-shadow-crypt',
    'DDO Shadow Crypt Route Guide | YourDDO',
    'Use the color of the first east room to find your path through The Shadow Crypt. Follow a 12-gear route or get separate directions for each group on an 8-gear duo run.'
  ],
  [
    '/the-shroud',
    'DDO Shroud Puzzle Solver | YourDDO',
    'Solve the tile puzzles in The Shroud and The Codex and the Shroud. Choose your board, match the lit tiles, and see which tiles to press.'
  ],
  ['/total-chaos', 'Total Chaos | YourDDO', 'Use the Total Chaos puzzle helper for quicker DDO puzzle solving.']
] as const

const toSeoConfig = ([path, title, description]: (typeof ROUTE_SEO_DATA)[number]): SeoConfig => ({
  path,
  title,
  description
})

export const ROUTE_SEO: SeoConfig[] = ROUTE_SEO_DATA.map(toSeoConfig)

export const routeAliases = [
  { path: '/the-key-to-the-mythal', target: '/reavers-fate' },
  { path: '/toxic-treatment', target: '/monastery-of-the-scorpion' }
] as const

export const notFoundSeo: SeoConfig = {
  title: 'Page not found | YourDDO',
  description:
    'This page could not be found. Visit the YourDDO homepage to browse crafting tools, planners, and puzzle solvers.',
  noIndex: true
}

const seoRoutes = [
  ...ROUTE_SEO.map((seo) => ({ path: seo.path, seo })),
  ...routeAliases.map(({ path, target }) => ({ path, seo: ROUTE_SEO.find((route) => route.path === target) }))
]

export const resolveSeo = (pathname: string): SeoConfig =>
  matchRoutes(seoRoutes, { pathname })?.[0]?.route.seo ?? notFoundSeo

export const normalizeCanonicalPath = (path: string) => {
  if (path === '/') return ''

  let normalized = path
  while (normalized.length > 1 && normalized.endsWith('/')) {
    normalized = normalized.slice(0, -1)
  }

  return normalized
}

export const buildStructuredData = (origin: string, seo: SeoConfig, canonicalUrl: string): Record<string, unknown> => ({
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Organization',
      '@id': `${origin}#organization`,
      name: SITE_NAME,
      url: origin,
      logo: `${origin}/web-app-manifest-512x512.png`
    },
    {
      '@type': 'WebSite',
      '@id': `${origin}#website`,
      name: SITE_NAME,
      url: origin,
      description: DEFAULT_DESCRIPTION,
      publisher: {
        '@id': `${origin}#organization`
      }
    },
    {
      '@type': seo.pageType ?? 'WebPage',
      mainEntity: seo.mainEntity,
      breadcrumb: seo.breadcrumb,
      '@id': `${canonicalUrl}#webpage`,
      name: seo.title,
      description: seo.description,
      url: canonicalUrl,
      isPartOf: {
        '@id': `${origin}#website`
      },
      about: {
        '@id': `${origin}#organization`
      }
    },
    ...(seo.pageType
      ? []
      : [
          {
            '@type': 'WebApplication',
            '@id': `${canonicalUrl}#application`,
            name: SITE_NAME,
            url: canonicalUrl,
            description: seo.description,
            applicationCategory: 'UtilitiesApplication',
            operatingSystem: 'Web',
            isPartOf: {
              '@id': `${origin}#website`
            }
          }
        ])
  ]
})
