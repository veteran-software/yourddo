import { notFoundSeo, resolveSeo, type SeoConfig } from '../../shared/seo/seoConfig'
import { SITE_ORIGIN } from '../../shared/seo/siteMeta'
import type { Theme } from './catalog'
import { snapshot } from './snapshot'

const galleryUrl = SITE_ORIGIN + '/themes'

function breadcrumbs(theme?: Theme) {
  const links = [
    { name: 'YourDDO', item: SITE_ORIGIN },
    { name: 'UI Themes', item: galleryUrl }
  ]
  if (theme) links.push({ name: theme.name, item: galleryUrl + '/' + theme.slug })
  return {
    '@type': 'BreadcrumbList',
    itemListElement: links.map((link, i) => ({ '@type': 'ListItem', position: i + 1, ...link }))
  }
}

export function themeSeo(slug: string | undefined, themes?: Theme[]): SeoConfig {
  if (!slug)
    return {
      ...resolveSeo('/themes'),
      pageType: 'CollectionPage',
      breadcrumb: breadcrumbs(),
      mainEntity: themes && {
        '@type': 'ItemList',
        itemListElement: [...themes]
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((t, i) => ({
            '@type': 'ListItem',
            position: i + 1,
            name: t.name,
            url: galleryUrl + '/' + t.slug
          }))
      }
    }
  const theme = themes?.find((item) => item.slug === slug)
  if (!theme)
    return themes
      ? notFoundSeo
      : { title: 'DDO UI Theme | YourDDO', description: 'Preview and download a custom DDO UI skin.' }
  const { name, author, latest } = theme
  const description = `Download ${name} by ${author}. ${theme.description}`.replace(/\s+/g, ' ')
  const preview = latest.previews[0]
  const variant = snapshot?.images[preview]
  const alt = name + ' DDO interface skin by ' + author
  return {
    path: `/themes/${theme.slug}`,
    title: `${name} – DDO UI Skin | YourDDO`,
    description: description.length > 160 ? description.slice(0, 159).replace(/\s+\S*$/, '') + '…' : description,
    image: variant
      ? { url: SITE_ORIGIN + variant + '.jpg', alt, width: 1200, height: 630 }
      : preview
        ? { url: preview, alt }
        : undefined,
    pageType: 'WebPage',
    breadcrumb: breadcrumbs(theme),
    mainEntity: {
      '@type': 'CreativeWork',
      name,
      description: theme.description,
      url: galleryUrl + '/' + slug,
      author: { '@type': 'Person', name: author },
      version: latest.version,
      dateModified: latest.releasedAt,
      image: latest.previews.map((contentUrl) => ({ '@type': 'ImageObject', contentUrl })),
      encoding: {
        '@type': 'DataDownload',
        contentUrl: latest.download,
        encodingFormat: 'application/zip',
        contentSize: String(latest.sizeBytes) + ' bytes'
      }
    }
  }
}
