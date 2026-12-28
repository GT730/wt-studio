/**
 * Concrete-syntax parser and span editor for War Thunder / Dagor .blk files.
 *
 * The editor keeps the original text and replaces only the value span that was
 * actually edited. Comments, whitespace, indentation, key order, duplicate
 * keys/blocks and newline style are therefore preserved. This parser is
 * deliberately error tolerant: malformed lines are reported in `errors` while
 * the rest of the document remains inspectable.
 */

export interface BlkError {
  line: number
  start: number
  message: string
}

export interface BlkPropertyNode {
  kind: 'property'
  id: string
  name: string
  type: string
  valueRaw: string
  /** Absolute JS-string offsets in the body text (BOM is stored separately). */
  start: number
  end: number
  valueStart: number
  valueEnd: number
  line: number
  parentPath: string
  /** true when the value is a quoted string. */
  quoted: boolean
  raw: string
}

export interface BlkBlockNode {
  kind: 'block'
  id: string
  name: string
  nameRaw: string
  line: number
  start: number
  openBrace: number
  closeBrace: number
  end: number
  parentPath: string
  path: string
  children: BlkEntry[]
  childBlocks: BlkBlockNode[]
  properties: BlkPropertyNode[]
}

export interface BlkIncludeNode {
  kind: 'include'
  id: string
  pathText: string
  line: number
  start: number
  end: number
  raw: string
}

export type BlkEntry = BlkPropertyNode | BlkBlockNode | BlkIncludeNode

export interface BlkDocument {
  text: string
  newline: '\r\n' | '\n' | '\r'
  nodes: BlkEntry[]
  blocks: BlkBlockNode[]
  properties: BlkPropertyNode[]
  errors: BlkError[]
  hasFinalNewline: boolean
}

interface LineInfo {
  start: number
  end: number // before newline
  next: number // after newline
  line: number
  text: string
}

function lineInfos(text: string): LineInfo[] {
  const out: LineInfo[] = []
  let pos = 0
  let line = 1
  while (pos < text.length) {
    let end = pos
    while (end < text.length && text[end] !== '\r' && text[end] !== '\n') end++
    let next = end
    if (next < text.length) {
      if (text[next] === '\r' && text[next + 1] === '\n') next += 2
      else next += 1
    }
    out.push({ start: pos, end, next, line, text: text.slice(pos, end) })
    pos = next
    line++
  }
  if (text.length === 0) return []
  return out
}

/** Returns the first `//` outside quotes, or -1. */
export function findCommentStart(text: string): number {
  let quote: string | null = null
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quote) {
      if (c === '\\') { i++; continue }
      if (c === quote) quote = null
    } else if (c === '"' || c === "'") {
      quote = c
    } else if (c === '/' && text[i + 1] === '/') {
      return i
    }
  }
  return -1
}

/** Finds a char outside quotes (and outside // comments). */
export function findOutside(text: string, wanted: string): number {
  let quote: string | null = null
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quote) {
      if (c === '\\') { i++; continue }
      if (c === quote) quote = null
    } else if (c === '"' || c === "'") {
      quote = c
    } else if (c === '/' && text[i + 1] === '/') {
      return -1
    } else if (c === wanted) {
      return i
    }
  }
  return -1
}

