import type { ValidationIssue } from '../shared/types'

export interface BlkSummary {
  fileList: string[]
  textLanguages: string[]
  overrideFiles: string[]
  regionalFiles: string[]
  hasBalancedBraces: boolean
}

export function parseBlk(text: string): BlkSummary {
  const fileList = [...text.matchAll(/^\s*file:t="%lang\/([^"]+)"/gm)].map((m) => m[1])
  const overrideFiles = [...text.matchAll(/^\s*\w*override:t="%lang\/([^"]+)"/gm)].map((m) => m[1])
  const regionalFiles = [...text.matchAll(/^\s*regional:t="%langRegional\/([^"]+)"/gm)].map((m) => m[1])
  const textBlock = /text_translation\s*\{([\s\S]*?)\n\}/.exec(text)?.[1] ?? ''
  const textLanguages = [...textBlock.matchAll(/lang:t="([^"]+)"/g)].map((m) => m[1])
  let depth = 0
  let minDepth = 0
  for (const c of text) {
    if (c === '{') depth++
    else if (c === '}') {
      depth--
      if (depth < minDepth) minDepth = depth
    }
  }
  return {
    fileList,
    textLanguages,
    overrideFiles,
    regionalFiles,
    hasBalancedBraces: depth === 0 && minDepth >= 0
  }
}

export function validateBlk(
  text: string,
  files: Array<{ name: string; header: string[]; rowCount?: number }>,
  original?: string | null
): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const summary = parseBlk(text)
  if (!summary.hasBalancedBraces) {
    issues.push({
      severity: 'error',
      code: 'BLK_BRACES',
      file: 'localization.blk',
      message: '大括号不配对'
    })
  }
  if (summary.fileList.length === 0) {
    issues.push({
      severity: 'error',
      code: 'BLK_NO_FILES',
      file: 'localization.blk',
      message: '未找到 locTable 文件列表'
    })
  }
  const existing = new Set(files.map((f) => f.name))
  for (const name of summary.fileList) {
    if (!existing.has(name)) {
      issues.push({
        severity: 'error',
        code: 'BLK_MISSING_FILE',
        file: 'localization.blk',
        message: `locTable 引用了不存在的文件：${name}`
      })
    }
  }
  for (const f of files) {
    if (f.name.endsWith('.csv') && !summary.fileList.includes(f.name)) {
      issues.push({
        severity: 'warning',
        code: 'BLK_UNLISTED_FILE',
        file: 'localization.blk',
        message: `目录中的 CSV 未被 locTable 引用：${f.name}`
      })
    }
  }
  const languagesInHeader = files.find((f) => f.name === 'units.csv')?.header.filter(
    (h) => h.startsWith('<') && !['<ID|readonly|noverify>', '<Comments>', '<max_chars>'].includes(h)
  ) ?? []
  if (languagesInHeader.length && summary.textLanguages.length) {
    const fromHeader = new Set(languagesInHeader.map((h) => h.slice(1, -1)))
    const fromBlk = new Set(summary.textLanguages)
    const missing = [...fromHeader].filter((l) => !fromBlk.has(l))
    if (missing.length) {
      issues.push({
        severity: 'warning',
        code: 'BLK_LANG_MISMATCH',
        file: 'localization.blk',
        message: `text_translation 未包含 units.csv 的语言：${missing.join(', ')}`
      })
    }
  }
  if (original !== undefined && original !== null && original !== text) {
    issues.push({
      severity: 'info',
      code: 'BLK_CHANGED',
      file: 'localization.blk',
      message: 'localization.blk 已修改（仅在高级模式）'
    })
  }
  return issues
}
