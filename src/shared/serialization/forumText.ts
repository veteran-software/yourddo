export const escapeBbCode = (value: string): string => value.replaceAll('[', '&#91;').replaceAll(']', '&#93;')

export const escapeMarkdown = (value: string): string => value.replace(/[\\`*_~]/g, String.raw`\$&`)

// Keep sections and rows together when they fit.
export function splitMessages(blocks: string[], limit: number) {
  const messages: string[] = []
  let part = ''
  for (const block of blocks) {
    if (part && part.length + 2 + block.length <= limit) {
      part += '\n\n' + block
      continue
    }
    if (part) messages.push(part)
    part = splitBlock(block, limit, messages)
  }
  if (part) messages.push(part)
  return messages
}

function splitBlock(block: string, limit: number, messages: string[]) {
  let part = ''
  for (let line of block.split('\n')) {
    if (part && part.length + 1 + line.length > limit) {
      messages.push(part)
      part = ''
    }
    while (line.length > limit) {
      const cut = /[\uD800-\uDBFF]/.test(line[limit - 1]) ? limit - 1 : limit
      messages.push(line.slice(0, cut))
      line = line.slice(cut)
    }
    part = part ? part + '\n' + line : line
  }
  return part
}
