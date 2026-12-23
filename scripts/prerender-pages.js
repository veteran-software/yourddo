import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const rootDir = fileURLToPath(new URL('..', import.meta.url))
const distDir = path.join(rootDir, 'dist')
const ssrBundlePath = path.join(rootDir, 'dist-ssr', 'entry-server.js')
const templatePath = path.join(distDir, 'index.html')

const escapeHtml = (value) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')

const escapeRegExp = (value) => {
  const specials = new Set(['\\', '^', '$', '.', '*', '+', '?', '(', ')', '[', ']', '{', '}', '|'])
  let escaped = ''

  for (const char of value) {
    if (specials.has(char)) {
      escaped += `\\${char}`
    } else {
      escaped += char
    }
  }

  return escaped
}

const replaceOrInsert = (html, pattern, replacement) => {
  if (pattern.test(html)) {
    return html.replace(pattern, () => replacement)
  }

  return html.replace('</head>', () => `${replacement}\n</head>`)
}

const upsertMetaName = (html, name, content) => {
  const pattern = new RegExp(String.raw`<meta\s+name="${escapeRegExp(name)}"[^>]*>`, 'i')
  const replacement = `<meta name="${name}" content="${escapeHtml(content)}"/>`

  return replaceOrInsert(html, pattern, replacement)
}

const upsertMetaProperty = (html, property, content) => {
  const pattern = new RegExp(String.raw`<meta\s+property="${escapeRegExp(property)}"[^>]*>`, 'i')
  const replacement = `<meta property="${property}" content="${escapeHtml(content)}"/>`

  return replaceOrInsert(html, pattern, replacement)
}

const upsertCanonical = (html, href) => {
  const pattern = /<link\s+rel="canonical"[^>]*>/
  const replacement = `<link rel="canonical" href="${escapeHtml(href)}"/>`

  return replaceOrInsert(html, pattern, replacement)
}

const escapeJsonLd = (value) =>
  JSON.stringify(value)
    .replaceAll('<', String.raw`\u003c`)
    .replaceAll('>', String.raw`\u003e`)
    .replaceAll('&', String.raw`\u0026`)
    .replaceAll('\u2028', String.raw`\u2028`)
    .replaceAll('\u2029', String.raw`\u2029`)

const upsertTitle = (html, title) => html.replace(/<title>.*?<\/title>/is, () => `<title>${escapeHtml(title)}</title>`)

const addRouteAssets = (template, manifest, entry) => {
  const seen = new Set()
  const links = new Map()
  const visit = (key) => {
    if (seen.has(key)) return
    seen.add(key)
    const chunk = manifest[key]
    if (!chunk) throw new Error('Missing build assets for ' + key)
    for (const dependency of chunk.imports ?? []) visit(dependency)
    for (const css of chunk.css ?? []) links.set(css, 'stylesheet')
    links.set(chunk.file, 'modulepreload')
  }
  if (entry) visit(entry)
  const tags = [...links].flatMap(([asset, rel]) =>
    template.includes(`href="/${asset}"`) ? [] : [`<link rel="${rel}" href="/${escapeHtml(asset)}"/>`]
  )
  return template.replace('</head>', [...tags, '</head>'].join('\n'))
}

const buildHtml = (template, manifest, prerender) => {
  let html = addRouteAssets(template, manifest, prerender.assetEntry)
  html = upsertTitle(html, prerender.title)
  html = upsertMetaName(html, 'description', prerender.description)
  html = upsertMetaName(html, 'robots', prerender.robots)
  html = upsertMetaProperty(html, 'og:site_name', prerender.siteName)
  html = upsertMetaProperty(html, 'og:title', prerender.title)
  html = upsertMetaProperty(html, 'og:description', prerender.description)
  html = upsertMetaProperty(html, 'og:type', 'website')
  if (prerender.canonicalUrl) html = upsertMetaProperty(html, 'og:url', prerender.canonicalUrl)
  html = upsertMetaProperty(html, 'og:image', prerender.image.url)
  if (prerender.image.width && prerender.image.height) {
    html = upsertMetaProperty(html, 'og:image:width', String(prerender.image.width))
    html = upsertMetaProperty(html, 'og:image:height', String(prerender.image.height))
  } else {
    html = html.replace(/<meta\s+property="og:image:(width|height)"[^>]*>/gi, '')
  }
  html = upsertMetaProperty(html, 'og:image:alt', prerender.image.alt)
  html = upsertMetaName(html, 'twitter:card', 'summary_large_image')
  html = upsertMetaName(html, 'twitter:title', prerender.title)
  html = upsertMetaName(html, 'twitter:description', prerender.description)
  html = upsertMetaName(html, 'twitter:image', prerender.image.url)
  html = upsertMetaName(html, 'twitter:image:alt', prerender.image.alt)
  if (prerender.canonicalUrl) html = upsertCanonical(html, prerender.canonicalUrl)
  if (prerender.structuredData)
    html = replaceOrInsert(
      html,
      /<script\s+id="structured-data"\s+type="application\/ld\+json">.*?<\/script>/is,
      `<script id="structured-data" type="application/ld+json">${escapeJsonLd(prerender.structuredData)}</script>`
    )
  html = html.replace(/<div id="root"><\/div>/, () => `<div id="root">${prerender.html}</div>`)

  return html
}

const writeRouteHtml = async (routePath, html) => {
  const outputPath =
    routePath === '/' ? path.join(distDir, 'index.html') : path.join(distDir, routePath.slice(1), 'index.html')
  await mkdir(path.dirname(outputPath), { recursive: true })
  await writeFile(outputPath, html, 'utf8')
  // Static hosts resolve /tool and /tool/ through different files.
  // A slug named "index" shares its .html alias with the gallery's directory index.
  if (routePath !== '/' && !routePath.endsWith('/index'))
    await writeFile(path.join(distDir, routePath.slice(1) + '.html'), html, 'utf8')
}

const main = async () => {
  const template = await readFile(templatePath, 'utf8')
  const manifest = JSON.parse(await readFile(path.join(distDir, '.vite', 'manifest.json'), 'utf8'))
  const { render, ROUTE_SEO, routeAliases, themeRoutes } = await import(pathToFileURL(ssrBundlePath).href)
  const origin =
    process.env.AWS_BRANCH === 'develop'
      ? 'https://develop.yourddo.com'
      : process.env.SITE_URL || process.env.VITE_SITE_URL || 'https://yourddo.com'

  const routes = [...ROUTE_SEO, ...themeRoutes]
  const canonicalUrls = await Promise.all(
    routes.map(async ({ path: routePath, noIndex }) => {
      const prerender = await render(routePath, origin)
      const html = buildHtml(template, manifest, prerender)
      await writeRouteHtml(routePath, html)
      return noIndex ? undefined : prerender.canonicalUrl
    })
  )

  const sitemap = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...Array.from(new Set(canonicalUrls.filter(Boolean)), (url) => `  <url><loc>${escapeHtml(url)}</loc></url>`),
    '</urlset>',
    ''
  ].join('\n')
  await writeFile(path.join(distDir, 'sitemap.xml'), sitemap, 'utf8')

  await Promise.all(
    routeAliases.map(async ({ path: alias, target }) =>
      writeRouteHtml(alias, buildHtml(template, manifest, await render(target, origin)))
    )
  )
  await writeFile(
    path.join(distDir, '404.html'),
    buildHtml(template, manifest, await render('/404.html', origin)),
    'utf8'
  )

  console.log(`Prerendered ${routes.length} routes, ${routeAliases.length} aliases, and 404.html`)
}

try {
  await main()
} catch (error) {
  console.error(error)
  process.exitCode = 1
}
