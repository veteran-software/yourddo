export function encodeCraftingChoices(base: number, recipes: readonly number[]) {
  return '1.' + btoa([base, ...recipes].join(',')).replace(/={1,2}$/, '')
}

export function decodeCraftingChoices(token: string) {
  const encoded = /^1\.([A-Za-z0-9]+)$/.exec(token)?.[1]
  if (!encoded) return undefined
  try {
    const decoded = atob(encoded)
    if (!/^\d+(,\d+)*$/.test(decoded)) return undefined
    const [base, ...recipes] = decoded.split(',').map(Number)
    if ([base, ...recipes].every(Number.isSafeInteger)) return { base, recipes }
  } catch {
    return undefined
  }
}
