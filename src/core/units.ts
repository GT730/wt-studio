import {
  CATEGORIES,
  SUFFIXES,
  type Category,
  type RowAnnotation,
  type Suffix,
  type UnitGroup
} from '../shared/types'
import type { CsvRecord } from './csv'

export const ID_SUFFIX_RE = /^(.*)_(shop|[0-9]+)$/

export interface SeedAnnotation {
  category: Category
  source: string
}

export interface GroupSeedData {
  groups: Record<string, SeedAnnotation>
  solo: Record<string, SeedAnnotation>
}

export interface AnnotationOverride {
  category?: Category
  favorite?: boolean
  tags?: string[]
  note?: string
}

export interface GroupIndex {
  entries: UnitGroup[]
  multiGroups: UnitGroup[]
  soloGroups: UnitGroup[]
  byEntryKey: Map<string, UnitGroup>
  byBase: Map<string, UnitGroup>
  byRow: Map<number, UnitGroup>
}

export function isCategory(value: unknown): value is Category {
  return typeof value === 'string' && (CATEGORIES as string[]).includes(value)
}

export function defaultAnnotation(category: Category = 'other', source: RowAnnotation['source'] = 'default'): RowAnnotation {
  return { category, favorite: false, tags: [], note: '', source }
}

export function applyOverride(base: RowAnnotation, override?: AnnotationOverride): RowAnnotation {
  if (!override) return base
  const merged: RowAnnotation = {
    ...base,
    tags: [...base.tags],
  }
  let touched = false
  if (isCategory(override.category)) {
    merged.category = override.category
    touched = true
  }
  if (typeof override.favorite === 'boolean') {
    merged.favorite = override.favorite
    touched = true
  }
  if (Array.isArray(override.tags)) {
    merged.tags = [...new Set(override.tags.map((t) => String(t).trim()).filter(Boolean))]
    touched = true
  }
  if (typeof override.note === 'string') {
    merged.note = override.note
    touched = true
  }
  if (touched) merged.source = 'user'
  return merged
}

export function suffixOfId(id: string): { baseId: string; suffix: string } | null {
  const m = ID_SUFFIX_RE.exec(id)
  if (!m) return null
  return { baseId: m[1], suffix: '_' + m[2] }
}

export function buildGroupIndex(
  records: CsvRecord[],
  seed: GroupSeedData,
  overrides: Record<string, AnnotationOverride> = {},
  builtinAir: Set<string> = new Set()
): GroupIndex {
  type Draft = {
    entryKey: string
    kind: 'multi' | 'solo'
    baseId: string
    suffixRows: Partial<Record<Suffix, number>>
    otherSuffixRows: Array<{ suffix: string; rowIndex: number }>
    soloRowIndex?: number
    rowIndices: number[]
  }
  const drafts = new Map<string, Draft>()
  for (const rec of records) {
    const rowIndex = rec.index
    const id = rec.fields[0] ?? ''
    const parsed = suffixOfId(id)
    if (parsed) {
      const key = parsed.baseId
      let draft = drafts.get(key)
      if (!draft) {
        draft = {
          entryKey: key,
          kind: 'multi',
          baseId: parsed.baseId,
          suffixRows: {},
          otherSuffixRows: [],
          rowIndices: []
        }
        drafts.set(key, draft)
      }
      if ((SUFFIXES as string[]).includes(parsed.suffix)) {
        draft.suffixRows[parsed.suffix as Suffix] = rowIndex
      } else {
        draft.otherSuffixRows.push({ suffix: parsed.suffix, rowIndex })
      }
      draft.rowIndices.push(rowIndex)
    } else {
      const safeKey = 'solo:' + id
      if (!drafts.has(safeKey)) {
        drafts.set(safeKey, {
          entryKey: safeKey,
          kind: 'solo',
          baseId: id,
          suffixRows: {},
          otherSuffixRows: [],
          soloRowIndex: rowIndex,
          rowIndices: [rowIndex]
        })
      }
    }
  }

  const entries: UnitGroup[] = []
  for (const draft of drafts.values()) {
    const seedItem = draft.kind === 'multi' ? seed.groups[draft.baseId] : seed.solo[draft.baseId]
    let base = seedItem
      ? defaultAnnotation(seedItem.category, seedItem.source === 'builtin_air_v1' ? 'builtin' : 'auto')
      : defaultAnnotation()
    if (draft.kind === 'multi' && builtinAir.has(draft.baseId)) {
      base = defaultAnnotation('air', 'builtin')
    }
    const annotation = applyOverride(base, overrides[draft.entryKey])
    entries.push({
      entryKey: draft.entryKey,
      kind: draft.kind,
      baseId: draft.baseId,
      suffixRows: draft.suffixRows,
      otherSuffixRows: draft.otherSuffixRows,
      soloRowIndex: draft.soloRowIndex,
      annotation
    })
  }

  const byEntryKey = new Map<string, UnitGroup>()
  const byBase = new Map<string, UnitGroup>()
  const byRow = new Map<number, UnitGroup>()
  const multiGroups: UnitGroup[] = []
  const soloGroups: UnitGroup[] = []
  for (const g of entries) {
    byEntryKey.set(g.entryKey, g)
    if (g.kind === 'multi') {
      multiGroups.push(g)
      if (!byBase.has(g.baseId)) byBase.set(g.baseId, g)
    } else {
      soloGroups.push(g)
    }
    if (g.soloRowIndex !== undefined) byRow.set(g.soloRowIndex, g)
    for (const rowIndex of Object.values(g.suffixRows)) {
      if (rowIndex !== undefined) byRow.set(rowIndex, g)
    }
    for (const o of g.otherSuffixRows) byRow.set(o.rowIndex, g)
  }
  return { entries, multiGroups, soloGroups, byEntryKey, byBase, byRow }
}

export function groupKeyForRow(index: GroupIndex, rowIndex: number): string | undefined {
  return index.byRow.get(rowIndex)?.entryKey
}

export interface GroupCounts {
  entries: number
  multiGroups: number
  soloGroups: number
  categories: Record<Category, number>
  favorites: number
}

export function countGroups(index: GroupIndex): GroupCounts {
  const categories: Record<Category, number> = { air: 0, ground: 0, naval: 0, other: 0 }
  let favorites = 0
  for (const g of index.entries) {
    categories[g.annotation.category]++
    if (g.annotation.favorite) favorites++
  }
  return { entries: index.entries.length, multiGroups: index.multiGroups.length, soloGroups: index.soloGroups.length, categories, favorites }
}
