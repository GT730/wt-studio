import {
  SUFFIXES,
  type Category,
  type FieldScope,
  type ProfileOverride,
  type RuleSetting,
  type Suffix,
  type UnifyApplyResult,
  type UnifyChangePreview,
  type UnifyPreview,
  type UnifyPreviewItem,
  type UnifyProfile,
  type UnifyWarning,
  type UnitGroup
} from '../shared/types'
import { parseCsv, replaceFieldsInRecord, type CsvDocument, type CsvRecord } from './csv'
import type { GroupIndex } from './units'

export interface UnifyOptions {
  /** Keys used when selection === 'selected'. */
  selectedKeys?: string[]
  /** Keys used when selection === 'filtered'. */
  filteredKeys?: string[]
}

function mergeRule(base: RuleSetting, overlay?: Partial<RuleSetting>): RuleSetting {
  if (!overlay) return { ...base, targets: [...base.targets], fallback: [...base.fallback] }
  return {
    source: overlay.source ?? base.source,
    fallback: overlay.fallback ?? base.fallback,
    targets: overlay.targets ?? base.targets,
    fields: overlay.fields ?? base.fields,
    mode: overlay.mode ?? base.mode
  }
}

function mergeOverride(rule: RuleSetting, o: ProfileOverride): RuleSetting {
  return {
    source: o.source ?? rule.source,
    fallback: o.fallback ?? rule.fallback,
    targets: o.targets ?? rule.targets,
    fields: o.fields ?? rule.fields,
    mode: o.mode ?? rule.mode
  }
}

function effectiveRule(profile: UnifyProfile, group: UnitGroup): RuleSetting | null {
  if (!profile.enabled) return null
  if (!profile.categories.includes(group.annotation.category)) return null
  let rule = mergeRule(profile.rule, profile.categoryRules?.[group.annotation.category])
  const o = profile.overrides?.[group.baseId]
  if (o?.enabled === false) return null
  if (o) rule = mergeOverride(rule, o)
  return rule
}

function normalizeSuffix(value: string): Suffix | null {
  return (SUFFIXES as string[]).includes(value) ? (value as Suffix) : null
}

export interface SourceResolution {
  rowIndex: number
  /** The suffix name used (could be a fallback suffix). */
  suffix: Suffix
  /** Base ID the source row actually belongs to (may differ by case). */
  baseId: string
  usedFallback: boolean
  usedCaseFallback: boolean
}

export function resolveSource(
  group: UnitGroup,
  rule: RuleSetting,
  groups: UnitGroup[]
): SourceResolution | null {
  const requested = normalizeSuffix(rule.source)
  if (requested) {
    const direct = group.suffixRows[requested]
    if (direct !== undefined) {
      return { rowIndex: direct, suffix: requested, baseId: group.baseId, usedFallback: false, usedCaseFallback: false }
    }
    // Unique case-insensitive base fallback: e.g. Ki_84 -> ki_84.
    const lower = group.baseId.toLowerCase()
    const candidates = groups.filter(
      (g) => g.kind === 'multi' && g.baseId !== group.baseId && g.baseId.toLowerCase() === lower
    )
    if (candidates.length === 1) {
      const row = candidates[0].suffixRows[requested]
      if (row !== undefined) {
        return { rowIndex: row, suffix: requested, baseId: candidates[0].baseId, usedFallback: false, usedCaseFallback: true }
      }
    }
  }
  for (const fb of rule.fallback) {
    const suffix = normalizeSuffix(fb)
    if (!suffix || suffix === rule.source) continue
    const row = group.suffixRows[suffix]
    if (row !== undefined) {
      return { rowIndex: row, suffix, baseId: group.baseId, usedFallback: true, usedCaseFallback: false }
    }
  }
  return null
}

function scopeGroups(groups: GroupIndex, profile: UnifyProfile, options: UnifyOptions): UnitGroup[] {
  let list = groups.multiGroups.slice()
  list = list.filter((g) => profile.categories.includes(g.annotation.category))
  if (profile.selection === 'favorite') {
    list = list.filter((g) => g.annotation.favorite)
  } else if (profile.selection === 'selected') {
    const set = new Set(options.selectedKeys ?? [])
    list = list.filter((g) => set.has(g.entryKey) || set.has(g.baseId))
  } else if (profile.selection === 'filtered') {
    const set = new Set(options.filteredKeys ?? [])
    list = list.filter((g) => set.has(g.entryKey) || set.has(g.baseId))
  }
  return list
}

