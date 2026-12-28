import type { CsvDocument } from './csv'
import type { ValidationIssue } from '../shared/types'

export interface FileSchema {
  columns: number
  languageColumns: number[]
  languageNames: string[]
  commentsColumn: number
  maxCharsColumn: number
  chineseColumn: number
  englishColumn: number
  idColumn: number
}

export function deriveSchema(header: string[]): FileSchema {
  const languageColumns: number[] = []
  let commentsColumn = -1
  let maxCharsColumn = -1
  let chineseColumn = -1
  let englishColumn = -1
  for (let i = 1; i < header.length; i++) {
    const h = header[i].trim()
    if (h === '<Comments>' || h.toLowerCase() === 'comments') {
      commentsColumn = i
      continue
    }
    if (h === '<max_chars>' || h.toLowerCase() === 'max_chars') {
      maxCharsColumn = i
      continue
    }
    languageColumns.push(i)
    if (h === '<Chinese>') chineseColumn = i
    if (h === '<English>') englishColumn = i
  }
  return {
    columns: header.length,
    languageColumns,
    languageNames: languageColumns.map((i) => header[i]),
    commentsColumn,
    maxCharsColumn,
    chineseColumn,
    englishColumn,
    idColumn: 0
  }
}

const PLACEHOLDER_RE = /%(\d+\$)?[-+0-9.#]*[sdif]/g
const TAG_RE = /<[^>]+>/g

export function placeholders(value: string): string[] {
  return value.match(PLACEHOLDER_RE) ?? []
}

export function tags(value: string): string[] {
  return value.match(TAG_RE) ?? []
}

function multisetEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false
  const sa = [...a].sort()
  const sb = [...b].sort()
  return sa.every((v, i) => v === sb[i])
}

export interface ValidateOptions {
  /** Compare against original; false means structural checks only. */
  compareOriginal?: boolean
}

/**
 * Validate one CSV against its original baseline.
 *
 * Error = structural issue (export blocked). Warning = changed content may break
 * placeholders, markup, max_chars, or produce risky lengths/empty strings.
 */
