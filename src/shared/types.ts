export type Suffix = '_shop' | '_0' | '_1' | '_2' | '_3'
export const SUFFIXES: Suffix[] = ['_shop', '_0', '_1', '_2', '_3']
export const SUFFIX_ORDER: Suffix[] = ['_shop', '_0', '_1', '_2', '_3']

export type Category = 'air' | 'ground' | 'naval' | 'other'
export const CATEGORIES: Category[] = ['air', 'ground', 'naval', 'other']

export const CATEGORY_LABELS: Record<Category, string> = {
  air: '空军',
  ground: '地面',
  naval: '海军',
  other: '其他文本'
}

export type RowAnnotationSource = 'builtin' | 'auto' | 'user' | 'default'

export interface RowAnnotation {
  category: Category
  favorite: boolean
  tags: string[]
  note: string
  source: RowAnnotationSource
}

export interface UnitGroup {
  /** Annotation namespace key: baseId for suffixed groups, `solo:<id>` for unsuffixed rows. */
  entryKey: string
  kind: 'multi' | 'solo'
  baseId: string
  suffixRows: Partial<Record<Suffix, number>>
  /** Any non-standard suffix rows belonging to this base ID; never touched by rules. */
  otherSuffixRows: Array<{ suffix: string; rowIndex: number }>
  soloRowIndex?: number
  annotation: RowAnnotation
}

export type FileKind = 'csv' | 'blk' | 'backup'

export interface ValidationIssue {
  severity: 'error' | 'warning' | 'info'
  code: string
  file: string
  rowIndex?: number
  key?: string
  column?: number
  message: string
}

export interface FileMeta {
  name: string
  group: string
  purpose: string
  kind: FileKind
  editable: boolean
  readOnly: boolean
  rowCount: number
  columnCount: number
  header: string[]
  bytes: number
  sha256: string
  originalSha256: string
  changed: boolean
  errorCount: number
  warningCount: number
  multilineRows: number
  languageColumns: string[]
  hasBom: boolean
}

export interface ProjectSummary {
  id: string
  name: string
  sourcePath: string
  sourceKind: 'zip' | 'folder'
  openedAt: string
  importedAt: string
  revision: number
  files: FileMeta[]
  totalRows: number
  totalCsvFiles: number
  changedFiles: number
  changedRows: number
  issues: { errors: number; warnings: number }
  annotationCounts: Record<Category, number>
  favoriteCount: number
  builtinAirCount: number
  candidateAir: string[]
  hasUndo: boolean
  hasRedo: boolean
  activeFile?: string
}

export interface FileRow {
  rowIndex: number
  id: string
  fields: string[]
  category?: Category
  favorite?: boolean
  tags?: string[]
  note?: string
  annotationSource?: RowAnnotationSource
  changed: boolean
  errorCount: number
  warningCount: number
  groupBaseId?: string
}

export interface FilePage {
  file: string
  offset: number
  limit: number
  total: number
  filteredTotal: number
  rows: FileRow[]
}

export interface GroupSuffixView {
  suffix: string
  rowIndex?: number
  id: string
  fields: string[] | null
  changed: boolean
  errorCount: number
  warningCount: number
}

export interface GroupViewRow {
  baseId: string
  category: Category
  favorite: boolean
  tags: string[]
  note: string
  annotationSource: RowAnnotationSource
  suffixes: GroupSuffixView[]
  otherSuffixRows: Array<{ suffix: string; rowIndex: number; id: string }>
  changed: boolean
  errorCount: number
  warningCount: number
  hasNonStandardSuffix: boolean
}

export interface GroupPage {
  offset: number
  limit: number
  total: number
  filteredTotal: number
  groups: GroupViewRow[]
}

export interface RowFilter {
  query?: string
  category?: Category | 'all'
  favoriteOnly?: boolean
  changedOnly?: boolean
  issueOnly?: boolean
}

export type FieldScope = 'all-content' | { languages: string[] }

