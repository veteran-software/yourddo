import { useEffect, useMemo } from 'react'
import { useLocation } from 'react-router-dom'
import { buildStructuredData, normalizeCanonicalPath, resolveSeo, type SeoConfig } from './seoConfig.ts'
import { SITE_NAME, SITE_ORIGIN, defaultPreview } from './siteMeta.ts'

const setMetaTagByName = (name: string, value: string) => {
  const selector = `meta[name="${name}"]`
  const tag = document.head.querySelector<HTMLMetaElement>(selector) ?? document.createElement('meta')

  if (!tag.isConnected) {
    tag.setAttribute('name', name)
    document.head.append(tag)
  }

  tag.content = value
}

const setMetaTagByProperty = (property: string, value: string) => {
  const selector = `meta[property="${property}"]`
  const tag = document.head.querySelector<HTMLMetaElement>(selector) ?? document.createElement('meta')

  if (!tag.isConnected) {
    tag.setAttribute('property', property)
    document.head.append(tag)
  }

  tag.content = value
}

const setLinkHref = (selector: string, href: string) => {
  const tag = document.head.querySelector<HTMLLinkElement>(selector) ?? document.createElement('link')

  if (!tag.isConnected) {
    tag.rel = 'canonical'
    document.head.append(tag)
  }

  tag.href = href
}

const setImageMeta = ({ url, alt, width, height }: NonNullable<SeoConfig['image']>) => {
  setMetaTagByProperty('og:image', url)
  if (width && height) {
    setMetaTagByProperty('og:image:width', String(width))
    setMetaTagByProperty('og:image:height', String(height))
  } else {
    document.head.querySelector('meta[property="og:image:width"]')?.remove()
    document.head.querySelector('meta[property="og:image:height"]')?.remove()
  }
  setMetaTagByProperty('og:image:alt', alt)
  setMetaTagByName('twitter:image', url)
  setMetaTagByName('twitter:image:alt', alt)
}

const setJsonLd = (id: string, data: Record<string, unknown>) => {
  const selector = `script#${id}[type="application/ld+json"]`
  const tag = document.head.querySelector<HTMLScriptElement>(selector) ?? document.createElement('script')

  if (!tag.isConnected) {
    tag.type = 'application/ld+json'
    tag.id = id
    document.head.append(tag)
  }

  tag.textContent = JSON.stringify(data)
}

const RouteSeo = ({ config }: Readonly<{ config?: SeoConfig }>) => {
  const location = useLocation()

  const seo = useMemo(() => {
    const base = config ?? resolveSeo(location.pathname)
    const isDevelop = typeof window !== 'undefined' && window.location.hostname.startsWith('develop.')

    return {
      ...base,
      noIndex: base.noIndex ?? isDevelop,
      canonicalPath: base.canonicalPath ?? base.path
    }
  }, [location.pathname, config])

  useEffect(() => {
    const origin = SITE_ORIGIN
    document.title = seo.title
    setMetaTagByName('description', seo.description)
    setMetaTagByName('robots', seo.noIndex ? 'noindex, nofollow' : 'index, follow')
    setMetaTagByProperty('og:site_name', SITE_NAME)
    setMetaTagByProperty('og:title', seo.title)
    setMetaTagByProperty('og:description', seo.description)
    setMetaTagByProperty('og:type', 'website')
    setMetaTagByName('twitter:card', 'summary_large_image')
    setMetaTagByName('twitter:title', seo.title)
    setMetaTagByName('twitter:description', seo.description)
    setImageMeta(seo.image ?? defaultPreview)
    if (seo.canonicalPath) {
      const canonicalUrl = origin + normalizeCanonicalPath(seo.canonicalPath)
      setMetaTagByProperty('og:url', canonicalUrl)
      setLinkHref('link[rel="canonical"]', canonicalUrl)
      setJsonLd('structured-data', buildStructuredData(origin, seo, canonicalUrl))
    } else {
      document.head.querySelector('meta[property="og:url"]')?.remove()
      document.head.querySelector('link[rel="canonical"]')?.remove()
      document.head.querySelector('script#structured-data')?.remove()
    }
  }, [seo])

  return null
}

export default RouteSeo
