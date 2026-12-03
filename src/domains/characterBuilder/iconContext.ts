import { createContext } from 'react'
import type { Catalog } from './catalog'
export type CharacterArtwork = Awaited<ReturnType<Catalog['loadArtwork']>>
export const CharacterIcons = createContext<CharacterArtwork | undefined>(undefined)