function fieldsToCopy(fields: FieldScope, header: string[]): number[] {
  if (fields === 'all-content') {
    const all: number[] = []
    for (let i = 1; i < header.length; i++) all.push(i)
    return all
  }
  const names = new Set(fields.languages)
  const cols: number[] = []
  header.forEach((h, i) => {
    if (i > 0 && names.has(h)) cols.push(i)
  })
  return cols
}

function valueOf(record: CsvRecord, index: number): string {
  return record.fields[index] ?? ''
}

export interface UnifyPlan {
  preview: UnifyPreview
  /** rowIndex -> field updates, relative to the original/current document. */
  updates: Map<number, Array<{ index: number; value: string; quoted?: boolean }>>
}

export function buildUnifyPlan(
  doc: CsvDocument,
  groups: GroupIndex,
  profile: UnifyProfile,
  options: UnifyOptions = {}
): UnifyPlan {
  const header = doc.header
  const byId = new Map<string, CsvRecord>()
  for (const r of doc.records) byId.set(r.fields[0] ?? '', r)

  const candidates = scopeGroups(groups, profile, options)
  const items: UnifyPreviewItem[] = []
  const updates = new Map<number, Array<{ index: number; value: string; quoted?: boolean }>>()
  const allWarnings: UnifyWarning[] = []
  let changedGroups = 0
  let changedRows = 0
  let changedCells = 0
  let eligibleGroups = 0
  let skippedGroups = 0

  for (const group of candidates) {
    const rule = effectiveRule(profile, group)
    if (!rule) {
      skippedGroups++
      items.push({
        baseId: group.baseId,
        category: group.annotation.category,
        effectiveSource: null,
        effectiveSourceBaseId: null,
        usedFallback: false,
        usedCaseFallback: false,
        eligible: false,
        skipReason: '规则或标注已禁用',
        changedRows: 0,
        changedCells: 0,
        changes: [],
        warnings: []
      })
      continue
    }
    const resolved = resolveSource(group, rule, groups.multiGroups)
    if (!resolved) {
      skippedGroups++
      const msg = `缺少来源 ${rule.source}${rule.fallback.length ? '（回退链：' + rule.fallback.join(' → ') + '）' : ''}`
      const warning: UnifyWarning = {
        code: 'MISSING_SOURCE',
        message: `${group.baseId}: ${msg}`,
        baseId: group.baseId,
        severity: 'warning'
      }
      allWarnings.push(warning)
      items.push({
        baseId: group.baseId,
        category: group.annotation.category,
        effectiveSource: null,
        effectiveSourceBaseId: null,
        usedFallback: false,
        usedCaseFallback: false,
        eligible: false,
        skipReason: msg,
        changedRows: 0,
        changedCells: 0,
        changes: [],
        warnings: [warning.message]
      })
      continue
    }

    const sourceRow = doc.records[resolved.rowIndex]
    if (!sourceRow) {
      skippedGroups++
      items.push({
        baseId: group.baseId,
        category: group.annotation.category,
        effectiveSource: resolved.suffix,
        effectiveSourceBaseId: resolved.baseId,
        usedFallback: resolved.usedFallback,
        usedCaseFallback: resolved.usedCaseFallback,
        eligible: false,
        skipReason: '来源记录不存在',
        changedRows: 0,
        changedCells: 0,
        changes: [],
        warnings: []
      })
      continue
    }

    const itemWarnings: string[] = []
    if (resolved.usedFallback) itemWarnings.push(`来源回退：${rule.source} → ${resolved.suffix}`)
    if (resolved.usedCaseFallback) itemWarnings.push(`大小写回退：${group.baseId} → ${resolved.baseId}_${resolved.suffix.slice(1)}`)
    if (resolved.usedFallback || resolved.usedCaseFallback) {
      allWarnings.push({
        code: resolved.usedFallback ? 'SOURCE_FALLBACK' : 'CASE_FALLBACK',
        message: `${group.baseId}: ${itemWarnings[itemWarnings.length - 1]}`,
        baseId: group.baseId,
        severity: 'info'
      })
    }

    const cols = fieldsToCopy(rule.fields, header)
    const targetSet = new Set<Suffix>()
    for (const t of rule.targets) {
      const suffix = normalizeSuffix(t)
      if (!suffix) continue
      if (suffix === resolved.suffix) continue
      if (group.suffixRows[suffix] !== undefined) targetSet.add(suffix)
    }
    if (targetSet.size === 0) {
      skippedGroups++
      items.push({
        baseId: group.baseId,
        category: group.annotation.category,
        effectiveSource: resolved.suffix,
        effectiveSourceBaseId: resolved.baseId,
        usedFallback: resolved.usedFallback,
        usedCaseFallback: resolved.usedCaseFallback,
        eligible: true,
        skipReason: '没有可覆盖的目标后缀',
        changedRows: 0,
        changedCells: 0,
        changes: [],
        warnings: itemWarnings
      })
      continue
    }
    eligibleGroups++

    const changes: UnifyChangePreview[] = []
    let itemChangedRows = 0
    let itemChangedCells = 0
    for (const suffix of targetSet) {
      const targetRowIndex = group.suffixRows[suffix]
      if (targetRowIndex === undefined) continue
      const targetRow = doc.records[targetRowIndex]
      if (!targetRow) continue
      const fieldUpdates: Array<{ index: number; value: string; quoted?: boolean }> = []
      for (const col of cols) {
        const before = valueOf(targetRow, col)
        const desired = valueOf(sourceRow, col)
        if (before === desired) continue
        if (rule.mode === 'fill-empty' && before.trim() !== '') continue
        fieldUpdates.push({ index: col, value: desired, quoted: sourceRow.fieldSpans[col]?.quoted })
      }
      if (fieldUpdates.length === 0) continue
      itemChangedRows++
      itemChangedCells += fieldUpdates.length

      const before = targetRow.fields
      const after = targetRow.fields.slice()
      for (const u of fieldUpdates) after[u.index] = u.value
      const enCol = header.findIndex((h) => h === '<English>')
      const zhCol = header.findIndex((h) => h === '<Chinese>')
      changes.push({
        targetSuffix: suffix,
        rowIndex: targetRowIndex,
        changedCells: fieldUpdates.length,
        beforeZh: zhCol >= 0 ? before[zhCol] ?? '' : '',
        afterZh: zhCol >= 0 ? after[zhCol] ?? '' : '',
        beforeEn: enCol >= 0 ? before[enCol] ?? '' : '',
        afterEn: enCol >= 0 ? after[enCol] ?? '' : ''
      })
      const existing = updates.get(targetRowIndex)
      if (existing) existing.push(...fieldUpdates)
      else updates.set(targetRowIndex, fieldUpdates)
    }

    if (itemChangedRows > 0) {
      changedGroups++
      changedRows += itemChangedRows
      changedCells += itemChangedCells
    }
    items.push({
      baseId: group.baseId,
      category: group.annotation.category,
      effectiveSource: resolved.suffix,
      effectiveSourceBaseId: resolved.baseId,
      usedFallback: resolved.usedFallback,
      usedCaseFallback: resolved.usedCaseFallback,
      eligible: true,
      skipReason: itemChangedRows === 0 ? '目标已与来源相同' : undefined,
      changedRows: itemChangedRows,
      changedCells: itemChangedCells,
      changes,
      warnings: itemWarnings
    })
  }

  return {
    preview: {
      profileId: profile.id,
      generatedAt: new Date().toISOString(),
      scopeLabel: `${profile.name} · ${profile.categories.map((c) => c).join('/')}`,
      totalGroups: candidates.length,
      eligibleGroups,
      changedGroups,
      changedRows,
      changedCells,
      skippedGroups,
      warnings: allWarnings,
      items
    },
    updates
  }
}

