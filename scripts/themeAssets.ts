import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import type { Plugin } from 'vite'
import { loadCatalog } from '../src/domains/themes/catalog.ts'
import { fetchResponse } from '../src/shared/data/cdn.ts'

// Both Vite builds must use the same releases, even if a theme is published mid-build.
export function themeAssets(): Plugin {
  let snapshot: string | undefined
  const filename = '.vite/theme-catalog.json'
  const files = new Map<string, Buffer>()
  return {
    name: 'theme-assets',
    apply: 'build',
    async config(config) {
      if (config.build?.ssr) {
        return { define: { YOURDDO_THEME_SNAPSHOT: await readFile('dist/' + filename, 'utf8') } }
      }
      const sharp = (await import('sharp')).default
      const images: Record<string, string> = {}
      try {
        const themes = await loadCatalog(AbortSignal.timeout(15000))
        for (const theme of themes) {
          const src = theme.latest.previews[0]
          if (!src || images[src]) continue
          try {
            const response = await fetchResponse(src, 'Theme preview', {
              signal: AbortSignal.timeout(30000),
              redirect: 'error'
            })
            const input = sharp(await response.arrayBuffer()).autoOrient()
            const thumb = await input
              .clone()
              .resize(1100, 1300, { fit: 'inside', withoutEnlargement: true })
              .webp({ quality: 86 })
              .toBuffer()
            const social = await input.resize(1200, 630, { position: 'top' }).jpeg({ quality: 88 }).toBuffer()
            const base = 'assets/theme-' + createHash('sha256').update(thumb).update(social).digest('hex').slice(0, 16)
            files.set(base + '.webp', thumb)
            files.set(base + '.jpg', social)
            images[src] = '/' + base
          } catch (error) {
            console.warn('Using original preview for ' + theme.slug, error)
          }
        }
        snapshot = JSON.stringify({ themes, images })
      } catch (error) {
        if (process.env.AWS_BRANCH || process.env.CI) throw error
        console.warn('Theme catalog unavailable. Local build will use runtime loading only.', error)
        snapshot = 'null'
      }
      return { define: { YOURDDO_THEME_SNAPSHOT: snapshot } }
    },
    generateBundle() {
      if (snapshot) this.emitFile({ type: 'asset', fileName: filename, source: snapshot })
      for (const [fileName, source] of files) this.emitFile({ type: 'asset', fileName, source })
    }
  }
}