function unquoteName(raw: string): { name: string; nameRaw: string } {
  const trimmed = raw.trim()
  if (trimmed.length >= 2 && trimmed[0] === '"' && trimmed[trimmed.length - 1] === '"') {
    return { name: trimmed.slice(1, -1).replace(/\\"/g, '"'), nameRaw: trimmed }
  }
  return { name: trimmed, nameRaw: trimmed }
}

export function detectNewline(text: string): '\r\n' | '\n' | '\r' {
  const i = text.indexOf('\n')
  if (i >= 0) return text[i - 1] === '\r' ? '\r\n' : '\n'
  if (text.includes('\r')) return '\r'
  return '\n'
}

export function parseBlk(text: string): BlkDocument {
  const lines = lineInfos(text)
  const errors: BlkError[] = []
  const nodes: BlkEntry[] = []
  const blocks: BlkBlockNode[] = []
  const properties: BlkPropertyNode[] = []
  const stack: BlkBlockNode[] = []
  let seq = 0

  const addEntry = (entry: BlkEntry): void => {
    const parent = stack[stack.length - 1]
    if (parent) parent.children.push(entry)
    else nodes.push(entry)
  }

  for (const ln of lines) {
    const lineText = ln.text
    const trimmed = lineText.trim()
    if (!trimmed) continue
    if (trimmed.startsWith('//')) continue

    const commentAt = findCommentStart(lineText)
    const code = commentAt >= 0 ? lineText.slice(0, commentAt) : lineText
    const codeTrim = code.trim()
    if (!codeTrim) continue

    // A bare closing brace.
    if (codeTrim === '}') {
      const block = stack.pop()
      if (!block) {
        errors.push({ line: ln.line, start: ln.start + lineText.indexOf('}'), message: '多余的 }' })
        continue
      }
      const bracePos = ln.start + (commentAt >= 0 ? code.lastIndexOf('}') : lineText.lastIndexOf('}'))
      block.closeBrace = bracePos
      block.end = commentAt >= 0 ? ln.start + lineText.trimEnd().length : ln.end
      continue
    }

    // Opening brace outside quotes: a block header. We only accept it when
    // the remainder after `{` is empty (apart from a trailing comment).
    const braceAt = findOutside(lineText, '{')
    if (braceAt >= 0) {
      const before = lineText.slice(0, braceAt).trim()
      const after = code.slice(braceAt + 1).trim()
      if (!before) {
        errors.push({ line: ln.line, start: ln.start + braceAt, message: '块缺少名称' })
        continue
      }
      if (after) {
        errors.push({ line: ln.line, start: ln.start + braceAt, message: '块头后存在无法识别的内容' })
        continue
      }
      const { name, nameRaw } = unquoteName(before)
      const parent = stack[stack.length - 1]
      const parentPath = parent ? parent.path : ''
      let path = parentPath ? parentPath + '/' + name : name
      // Keep block paths unique when the same block name repeats.
      while (blocks.some((b) => b.path === path)) path += '#'
      const block: BlkBlockNode = {
        kind: 'block',
        id: `b${seq++}`,
        name,
        nameRaw,
        line: ln.line,
        start: ln.start + lineText.indexOf(before),
        openBrace: ln.start + braceAt,
        closeBrace: -1,
        end: ln.next,
        parentPath,
        path,
        children: [],
        childBlocks: [],
        properties: []
      }
      addEntry(block)
      blocks.push(block)
      if (parent) parent.childBlocks.push(block)
      stack.push(block)
      continue
    }

    // include "..."
    if (/^include\b/.test(codeTrim)) {
      const m = /^include\s+["']([^"']*)["']/.exec(codeTrim)
      if (!m) {
        errors.push({ line: ln.line, start: ln.start, message: 'include 语法不正确' })
        continue
      }
      addEntry({
        kind: 'include',
        id: `i${seq++}`,
        pathText: m[1],
        line: ln.line,
        start: ln.start + lineText.indexOf('include'),
        end: ln.start + lineText.trimEnd().length,
        raw: lineText
      })
      continue
    }

    // property: name:type=value (type is optional for a few legacy files)
    const eq = findOutside(lineText, '=')
    if (eq < 0) {
      errors.push({ line: ln.line, start: ln.start, message: `无法识别的语句：${codeTrim.slice(0, 60)}` })
      continue
    }
    const left = lineText.slice(0, eq).trim()
    const colon = findOutside(left, ':')
    let nameRaw: string
    let type: string
    if (colon >= 0) {
      nameRaw = left.slice(0, colon).trim()
      type = left.slice(colon + 1).trim()
    } else {
      nameRaw = left
      type = ''
    }
    if (!nameRaw || /\s/.test(nameRaw) && !/^".*"$/.test(nameRaw)) {
      errors.push({ line: ln.line, start: ln.start, message: `属性名不正确：${left.slice(0, 60)}` })
      continue
    }
    if (!type) type = ''

    // Value: after '='; strip leading/trailing spaces and the inline comment.
    let valueStart = ln.start + eq + 1
    while (valueStart < ln.end && (text[valueStart] === ' ' || text[valueStart] === '\t')) valueStart++
    let valueEnd: number
    if (commentAt >= 0) {
      valueEnd = ln.start + commentAt
      // commentAt is relative to the line text.
    } else {
      valueEnd = ln.end
    }
    while (valueEnd > valueStart && (text[valueEnd - 1] === ' ' || text[valueEnd - 1] === '\t')) valueEnd--
    const valueRaw = text.slice(valueStart, valueEnd)
    if (!valueRaw) {
      errors.push({ line: ln.line, start: valueStart, message: `属性 ${nameRaw} 缺少值` })
      continue
    }
    const quoted = valueRaw.length >= 2 && valueRaw[0] === '"' && valueRaw[valueRaw.length - 1] === '"'
    const parent = stack[stack.length - 1]
    const name = unquoteName(nameRaw).name
    const prop: BlkPropertyNode = {
      kind: 'property',
      id: `p${seq++}`,
      name,
      type,
      valueRaw,
      start: ln.start + lineText.search(/\S/),
      end: ln.start + lineText.trimEnd().length,
      valueStart,
      valueEnd,
      line: ln.line,
      parentPath: parent ? parent.path : '',
      quoted,
      raw: lineText
    }
    addEntry(prop)
    properties.push(prop)
    if (parent) parent.properties.push(prop)
  }

  for (const open of stack) {
    errors.push({ line: open.line, start: open.start, message: `块 ${open.name} 缺少 }` })
    open.closeBrace = text.length
    open.end = text.length
  }

  return {
    text,
    newline: detectNewline(text),
    nodes,
    blocks,
    properties,
    errors,
    hasFinalNewline: /[\r\n]$/.test(text)
  }
}

/** True when the value is a quoted string; decodes escapes for the UI. */
export function decodeBlkValue(prop: Pick<BlkPropertyNode, 'type' | 'valueRaw' | 'quoted'>): string {
  if (prop.type === 't') {
    if (prop.quoted) {
      return prop.valueRaw.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\')
    }
    return prop.valueRaw
  }
  return prop.valueRaw.trim()
}

/** Encode a user-entered value for a property type. */
export function encodeBlkValue(type: string, value: string): string {
  if (type === 't') {
    return '"' + value.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'
  }
  return value.trim()
}

/** Replace only one property's value span, returning new text. */
export function replaceBlkValue(text: string, prop: Pick<BlkPropertyNode, 'valueStart' | 'valueEnd'>, newRaw: string): string {
  if (prop.valueStart < 0 || prop.valueEnd > text.length) throw new Error('属性位置超出文本范围')
  return text.slice(0, prop.valueStart) + newRaw + text.slice(prop.valueEnd)
}

function findBlockByPath(doc: BlkDocument, blockPath: string): BlkBlockNode | undefined {
  const parts = blockPath.split('/').filter(Boolean)
  let current: BlkBlockNode | undefined
  for (const part of parts) {
    const candidates = current ? current.childBlocks : doc.blocks.filter((b) => !b.parentPath)
    current = candidates.find((b) => b.name === part)
    if (!current) return undefined
  }
  return current
}

function blockIndent(text: string, block: BlkBlockNode): string {
  const first = block.properties[0] ?? block.childBlocks[0]
  if (first) {
    const ls = text.lastIndexOf('\n', first.start - 1) + 1
    const prefix = text.slice(ls, first.start)
    const m = /^[ \t]*/.exec(prefix)
    if (m) return m[0]
  }
  const closeLineStart = text.lastIndexOf('\n', block.closeBrace - 1) + 1
  const closePrefix = text.slice(closeLineStart, block.closeBrace)
  const m = /^[ \t]*/.exec(closePrefix)
  return (m ? m[0] : '') + '  '
}

export interface SetPropertyResult {
  text: string
  changed: boolean
  prop?: BlkPropertyNode
  createdBlock?: boolean
  createdProperty?: boolean
}

/**
 * Find a block by slash path and set a property. If it is absent, append it
 * at the end of the block, matching the indentation of its nearest sibling.
 * If the block itself is absent, append it at end of file.
 */
export function setBlkProperty(
  text: string,
  blockPath: string,
  propertyName: string,
  type: string,
  value: string
): SetPropertyResult {
  const token = encodeBlkValue(type, value)
  const doc = parseBlk(text)
  if (doc.errors.length) throw new Error(`BLK 当前存在语法错误（第 ${doc.errors[0].line} 行）：${doc.errors[0].message}`)
  let block = findBlockByPath(doc, blockPath)
  const nl = doc.newline
  if (!block) {
    let prefix = text
    if (prefix.length > 0 && !/[\r\n]$/.test(prefix)) prefix += nl
    const indent = '  '
    const newBlock = `${blockPath}{${nl}${indent}${propertyName}:${type}=${token}${nl}}${nl}`
    return { text: prefix + newBlock, changed: true, createdBlock: true, createdProperty: true }
  }
  let prop = block.properties.find((p) => p.name === propertyName)
  if (prop) {
    if (prop.valueRaw === token) return { text, changed: false, prop }
    // Keep the original spaces around `=` and trailing comment untouched.
    const next = replaceBlkValue(text, prop, token)
    const reparsed = parseBlk(next)
    return { text: next, changed: true, prop: reparsed.properties.find((p) => p.start === prop!.start) ?? prop }
  }
  // Insert before the closing-brace line, not inside a trailing comment.
  const closeLineStart = text.lastIndexOf('\n', block.closeBrace - 1) + 1
  const beforeClose = text.slice(closeLineStart, block.closeBrace)
  // The close brace line may have indentation. Insert at the start of that line.
  const insertPos = closeLineStart
  let prefix = text.slice(0, insertPos)
  if (prefix.length > 0 && !/[\r\n]$/.test(prefix)) prefix += nl
  const indent = blockIndent(text, block)
  const line = `${indent}${propertyName}:${type}=${token}${nl}`
  const next = prefix + line + text.slice(insertPos)
  // blockIndent already includes indentation; if the line start is used as
  // insertion point, text.slice(insertPos) starts at the closing brace indentation.
  const reparsed = parseBlk(next)
  return { text: next, changed: true, createdProperty: true, prop: reparsed.properties.find((p) => p.name === propertyName && p.line === block.line + block.properties.length + 1) }
}

export function getBlkProperty(doc: BlkDocument, blockPath: string, propertyName: string): BlkPropertyNode | undefined {
  const block = findBlockByPath(doc, blockPath)
  if (block) return block.properties.find((p) => p.name === propertyName)
  if (!blockPath) return doc.properties.find((p) => !p.parentPath && p.name === propertyName)
  return undefined
}

export function truthyBlk(value: string): boolean {
  return /^(yes|true|1)$/i.test(value.trim())
}

/** Replace CRLF/LF in a text inserted by a user while respecting the file style. */
export function normalizeBlkNewlines(text: string, newline: string): string {
  return text.replace(/\r\n|\r|\n/g, newline)
}