/**
 * Apply a plan's field updates, returning the rebuilt CSV text (including BOM
 * if the source document had one). Only records in `updates` are reserialized;
 * every other record keeps its original raw block.
 */
export function applyUnifyPlan(doc: CsvDocument, plan: UnifyPlan): string {
  const newRaw: string[] = []
  for (const rec of doc.records) {
    const updates = plan.updates.get(rec.index)
    if (!updates || updates.length === 0) {
      newRaw.push(rec.raw)
    } else {
      newRaw.push(replaceFieldsInRecord(rec, updates))
    }
  }
  const text = doc.headerRaw + newRaw.join('')
  return doc.bom ? '\ufeff' + text : text
}

export function profileSummary(profile: UnifyProfile): string {
  return `${profile.name}：${profile.categories.join('/')} · ${profile.rule.source} → ${profile.rule.targets.join(',') || '无'} · ${profile.rule.mode === 'overwrite' ? '强制覆盖' : '仅填空'}`
}

export function cloneProfile(profile: UnifyProfile, id: string, name: string): UnifyProfile {
  return {
    ...profile,
    id,
    name,
    builtIn: false,
    rule: { ...profile.rule, targets: [...profile.rule.targets], fallback: [...profile.rule.fallback] },
    overrides: JSON.parse(JSON.stringify(profile.overrides ?? {})) as Record<string, ProfileOverride>,
    categoryRules: profile.categoryRules
      ? JSON.parse(JSON.stringify(profile.categoryRules))
      : undefined
  }
}