export interface RuleSetting {
  source: Suffix
  fallback: Suffix[]
  targets: Suffix[]
  fields: FieldScope
  mode: 'overwrite' | 'fill-empty'
}

export interface ProfileOverride {
  enabled?: boolean
  source?: Suffix
  fallback?: Suffix[]
  targets?: Suffix[]
  fields?: FieldScope
  mode?: 'overwrite' | 'fill-empty'
}

export interface UnifyProfile {
  id: string
  name: string
  description?: string
  enabled: boolean
  categories: Category[]
  selection: 'all' | 'filtered' | 'selected' | 'favorite'
  rule: RuleSetting
  categoryRules?: Partial<Record<Category, Partial<RuleSetting>>>
  overrides: Record<string, ProfileOverride>
  builtIn?: boolean
}

export interface UnifyWarning {
  code: string
  message: string
  baseId?: string
  severity: 'warning' | 'info'
}

export interface UnifyChangePreview {
  targetSuffix: Suffix
  rowIndex: number
  changedCells: number
  beforeZh: string
  afterZh: string
  beforeEn: string
  afterEn: string
}

export interface UnifyPreviewItem {
  baseId: string
  category: Category
  effectiveSource: Suffix | null
  effectiveSourceBaseId: string | null
  usedFallback: boolean
  usedCaseFallback: boolean
  eligible: boolean
  skipReason?: string
  changedRows: number
  changedCells: number
  changes: UnifyChangePreview[]
  warnings: string[]
}

export interface UnifyPreview {
  profileId: string
  generatedAt: string
  scopeLabel: string
  totalGroups: number
  eligibleGroups: number
  changedGroups: number
  changedRows: number
  changedCells: number
  skippedGroups: number
  warnings: UnifyWarning[]
  items: UnifyPreviewItem[]
}

export interface UnifyApplyResult {
  revision: number
  changedGroups: number
  changedRows: number
  changedCells: number
  changedFiles: string[]
  preview: UnifyPreview
}

export interface SearchMatch {
  file: string
  rowIndex: number
  id: string
  fieldIndex: number
  fieldLabel: string
  language: string
  value: string
  snippet: string
}

export interface SearchResult {
  query: string
  total: number
  items: SearchMatch[]
}

export interface AnnotationUpdate {
  target: 'unit' | 'row'
  file?: string
  targetId: string
  patch: Partial<Pick<RowAnnotation, 'category' | 'favorite' | 'tags' | 'note'>>
}

export interface AnnotationBulkUpdate {
  target: 'unit' | 'row'
  file?: string
  targetIds: string[]
  patch: Partial<Pick<RowAnnotation, 'category' | 'favorite' | 'tags' | 'note'>>
}

export interface AnnotationReset {
  target: 'unit' | 'row'
  targetId: string
  file?: string
}

export interface AnnotationExport {
  schema: 'wt-lang-studio-annotations-v1'
  exportedAt: string
  builtin: string
  unit: Record<string, RowAnnotation>
  row: Record<string, RowAnnotation>
}

export interface CandidateInfo {
  baseId: string
  reason: string
}

export interface AppSettings {
  theme: 'dark' | 'light'
  showPreviewBeforeApply: boolean
  rememberLastProject: boolean
  defaultProfileId?: string
  recentProjects?: string[]
  lastProjectPath?: string
}

export interface OpenProjectResult {
  project: ProjectSummary
  annotations: AnnotationExport
  profiles: UnifyProfile[]
  settings: AppSettings
}

export interface ProjectOpenRequest {
  path?: string
}

export interface SaveResult {
  ok: boolean
  revision: number
  project: ProjectSummary
}

export interface ExportResult {
  path: string
  sha256: string
  bytes: number
  entries: number
}

export interface DeployResult {
  ok: boolean
  backupPath: string
  targetPath: string
}

export interface SnapshotInfo {
  id: string
  name: string
  createdAt: string
  kind: 'manual' | 'auto' | 'before-unify' | 'before-deploy'
}
