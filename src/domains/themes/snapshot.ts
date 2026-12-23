import type { Theme } from './catalog'

declare const YOURDDO_THEME_SNAPSHOT: { themes: Theme[]; images: Record<string, string> } | null
export const snapshot = typeof YOURDDO_THEME_SNAPSHOT === 'undefined' ? null : YOURDDO_THEME_SNAPSHOT