export function defaultProfiles(): UnifyProfile[] {
  const base = { fields: 'all-content' as FieldScope, mode: 'overwrite' as const }
  return [
    {
      id: 'builtin-half',
      name: '旧半改（默认）',
      description: '仅空中载具；来源 _0，目标 _1/_2；全语言。与既有半改 units.csv 逐字节一致。',
      enabled: true,
      categories: ['air'],
      selection: 'all',
      rule: { source: '_0', fallback: [], targets: ['_1', '_2'], ...base },
      overrides: {},
      builtIn: true
    },
    {
      id: 'builtin-all',
      name: '全载具统一',
      description: '所有类别；来源 _0，目标 _1/_2；对应既有全改 units.csv。',
      enabled: true,
      categories: ['air', 'ground', 'naval', 'other'],
      selection: 'all',
      rule: { source: '_0', fallback: [], targets: ['_1', '_2'], ...base },
      overrides: {},
      builtIn: true
    },
    {
      id: 'builtin-shop',
      name: '商店名统一',
      description: '空中；来源 _shop，缺 _shop 时回退 _0；目标 _0/_1/_2。',
      enabled: true,
      categories: ['air'],
      selection: 'all',
      rule: { source: '_shop', fallback: ['_0'], targets: ['_0', '_1', '_2'], ...base },
      overrides: {},
      builtIn: true
    },
    {
      id: 'builtin-short',
      name: '短名统一（_1）',
      description: '空中；来源 _1，缺 _1 时回退 _0；目标 _0/_2。',
      enabled: true,
      categories: ['air'],
      selection: 'all',
      rule: { source: '_1', fallback: ['_0'], targets: ['_0', '_2'], ...base },
      overrides: {},
      builtIn: true
    },
    {
      id: 'builtin-minimal',
      name: '极简统一（_2）',
      description: '空中；来源 _2，缺 _2 时回退 _0；目标 _0/_1。',
      enabled: true,
      categories: ['air'],
      selection: 'all',
      rule: { source: '_2', fallback: ['_0'], targets: ['_0', '_1'], ...base },
      overrides: {},
      builtIn: true
    }
  ]
}

export function computeProfilePreview(
  doc: CsvDocument,
  groups: GroupIndex,
  profile: UnifyProfile,
  options: UnifyOptions = {}
): UnifyPreview {
  return buildUnifyPlan(doc, groups, profile, options).preview
}

export function applyProfileToText(
  doc: CsvDocument,
  groups: GroupIndex,
  profile: UnifyProfile,
  options: UnifyOptions = {}
): { text: string; preview: UnifyPreview; changedGroups: number; changedRows: number; changedCells: number } {
  const plan = buildUnifyPlan(doc, groups, profile, options)
  const text = applyUnifyPlan(doc, plan)
  return {
    text,
    preview: plan.preview,
    changedGroups: plan.preview.changedGroups,
    changedRows: plan.preview.changedRows,
    changedCells: plan.preview.changedCells
  }
}

export function applyPlanAndParse(
  doc: CsvDocument,
  groups: GroupIndex,
  profile: UnifyProfile,
  options: UnifyOptions = {}
): { doc: CsvDocument; preview: UnifyPreview; changedGroups: number; changedRows: number; changedCells: number } {
  const res = applyProfileToText(doc, groups, profile, options)
  const parsed = parseCsv(res.text)
  return {
    doc: parsed,
    preview: res.preview,
    changedGroups: res.changedGroups,
    changedRows: res.changedRows,
    changedCells: res.changedCells
  }
}

export type { UnifyApplyResult }
