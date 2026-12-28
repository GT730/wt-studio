/**
 * CSV scanner/editor that keeps original raw bytes and field spans.
 *
 * War Thunder lang CSVs use semicolons and double quotes. They include quoted
 * fields with embedded CRLF, empty trailing fields, and occasionally bare LF
 * inside quoted values. A standard CSV writer would rewrite the whole file;
 * we only replace individual field spans so untouched text stays byte-identical.
 */

export interface FieldSpan {
  start: number
  end: number
  quoted: boolean
}

export interface CsvRecord {
  index: number
  rawStart: number
  rawEnd: number
  raw: string
  fields: string[]
  fieldSpans: FieldSpan[]
  line: number
}

export interface CsvParseError {
  code: string
  message: string
  offset: number
  line: number
}

export interface CsvDocument {
  text: string
  bom: boolean
  header: string[]
  headerRaw: string
  records: CsvRecord[]
  errors: CsvParseError[]
}

function countNewlines(text: string, start: number, end: number): number {
  let n = 0
  for (let i = start; i < end; i++) if (text.charCodeAt(i) === 10) n++
  return n
}

export function parseCsv(input: string): CsvDocument {
  const bom = input.charCodeAt(0) === 0xfeff
  const text = bom ? input.slice(1) : input
  const n = text.length
  const records: CsvRecord[] = []
  const errors: CsvParseError[] = []
  let i = 0
  let line = 1

  while (i < n) {
    const recordStart = i
    const recordLine = line
    const fields: string[] = []
    const fieldSpans: FieldSpan[] = []
    let endedRecord = false

    while (i <= n) {
      const fieldStart = i
      let value = ''
      let quoted = false
      let fieldError = false

      if (i < n && text[i] === '"') {
        quoted = true
        i++
        let closed = false
        while (i < n) {
          const c = text[i]
          if (c === '"') {
            if (i + 1 < n && text[i + 1] === '"') {
              value += '"'
              i += 2
            } else {
              i++
              closed = true
              break
            }
          } else {
            value += c
            if (c === '\n') line++
            i++
          }
        }
        if (!closed) {
          fieldError = true
          errors.push({
            code: 'UNCLOSED_QUOTE',
            message: `Unclosed quote in field ${fields.length + 1}`,
            offset: fieldStart,
            line: recordLine
          })
        }
        // Anything between the closing quote and the delimiter is malformed
        // for strict CSV. Keep it in the value so we can still round-trip
        // damaged files faithfully, and report it.
        let tail = ''
        while (i < n && text[i] !== ';' && text[i] !== '\r' && text[i] !== '\n') {
          tail += text[i]
          i++
        }
        if (tail) {
          value += tail
          if (!fieldError) {
            errors.push({
              code: 'TEXT_AFTER_QUOTE',
              message: `Unexpected text after closing quote in field ${fields.length + 1}`,
              offset: fieldStart,
              line: recordLine
            })
          }
        }
      } else {
        while (i < n && text[i] !== ';' && text[i] !== '\r' && text[i] !== '\n') {
          value += text[i]
          i++
        }
      }

      fields.push(value)
      fieldSpans.push({ start: fieldStart, end: i, quoted })
      if (fieldError) break

      if (i >= n) {
        endedRecord = true
        break
      }
      const c = text[i]
      if (c === ';') {
        i++
        // A trailing semicolon means one more empty field.
        if (i >= n) {
          fields.push('')
          fieldSpans.push({ start: i, end: i, quoted: false })
          endedRecord = true
          break
        }
        continue
      }
      if (c === '\r') {
        i++
        if (i < n && text[i] === '\n') i++
        line++
        endedRecord = true
        break
      }
      if (c === '\n') {
        i++
        line++
        endedRecord = true
        break
      }
    }

    const rawEnd = i
    records.push({
      index: records.length,
      rawStart: recordStart,
      rawEnd,
      raw: text.slice(recordStart, rawEnd),
      fields,
      // Spans are relative to this record's raw block so replaceFieldsInRecord
      // can splice directly without knowing the file-level offset.
      fieldSpans: fieldSpans.map((s) => ({
        start: s.start - recordStart,
        end: s.end - recordStart,
        quoted: s.quoted
      })),
      line: recordLine
    })
    if (!endedRecord && i >= n) break
  }

  return {
    text,
    bom,
    header: records[0]?.fields ?? [],
    headerRaw: records[0]?.raw ?? '',
    // Data record indices are zero-based (header is not part of `records`).
    records: records.slice(1).map((r, index) => ({ ...r, index })),
    errors
  }
}

function needsQuotes(value: string): boolean {
  return value.includes(';') || value.includes('"') || value.includes('\r') || value.includes('\n')
}

export function encodeField(value: string, quoted: boolean): string {
  if (quoted) return '"' + value.replace(/"/g, '""') + '"'
  if (needsQuotes(value)) return '"' + value.replace(/"/g, '""') + '"'
  return value
}

/** Return raw field text (relative to record.raw) for a column. */
export function rawField(record: CsvRecord, col: number): string {
  const span = record.fieldSpans[col]
  if (!span) return ''
  return record.raw.slice(span.start, span.end)
}

/**
 * Replace one or more fields in a record's raw text. Field spans are relative
 * to record.raw; untouched fields and the record's line terminator are kept
 * byte-for-byte. Updates are applied right-to-left so earlier offsets remain
 * valid.
 */
export function replaceFieldsInRecord(
  record: CsvRecord,
  updates: Array<{ index: number; value: string; quoted?: boolean }>
): string {
  const sorted = [...updates].sort((a, b) => b.index - a.index)
  let raw = record.raw
  for (const update of sorted) {
    const { index, value } = update
    const span = record.fieldSpans[index]
    if (!span) throw new Error(`Column ${index} does not exist in record ${record.index}`)
    // When copying from another record, the caller can force the source
    // field's quote style; direct user edits keep the target's style.
    raw = raw.slice(0, span.start) + encodeField(value, update.quoted ?? span.quoted) + raw.slice(span.end)
  }
  return raw
}

/**
 * Reconstruct the entire CSV from a header raw block + data records. Used for
 * operations that replace several records at once. Untouched records are
 * passed through their original raw text.
 */
export function serializeCsv(text: string, header: string[], headerRaw: string, records: CsvRecord[]): string {
  return headerRaw + records.map((r) => r.raw).join('')
}

export function sha256Hex(text: string): string {
  // Deliberately dynamic import-free; used in renderer build tests only.
  // Main-process code uses node:crypto for actual hashing.
  let h1 = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h1 ^= text.charCodeAt(i)
    h1 = Math.imul(h1, 0x01000193)
  }
  return (h1 >>> 0).toString(16).padStart(8, '0')
}

export function stripBom(text: string): { text: string; bom: boolean } {
  if (text.charCodeAt(0) === 0xfeff) return { text: text.slice(1), bom: true }
  return { text, bom: false }
}

export function withBom(text: string, bom: boolean): string {
  return bom ? '\ufeff' + text : text
}

export function countLines(text: string): number {
  return countNewlines(text, 0, text.length)
}