export function validateDocument(
  file: string,
  current: CsvDocument,
  original: CsvDocument | null,
  options: ValidateOptions = { compareOriginal: true }
): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const schema = deriveSchema(original?.header?.length ? original.header : current.header)
  const expectedColumns = original?.header?.length ?? current.header.length

  for (const err of current.errors) {
    issues.push({
      severity: 'error',
      code: err.code,
      file,
      message: `${err.message} (line ${err.line})`
    })
  }

  if (original) {
    if (current.header.length !== original.header.length) {
      issues.push({
        severity: 'error',
        code: 'HEADER_COLUMNS',
        file,
        message: `列数从 ${original.header.length} 变为 ${current.header.length}`
      })
    } else {
      for (let i = 0; i < original.header.length; i++) {
        if (current.header[i] !== original.header[i]) {
          issues.push({
            severity: 'error',
            code: 'HEADER_CHANGED',
            file,
            message: `表头第 ${i + 1} 列被修改`
          })
          break
        }
      }
    }
  }

  const seen = new Map<string, number>()
  const originalById = new Map<string, CsvDocument['records'][number]>()
  if (original) for (const r of original.records) if (r.fields[0]) originalById.set(r.fields[0], r)

  for (const rec of current.records) {
    const id = rec.fields[0] ?? ''
    if (!id) {
      issues.push({ severity: 'error', code: 'EMPTY_ID', file, rowIndex: rec.index, message: '空 ID' })
    } else if (seen.has(id)) {
      issues.push({
        severity: 'error',
        code: 'DUPLICATE_ID',
        file,
        rowIndex: rec.index,
        key: id,
        message: `重复 ID（首次出现在第 ${seen.get(id)! + 1} 条）`
      })
    } else {
      seen.set(id, rec.index)
    }

    if (rec.fields.length !== expectedColumns) {
      issues.push({
        severity: 'error',
        code: 'COLUMN_COUNT',
        file,
        rowIndex: rec.index,
        key: id,
        message: `列数 ${rec.fields.length}，应为 ${expectedColumns}`
      })
      continue
    }

    const orig = original ? originalById.get(id) : undefined
    if (original && !orig && options.compareOriginal) {
      issues.push({
        severity: 'error',
        code: 'ID_CHANGED',
        file,
        rowIndex: rec.index,
        key: id,
        message: '出现了原版没有的 ID（可能改动了 ID 或插入了行）'
      })
      continue
    }
    if (!orig) continue

    for (const col of schema.languageColumns) {
      const before = orig.fields[col] ?? ''
      const after = rec.fields[col] ?? ''
      if (before === after) continue
      const label = current.header[col] ?? `列 ${col + 1}`

      const phBefore = placeholders(before)
      const phAfter = placeholders(after)
      if (!multisetEqual(phBefore, phAfter)) {
        issues.push({
          severity: 'warning',
          code: 'PLACEHOLDER_MISMATCH',
          file,
          rowIndex: rec.index,
          key: id,
          column: col,
          message: `${label} 占位符不一致：原 ${phBefore.join(' ') || '无'} → 现 ${phAfter.join(' ') || '无'}`
        })
      }

      const tagBefore = tags(before)
      const tagAfter = tags(after)
      if (!multisetEqual(tagBefore, tagAfter)) {
        issues.push({
          severity: 'warning',
          code: 'TAG_MISMATCH',
          file,
          rowIndex: rec.index,
          key: id,
          column: col,
          message: `${label} 颜色/格式标签不一致`
        })
      }

      if (after.trim() === '' && before.trim() !== '') {
        issues.push({
          severity: 'warning',
          code: 'EMPTY_TRANSLATION',
          file,
          rowIndex: rec.index,
          key: id,
          column: col,
          message: `${label} 被改成了空文本`
        })
      }
      // Deliberately no length warning here. "统一" copies the full _0 name into
      // the shorter _1/_2 display slots, so longer text is the expected result.
      // Older builds flagged every copied field as TEXT_TOO_LONG (8,015 warnings
      // for the built-in half profile), burying the real validation result.
    }

    if (schema.maxCharsColumn >= 0) {
      const maxRaw = rec.fields[schema.maxCharsColumn] ?? ''
      const max = Number(maxRaw)
      if (maxRaw && Number.isFinite(max)) {
        for (const col of schema.languageColumns) {
          const value = rec.fields[col] ?? ''
          // Only flag newly changed values: the original localisation itself
          // contains a few long strings that exceed the advisory max_chars.
          if (value !== (orig.fields[col] ?? '') && value.length > max) {
            issues.push({
              severity: 'warning',
              code: 'MAX_CHARS',
              file,
              rowIndex: rec.index,
              key: id,
              column: col,
              message: `${current.header[col] ?? '列'} 长度 ${value.length} 超过 max_chars=${max}`
            })
          }
        }
      }
    }
  }

  if (original && current.records.length !== original.records.length) {
    issues.push({
      severity: 'error',
      code: 'ROW_COUNT',
      file,
      message: `数据行数从 ${original.records.length} 变为 ${current.records.length}`
    })
  }

  if (original) {
    for (const orig of original.records) {
      const id = orig.fields[0]
      if (id && !seen.has(id)) {
        issues.push({
          severity: 'error',
          code: 'MISSING_ID',
          file,
          key: id,
          message: '原版记录消失'
        })
      }
    }
  }

  return issues
}

export function countIssues(issues: ValidationIssue[]): { errors: number; warnings: number; infos: number } {
  let errors = 0
  let warnings = 0
  let infos = 0
  for (const i of issues) {
    if (i.severity === 'error') errors++
    else if (i.severity === 'warning') warnings++
    else infos++
  }
  return { errors, warnings, infos }
}
