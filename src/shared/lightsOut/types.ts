export interface Config {
  rows: number
  cols: number
  mask: boolean[][]
  pressRemoved?: boolean
  wrap?: boolean
}

export type Board = number[][]
export type Presses = number[][] | null
