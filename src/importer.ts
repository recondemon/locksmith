type ImportEntry = { name: string, value: string }

const maxBytes = 256 * 1024
const maxEntries = 200

function invalid(line: number): never {
  throw new Error('Check the assignment on line ' + line + '.')
}

// Quotes may span lines. Keep the original line endings and never interpret
// substitutions, file paths or commands. Single quotes preserve backslashes.
function quotedValue(lines: string[], start: number, raw: string) {
  const quote = raw[0]
  let value = ''
  for (let row = start; row < lines.length; row++) {
    const part = row === start ? raw.slice(1) : lines[row]
    for (let i = 0; i < part.length; i++) {
      const char = part[i]
      if (char === quote) {
        const rest = part.slice(i + 1).trimStart()
        if (rest && !rest.startsWith('#')) invalid(row + 1)
        return { value, row }
      }
      if (quote === '"' && char === '\\') {
        const next = part[++i]
        if (next === 'n') value += '\n'
        else if (next === 'r') value += '\r'
        else if (next === 't') value += '\t'
        else if (next === '"' || next === '\\') value += next
        else invalid(row + 1)
      } else {
        value += char
      }
    }
  }
  invalid(start + 1)
}

function plainValue(raw: string, line: number) {
  const hash = raw.indexOf('#')
  // Some dotenv readers truncate a literal '#' in a password. Require
  // quoting in that case, while allowing a whitespace-separated comment.
  if (hash > 0 && !/[ \t]/.test(raw[hash - 1])) invalid(line)
  const value = (hash < 0 ? raw : raw.slice(0, hash)).trimEnd()
  if (value.startsWith('`') || value.endsWith('\\')) invalid(line)
  return value
}

export function parseImport(text: string, mode: 'env' | 'file', filename: string, options = { skipEmpty: false }): ImportEntry[] {
  if (text.length > maxBytes || new TextEncoder().encode(text).length > maxBytes) {
    throw new Error('Choose a file of 256 KiB or less.')
  }
  if (!text.trim() || /[\0\uD800-\uDFFF]/u.test(text)) {
    throw new Error('Choose a nonempty UTF-8 text file.')
  }
  if (mode === 'file') return [{ name: filename, value: text }]

  const lines = text.replace(/^\uFEFF/, '').match(/[^\r\n]*(?:\r\n?|\n|$)/g) ?? []
  const entries: ImportEntry[] = []
  const names = new Set<string>()
  for (let row = 0; row < lines.length; row++) {
    const line = row + 1
    const source = lines[row]
    if (/^[ \t]*(?:#|[\r\n]|$)/.test(source)) continue
    const prefix = /^[ \t]*(?:export[ \t]+)?([A-Za-z_][A-Za-z0-9_]*)[ \t]*=[ \t]*/.exec(source)
    if (!prefix) invalid(line)
    const name = prefix[1]
    if (names.has(name)) throw new Error('Duplicate variable on line ' + line + '.')
    if (entries.length >= maxEntries) throw new Error('Import up to 200 entries at a time.')

    const raw = source.slice(prefix[0].length)
    let value: string
    if (raw.startsWith('"') || raw.startsWith("'")) {
      const result = quotedValue(lines, row, raw)
      value = result.value
      row = result.row
    } else {
      value = plainValue(raw, line)
    }
    names.add(name)
    if (!value && options.skipEmpty) continue
    if (!value) invalid(line)
    entries.push({ name, value })
  }
  if (!entries.length) throw new Error('No assignments found.')
  return entries
}
