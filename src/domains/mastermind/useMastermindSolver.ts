import { useEffect, useMemo, useState } from 'react'

export type Color = 1 | 2 | 3 | 4 | 5 | 6

export interface Feedback {
  black: number
  white: number
}

export interface Guess {
  code: Color[]
  feedback: Feedback
}

export interface FeedbackError {
  kind: 'input' | 'contradiction'
  error: string
}

export interface MastermindSolver {
  currentGuess: Color[]
  possibleCount: number
  guesses: Guess[]
  calculating: boolean
  finished: boolean
  reset: () => void
  submitFeedback: (feedback: Feedback) => FeedbackError | undefined
}

export const generateAllCodes = (): Color[][] => {
  const codes: Color[][] = []

  for (let a = 1 as Color; a <= 6; a = (a + 1) as Color) {
    for (let b = 1 as Color; b <= 6; b = (b + 1) as Color) {
      for (let c = 1 as Color; c <= 6; c = (c + 1) as Color) {
        for (let d = 1 as Color; d <= 6; d = (d + 1) as Color) {
          codes.push([a, b, c, d])
        }
      }
    }
  }

  return codes
}

export const getFeedback = (secret: Color[], guess: Color[]): Feedback => {
  let black = 0
  let white = 0
  const secretCounts: Record<Color, number> = {} as Record<Color, number>
  const guessCounts: Record<Color, number> = {} as Record<Color, number>

  for (let i = 0; i < 4; i++) {
    if (guess[i] === secret[i]) {
      black++
    } else {
      secretCounts[secret[i]] = (secretCounts[secret[i]] || 0) + 1
      guessCounts[guess[i]] = (guessCounts[guess[i]] || 0) + 1
    }
  }

  for (const value in guessCounts) {
    const color = Number(value) as Color
    if (secretCounts[color]) white += Math.min(guessCounts[color], secretCounts[color])
  }

  return { black, white }
}

export function* selectNextGuess(possible: Color[][], allCodes: Color[][]): Generator<void, Color[]> {
  const scoreMap = new Map<Color[], number>()
  let minWorst = Infinity

  for (const candidate of allCodes) {
    const buckets = new Map<string, number>()
    for (const secret of possible) {
      const feedback = getFeedback(secret, candidate)
      const key = `${String(feedback.black)}_${String(feedback.white)}`
      buckets.set(key, (buckets.get(key) ?? 0) + 1)
    }

    const worst = Math.max(...buckets.values())
    scoreMap.set(candidate, worst)
    if (worst < minWorst) minWorst = worst
    yield
  }

  const best = allCodes.filter((candidate) => scoreMap.get(candidate) === minWorst)
  const possibleBest = best.find((candidate) =>
    possible.some((code) => code.every((value, index) => value === candidate[index]))
  )

  return possibleBest ?? best[0]
}

const useMastermindSolver = (initialGuess: Color[] = [1, 1, 2, 2], maxAttempts = 10): MastermindSolver => {
  const allCodes = useMemo(() => generateAllCodes(), [])
  const [possible, setPossible] = useState(allCodes)
  const [guesses, setGuesses] = useState<Guess[]>([])
  const [currentGuess, setCurrentGuess] = useState(initialGuess)
  const [finished, setFinished] = useState(false)

  const [calculating, setCalculating] = useState(false)

  useEffect(() => {
    if (!calculating) return
    const search = selectNextGuess(possible, allCodes)
    function advance() {
      const deadline = performance.now() + 6
      do {
        const step = search.next()
        if (step.done) {
          setCurrentGuess(step.value)
          setCalculating(false)
          return
        }
      } while (performance.now() < deadline)
      timer = window.setTimeout(advance, 0)
    }
    let timer = window.setTimeout(advance, 0)
    return () => { window.clearTimeout(timer) }
  }, [calculating, possible, allCodes])

  const reset = () => {
    setCalculating(false)
    setPossible(allCodes)
    setGuesses([])
    setCurrentGuess(initialGuess)
    setFinished(false)
  }

  const submitFeedback = ({ black, white }: Feedback): FeedbackError | undefined => {
    if (calculating || finished) return
    if (black + white > 4) return { kind: 'input', error: 'Sum of black+white cannot exceed 4.' }

    const nextPossible = possible.filter((code) => {
      const trial = getFeedback(code, currentGuess)
      return trial.black === black && trial.white === white
    })

    if (nextPossible.length === 0) return { kind: 'contradiction', error: 'Inconsistent feedback – no codes remain.' }

    const nextGuesses = [...guesses, { code: currentGuess, feedback: { black, white } }]
    setGuesses(nextGuesses)

    setPossible(nextPossible)
    if (nextPossible.length === 1) setCurrentGuess(nextPossible[0])
    if (nextPossible.length === 1 || nextGuesses.length >= maxAttempts) {
      setFinished(true)
      return undefined
    }

    setCalculating(true)
    return undefined
  }

  return {
    currentGuess,
    calculating,
    possibleCount: possible.length,
    guesses,
    finished,
    reset,
    submitFeedback
  }
}

export default useMastermindSolver
