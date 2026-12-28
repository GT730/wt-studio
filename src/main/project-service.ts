import { promises as fs } from 'node:fs'
import { existsSync, mkdirSync, readFileSync, writeFileSync as writeFileSyncNode } from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { unzipSync, zipSync } from 'fflate'
import {
  CATEGORIES,
  SUFFIXES,
  type AnnotationBulkUpdate,
  type AnnotationExport,
  type AnnotationReset,
  type AnnotationUpdate,
  type AppSettings,
  type CandidateInfo,
  type Category,
  type DeployResult,
  type ExportResult,
  type FileMeta,
  type FilePage,
  type FileRow,
  type GroupPage,
  type GroupSuffixView,
  type GroupViewRow,
  type OpenProjectResult,
  type ProjectSummary,
  type RowAnnotation,
  type RowFilter,
  type SaveResult,
  type SearchMatch,
  type SearchResult,
  type Suffix,
  type UnifyApplyResult,
  type UnifyPreview,
  type UnifyProfile,
  type UnitGroup,
  type ValidationIssue
} from '../shared/types'
import { catalogFor, GROUP_ORDER, CSV_FILE_NAMES } from '../shared/catalog'
import {
  parseCsv,
  replaceFieldsInRecord,
  encodeField,
  type CsvDocument,
  type CsvRecord
} from '../core/csv'

/**
 * War Thunder wraps Chinese (and some other) text with zero-width spaces to
 * control line breaking: 开​始​游​戏. They are real content bytes and must be kept
 * for round-trips, but must not stop a user from finding normal typed text.
 */
export const SEARCH_INVISIBLE_RE = /[\u00AD\u200B-\u200D\u2060\uFEFF]/g

function compactForSearch(value: string): { text: string; map: number[] } {
  let text = ''
  const map: number[] = []
  for (let i = 0; i < value.length; i++) {
    const ch = value[i]
    if (SEARCH_INVISIBLE_RE.test(ch)) { SEARCH_INVISIBLE_RE.lastIndex = 0; continue }
    SEARCH_INVISIBLE_RE.lastIndex = 0
    map.push(i)
    text += ch.toLowerCase()
  }
  return { text, map }
}
import { buildGroupIndex, applyOverride, defaultAnnotation, countGroups, type AnnotationOverride, type GroupIndex, type GroupSeedData } from '../core/units'
import { deriveSchema, validateDocument, countIssues, type FileSchema } from '../core/validate'
import { validateBlk } from '../core/blk'
import {
  buildUnifyPlan,
  applyUnifyPlan,
  defaultProfiles,
  resolveSource
} from '../core/rules'

const WORKSPACE_VERSION = 1
const DOC_EXT = '.json'
const SETTINGS_FILE = 'settings.json'

type InputKind = 'zip' | 'folder'

interface InputPayload {
  kind: InputKind
  files: Map<string, Buffer>
}

interface UndoEntry {
  file: string
  beforeText: string
  beforeBom: boolean
  afterText: string
  afterBom: boolean
  label?: string
}

interface FileState {
  name: string
  group: string
  purpose: string
  kind: 'csv' | 'blk' | 'backup'
  editable: boolean
  readOnly: boolean
  originalText: string
  originalBom: boolean
  currentText: string
  currentBom: boolean
  currentDoc: CsvDocument | null
  originalDocCache?: CsvDocument | null
  schema: FileSchema | null
  issues: ValidationIssue[]
  rowMap: Map<string, number>
  rowErrorCounts: Map<number, number>
  rowWarningCounts: Map<number, number>
  originalSha: string
  currentSha: string
  changed: boolean
  changedRows: number
  multilineRows: number
  lineCount: number
  workPath: string
  originalPath: string
}

interface ProjectState {
  id: string
  name: string
  sourcePath: string
  sourceKind: InputKind
  sourceHash: string
  workspaceDir: string
  createdAt: string
  revision: number
  fileNames: string[]
  files: Map<string, FileState>
  groups: GroupIndex
  overrides: { unit: Record<string, AnnotationOverride>; row: Record<string, AnnotationOverride> }
  profiles: UnifyProfile[]
  undoStack: UndoEntry[]
  redoStack: UndoEntry[]
}

interface WorkspaceManifest {
  schema: number
  id: string
  name: string
  sourcePath: string
  sourceKind: InputKind
  sourceHash: string
  createdAt: string
  revision: number
  fileNames: string[]
}

interface ProfilesFile {
  schema: number
  profiles: UnifyProfile[]
}

interface AnnotationsFile {
  schema: number
  unit: Record<string, AnnotationOverride>
  row: Record<string, AnnotationOverride>
}

function sha256Hex(data: string | Buffer | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex')
}

function decodeText(bytes: Buffer): { text: string; bom: boolean } {
  const text = bytes.toString('utf8')
  if (text.charCodeAt(0) === 0xfeff) return { text: text.slice(1), bom: true }
  return { text, bom: false }
}

function encodeText(text: string, bom: boolean): Buffer {
  return Buffer.from((bom ? '\ufeff' : '') + text, 'utf8')
}

function normalizeEntryNames(entries: Array<{ name: string; data: Buffer }>): Map<string, Buffer> {
  const filtered = entries
    .map((e) => ({ name: e.name.replace(/\\/g, '/'), data: e.data }))
    .filter((e) => !e.name.endsWith('/') && !e.name.startsWith('__MACOSX/') && e.name !== '.DS_Store')
  let prefix = ''
  const names = filtered.map((e) => e.name)
  if (names.length > 0 && names.every((n) => n.includes('/'))) {
    const firstSegs = new Set(names.map((n) => n.split('/')[0]))
    if (firstSegs.size === 1) prefix = [...firstSegs][0] + '/'
  }
  const out = new Map<string, Buffer>()
  for (const e of filtered) {
    let name = prefix && e.name.startsWith(prefix) ? e.name.slice(prefix.length) : e.name
    name = name.replace(/^\.\//, '')
    if (!name) continue
    if (out.has(name)) throw new Error(`压缩包内存在重名文件：${name}`)
    out.set(name, e.data)
  }
  return out
}

async function readInput(sourcePath: string): Promise<InputPayload> {
  const stat = await fs.stat(sourcePath)
  if (stat.isDirectory()) {
    const dirEntries = await fs.readdir(sourcePath, { withFileTypes: true })
    const entries: Array<{ name: string; data: Buffer }> = []
    for (const ent of dirEntries) {
      if (!ent.isFile()) continue
      if (ent.name === '.DS_Store' || ent.name === 'Thumbs.db') continue
      entries.push({ name: ent.name, data: await fs.readFile(path.join(sourcePath, ent.name)) })
    }
    return { kind: 'folder', files: normalizeEntryNames(entries) }
  }
  if (sourcePath.toLowerCase().endsWith('.zip')) {
    const bytes = await fs.readFile(sourcePath)
    let unzipped: Record<string, Uint8Array>
    try {
      unzipped = unzipSync(new Uint8Array(bytes))
    } catch (e) {
      throw new Error(`无法读取 ZIP：${e instanceof Error ? e.message : String(e)}`)
    }
    const entries = Object.entries(unzipped).map(([name, data]) => ({ name, data: Buffer.from(data) }))
    return { kind: 'zip', files: normalizeEntryNames(entries) }
  }
  throw new Error('请选择 WAR THUNDER 的 lang 文件夹或 lang ZIP')
}

function inputHash(files: Map<string, Buffer>): string {
  const h = createHash('sha256')
  for (const name of [...files.keys()].sort()) {
    h.update(name)
    h.update('\0')
    h.update(sha256Hex(files.get(name)!))
    h.update('\0')
  }
  return h.digest('hex')
}

function sortFileNames(names: string[]): string[] {
  const order = new Map(GROUP_ORDER.map((g, i) => [g, i]))
  return [...names].sort((a, b) => {
    const ga = order.get(catalogFor(a).group) ?? 99
    const gb = order.get(catalogFor(b).group) ?? 99
    if (ga !== gb) return ga - gb
    if (a === 'units.csv') return -1
    if (b === 'units.csv') return 1
    return a.localeCompare(b)
  })
}

const SAFE_SETTINGS: AppSettings = {
  theme: 'dark',
  showPreviewBeforeApply: true,
  rememberLastProject: true,
  defaultProfileId: 'builtin-half',
  recentProjects: []
}

export class ProjectService {
  private settingsPath: string
  private settings: AppSettings
  private projectsRoot: string
  private state: ProjectState | null = null
  private builtinAir: Set<string>
  private seed: GroupSeedData
  private candidates: CandidateInfo[] = []
  private lastExportLinks = new Map<string, string>()

  constructor(private userDataDir: string, private resourcesDir: string) {
    this.settingsPath = path.join(userDataDir, SETTINGS_FILE)
    this.projectsRoot = path.join(userDataDir, 'projects')
    this.settings = this.loadSettings()
    const resources = this.loadResources()
    this.builtinAir = resources.builtinAir
    this.seed = resources.seed
    this.candidates = resources.candidates
  }

  private loadSettings(): AppSettings {
    try {
      if (existsSync(this.settingsPath)) {
        const raw = JSON.parse(readFileSync(this.settingsPath, 'utf8'))
        return { ...SAFE_SETTINGS, ...raw }
      }
    } catch {
      // ignore malformed settings; use defaults
    }
    return { ...SAFE_SETTINGS }
  }

  private saveSettings(): void {
    try {
      if (!existsSync(path.dirname(this.settingsPath))) mkdirSync(path.dirname(this.settingsPath), { recursive: true })
      writeFileSyncNode(this.settingsPath, JSON.stringify(this.settings, null, 2), 'utf8')
    } catch {
      // settings persistence is best-effort
    }
  }

  private loadResources(): { builtinAir: Set<string>; seed: GroupSeedData; candidates: CandidateInfo[] } {
    const dir = path.join(this.resourcesDir, 'builtin')
    const airFile = JSON.parse(readFileSync(path.join(dir, 'air_v1.json'), 'utf8')) as { groups: string[] }
    const seed = JSON.parse(readFileSync(path.join(dir, 'seed_categories.json'), 'utf8')) as GroupSeedData
    let candidates: CandidateInfo[] = []
    try {
      const c = JSON.parse(readFileSync(path.join(dir, 'air_candidates.json'), 'utf8')) as { candidates: CandidateInfo[] }
      candidates = c.candidates ?? []
    } catch {
      candidates = []
    }
    return { builtinAir: new Set(airFile.groups), seed, candidates }
  }

  getSettings(): AppSettings {
    return { ...this.settings, recentProjects: [...(this.settings.recentProjects ?? [])] }
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    this.settings = { ...this.settings, ...patch }
    this.saveSettings()
    return this.getSettings()
  }

  private requireState(): ProjectState {
    if (!this.state) throw new Error('请先打开一个 lang 文件或 ZIP')
    return this.state
  }

  private requireFile(name: string): FileState {
    const state = this.requireState()
    const f = state.files.get(name)
    if (!f) throw new Error(`文件不存在：${name}`)
    return f
  }

  private getOriginalDoc(f: FileState): CsvDocument | null {
    if (f.kind === 'blk') return null
    if (f.originalDocCache !== undefined) return f.originalDocCache
    if (!f.changed && f.currentDoc) {
      f.originalDocCache = f.currentDoc
      return f.currentDoc
    }
    const doc = parseCsv(f.originalText)
    doc.bom = f.originalBom
    f.originalDocCache = doc
    return doc
  }

  private updateIssueMaps(f: FileState): void {
    f.rowErrorCounts.clear()
    f.rowWarningCounts.clear()
    for (const issue of f.issues) {
      if (issue.rowIndex === undefined) continue
      if (issue.severity === 'error') {
        f.rowErrorCounts.set(issue.rowIndex, (f.rowErrorCounts.get(issue.rowIndex) ?? 0) + 1)
      } else if (issue.severity === 'warning') {
        f.rowWarningCounts.set(issue.rowIndex, (f.rowWarningCounts.get(issue.rowIndex) ?? 0) + 1)
      }
    }
  }

  private validateFile(f: FileState): void {
    if (f.kind === 'blk') {
      const csvFiles = [...this.requireState().files.values()]
        .filter((x) => x.kind !== 'blk')
        .map((x) => ({ name: x.name, header: x.currentDoc?.header ?? [] }))
      f.issues = validateBlk(f.currentText, csvFiles, f.originalText)
    } else if (f.currentDoc) {
      const orig = this.getOriginalDoc(f)
      f.issues = validateDocument(f.name, f.currentDoc, orig, { compareOriginal: true })
      if (f.currentBom || f.originalBom) {
        f.issues.push({
          severity: 'error',
          code: 'UTF8_BOM',
          file: f.name,
          message: '文件含 UTF-8 BOM；本工具要求 UTF-8 无 BOM'
        })
      }
    }
    this.updateIssueMaps(f)
  }

  private computeChangedRows(f: FileState): number {
    if (f.kind === 'blk') return f.changed ? 1 : 0
    if (!f.changed || !f.currentDoc) return 0
    const orig = this.getOriginalDoc(f)
    if (!orig) return f.currentDoc.records.length
    const origMap = new Map<string, CsvRecord>()
    for (const r of orig.records) origMap.set(r.fields[0] ?? '', r)
    let n = 0
    for (const r of f.currentDoc.records) {
      const o = origMap.get(r.fields[0] ?? '')
      if (!o || o.raw !== r.raw) n++
    }
    return n
  }

  private updateDerived(f: FileState): void {
    const buf = encodeText(f.currentText, f.currentBom)
    f.currentSha = sha256Hex(buf)
    f.changed = f.currentText !== f.originalText || f.currentBom !== f.originalBom
    f.changedRows = this.computeChangedRows(f)
    if (f.currentDoc) {
      f.multilineRows = f.currentDoc.records.filter((r) => r.fields.some((v) => v.includes('\n') || v.includes('\r'))).length
    } else {
      f.multilineRows = 0
    }
    f.lineCount = f.currentText.split('\n').length - (f.currentText.endsWith('\n') ? 1 : 0)
  }

  private metaForFile(f: FileState): FileMeta {
    const errorCount = f.issues.filter((i) => i.severity === 'error').length
    const warningCount = f.issues.filter((i) => i.severity === 'warning').length
    const header = f.currentDoc?.header ?? []
    const bytes = Buffer.byteLength(f.currentBom ? '\ufeff' + f.currentText : f.currentText, 'utf8')
    const schema = f.schema
    return {
      name: f.name,
      group: f.group,
      purpose: f.purpose,
      kind: f.kind,
      editable: f.editable,
      readOnly: f.readOnly,
      rowCount: f.kind === 'blk' ? f.lineCount : f.currentDoc?.records.length ?? 0,
      columnCount: header.length,
      header,
      bytes,
      sha256: f.currentSha,
      originalSha256: f.originalSha,
      changed: f.changed,
      errorCount,
      warningCount,
      multilineRows: f.multilineRows,
      languageColumns: schema?.languageNames ?? [],
      hasBom: f.currentBom
    }
  }

  private makeFileState(
    name: string,
    originalBytes: Buffer,
    currentBytes: Buffer,
    workPath: string,
    originalPath: string
  ): FileState {
    const catalog = catalogFor(name)
    const origDecoded = decodeText(originalBytes)
    const curDecoded = decodeText(currentBytes)
    const kind: FileState['kind'] = name === 'localization.blk' ? 'blk' : name.startsWith('units.csv.backup') ? 'backup' : 'csv'
    const editable = kind !== 'backup'
    const readOnly = kind === 'backup'
    let currentDoc: CsvDocument | null = null
    let schema: FileSchema | null = null
    if (kind !== 'blk') {
      currentDoc = parseCsv(curDecoded.text)
      currentDoc.bom = curDecoded.bom
      schema = deriveSchema(currentDoc.header)
    }
    const rowMap = new Map<string, number>()
    if (currentDoc) {
      for (const rec of currentDoc.records) {
        const id = rec.fields[0] ?? ''
        if (id && !rowMap.has(id)) rowMap.set(id, rec.index)
      }
    }
    const f: FileState = {
      name,
      group: catalog.group,
      purpose: catalog.purpose,
      kind,
      editable,
      readOnly,
      originalText: origDecoded.text,
      originalBom: origDecoded.bom,
      currentText: curDecoded.text,
      currentBom: curDecoded.bom,
      currentDoc,
      originalDocCache: undefined,
      schema,
      issues: [],
      rowMap,
      rowErrorCounts: new Map(),
      rowWarningCounts: new Map(),
      originalSha: sha256Hex(originalBytes),
      currentSha: sha256Hex(currentBytes),
      changed: false,
      changedRows: 0,
      multilineRows: 0,
      lineCount: 0,
      workPath,
      originalPath
    }
    f.changed = f.currentText !== f.originalText || f.currentBom !== f.originalBom
    this.updateDerived(f)
    return f
  }

  private allEmptyAnnotation(category: Category = 'other'): RowAnnotation {
    return defaultAnnotation(category, 'default')
  }

  private rowAnnotation(file: string, id: string): RowAnnotation {
    const state = this.requireState()
    const key = `${file}::${id}`
    const override = state.overrides.row[key]
    return applyOverride(this.allEmptyAnnotation('other'), override)
  }

  private rebuildGroups(): void {
    const state = this.requireState()
    const units = state.files.get('units.csv')
    if (!units?.currentDoc) {
      state.groups = buildGroupIndex([], this.seed, state.overrides.unit, this.builtinAir)
      return
    }
    state.groups = buildGroupIndex(units.currentDoc.records, this.seed, state.overrides.unit, this.builtinAir)
  }

  private refreshAllValidation(): void {
    const state = this.requireState()
    for (const f of state.files.values()) this.validateFile(f)
  }

  async openProject(sourcePath: string): Promise<OpenProjectResult> {
    const input = await readInput(sourcePath)
    const names = [...input.files.keys()]
    if (!input.files.has('units.csv')) throw new Error('这个目录/ZIP 里没有 units.csv，似乎不是 lang 快照')
    const sourceHash = inputHash(input.files)
    const sourceStat = await fs.stat(sourcePath)
    const pathKey = sha256Hex(path.resolve(sourcePath).toLowerCase()).slice(0, 12)
    const projectId = 'p-' + pathKey
    const workspaceDir = path.join(this.projectsRoot, projectId)
    const manifestPath = path.join(workspaceDir, 'workspace.json')
    const annotationsPath = path.join(workspaceDir, 'annotations.json')
    const profilesPath = path.join(workspaceDir, 'profiles.json')
    const originalsDir = path.join(workspaceDir, 'originals')
    const workDir = path.join(workspaceDir, 'work')

    let manifest: WorkspaceManifest | null = null
    try {
      if (existsSync(manifestPath)) {
        const raw = JSON.parse(await fs.readFile(manifestPath, 'utf8')) as WorkspaceManifest
        if (raw.schema === WORKSPACE_VERSION && raw.sourceHash === sourceHash) manifest = raw
      }
    } catch {
      manifest = null
    }

    if (!manifest) {
      await fs.rm(workspaceDir, { recursive: true, force: true })
      await fs.mkdir(originalsDir, { recursive: true })
      await fs.mkdir(workDir, { recursive: true })
      manifest = {
        schema: WORKSPACE_VERSION,
        id: projectId,
        name: path.basename(sourcePath, path.extname(sourcePath)) || projectId,
        sourcePath,
        sourceKind: input.kind,
        sourceHash,
        createdAt: new Date().toISOString(),
        revision: 0,
        fileNames: sortFileNames(names)
      }
      for (const n of names) {
        const data = input.files.get(n)!
        await fs.writeFile(path.join(originalsDir, n), data)
        await fs.writeFile(path.join(workDir, n), data)
      }
      await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2), 'utf8')
      await fs.writeFile(annotationsPath, JSON.stringify({ schema: WORKSPACE_VERSION, unit: {}, row: {} } satisfies AnnotationsFile, null, 2), 'utf8')
      await fs.writeFile(
        profilesPath,
        JSON.stringify({ schema: WORKSPACE_VERSION, profiles: defaultProfiles() } satisfies ProfilesFile, null, 2),
        'utf8'
      )
    }

    const fileNames = manifest.fileNames.filter((n) => names.includes(n))
    // include any files added to the source? Existing workspace is keyed to
    // exact source hash, so names match.
    const files = new Map<string, FileState>()
    for (const name of fileNames) {
      const originalBytes = await fs.readFile(path.join(originalsDir, name))
      const currentBytes = await fs.readFile(path.join(workDir, name))
      files.set(name, this.makeFileState(name, originalBytes, currentBytes, path.join(workDir, name), path.join(originalsDir, name)))
    }

    let overrides: AnnotationsFile = { schema: WORKSPACE_VERSION, unit: {}, row: {} }
    try {
      if (existsSync(annotationsPath)) overrides = JSON.parse(await fs.readFile(annotationsPath, 'utf8'))
    } catch {
      overrides = { schema: WORKSPACE_VERSION, unit: {}, row: {} }
    }
    let profiles = defaultProfiles()
    try {
      if (existsSync(profilesPath)) {
        const p = JSON.parse(await fs.readFile(profilesPath, 'utf8')) as ProfilesFile
        if (Array.isArray(p.profiles) && p.profiles.length) profiles = p.profiles
      }
    } catch {
      profiles = defaultProfiles()
    }

    this.state = {
      id: manifest.id,
      name: manifest.name,
      sourcePath,
      sourceKind: input.kind,
      sourceHash,
      workspaceDir,
      createdAt: manifest.createdAt,
      revision: manifest.revision,
      fileNames,
      files,
      groups: buildGroupIndex([], this.seed, {}, this.builtinAir),
      overrides: { unit: overrides.unit ?? {}, row: overrides.row ?? {} },
      profiles,
      undoStack: [],
      redoStack: []
    }
    this.rebuildGroups()
    this.refreshAllValidation()
    for (const f of files.values()) this.updateDerived(f)

    // Remember this source in settings; keep the list small and stable.
    const recent = [sourcePath, ...(this.settings.recentProjects ?? []).filter((p) => p !== sourcePath)].slice(0, 8)
    this.settings = { ...this.settings, recentProjects: recent, lastProjectPath: sourcePath }
    this.saveSettings()

    void sourceStat
    return {
      project: this.getSummary(),
      annotations: this.exportAnnotations(),
      profiles: this.getProfiles(),
      settings: this.getSettings()
    }
  }

  getSummary(): ProjectSummary {
    const state = this.requireState()
    const fileMetas = fileNamesOrdered(state).map((n) => this.metaForFile(state.files.get(n)!))
    let totalRows = 0
    let csvFiles = 0
    let changedFiles = 0
    let changedRows = 0
    let errors = 0
    let warnings = 0
    for (const f of state.files.values()) {
      if (f.kind === 'csv') {
        totalRows += f.currentDoc?.records.length ?? 0
        csvFiles++
      }
      if (f.changed) changedFiles++
      changedRows += f.changedRows
      errors += f.issues.filter((i) => i.severity === 'error').length
      warnings += f.issues.filter((i) => i.severity === 'warning').length
    }
    const gc = countGroups(state.groups)
    return {
      id: state.id,
      name: state.name,
      sourcePath: state.sourcePath,
      sourceKind: state.sourceKind,
      openedAt: new Date().toISOString(),
      importedAt: state.createdAt,
      revision: state.revision,
      files: fileMetas,
      totalRows,
      totalCsvFiles: csvFiles,
      changedFiles,
      changedRows,
      issues: { errors, warnings },
      annotationCounts: gc.categories,
      favoriteCount: gc.favorites,
      builtinAirCount: this.builtinAir.size,
      candidateAir: this.candidates.map((c) => c.baseId),
      hasUndo: state.undoStack.length > 0,
      hasRedo: state.redoStack.length > 0
    }
  }

  private hasIssueAt(f: FileState, rowIndex: number): boolean {
    return (f.rowErrorCounts.get(rowIndex) ?? 0) + (f.rowWarningCounts.get(rowIndex) ?? 0) > 0
  }

  private isRowChanged(f: FileState, rowIndex: number): boolean {
    if (!f.changed || !f.currentDoc) return false
    const orig = this.getOriginalDoc(f)
    if (!orig) return true
    const cur = f.currentDoc.records[rowIndex]
    const old = orig.records[rowIndex]
    if (!cur || !old) return true
    return cur.raw !== old.raw
  }

  getFilePage(file: string, offset = 0, limit = 100, filters: RowFilter = {}): FilePage {
    const state = this.requireState()
    const f = this.requireFile(file)
    if (!f.currentDoc) throw new Error(`${file} 不是可表格编辑的 CSV`)
    const query = (filters.query ?? '').trim().toLowerCase()
    const records = f.currentDoc.records
    const out: FileRow[] = []
    let filteredTotal = 0
    const off = Math.max(0, offset)
    // The renderer keeps the current file in memory (max 16k rows) and uses a
    // virtual list; returning all filtered rows avoids fragmented IPC paging.
    const lim = Math.max(1, Math.min(25000, limit))

    for (let i = 0; i < records.length; i++) {
      const rec = records[i]
      const id = rec.fields[0] ?? ''
      const group = f.name === 'units.csv' ? state.groups.byRow.get(i) : undefined
      const ann = group ? group.annotation : this.rowAnnotation(f.name, id)
      if (filters.category && filters.category !== 'all' && ann.category !== filters.category) continue
      if (filters.favoriteOnly && !ann.favorite) continue
      if (filters.changedOnly && !this.isRowChanged(f, i)) continue
      if (filters.issueOnly && !this.hasIssueAt(f, i)) continue
      if (query) {
        if (!id.toLowerCase().includes(query) && !rec.fields.some((v) => v.toLowerCase().includes(query))) continue
      }
      filteredTotal++
      if (filteredTotal <= off) continue
      if (out.length >= lim) continue
      out.push({
        rowIndex: i,
        id,
        fields: rec.fields,
        category: ann.category,
        favorite: ann.favorite,
        tags: ann.tags,
        note: ann.note,
        annotationSource: ann.source,
        changed: this.isRowChanged(f, i),
        errorCount: f.rowErrorCounts.get(i) ?? 0,
        warningCount: f.rowWarningCounts.get(i) ?? 0,
        groupBaseId: group?.entryKey
      })
    }
    return { file, offset: off, limit: lim, total: records.length, filteredTotal, rows: out }
  }

  getGroupPage(offset = 0, limit = 50, filters: RowFilter = {}): GroupPage {
    const state = this.requireState()
    const f = this.requireFile('units.csv')
    if (!f.currentDoc) throw new Error('units.csv 不是 CSV')
    const query = (filters.query ?? '').trim().toLowerCase()
    const groups = state.groups.multiGroups
    const out: GroupViewRow[] = []
    let filteredTotal = 0
    const off = Math.max(0, offset)
    const lim = Math.max(1, Math.min(5000, limit))
    const doc = f.currentDoc
    const orig = this.getOriginalDoc(f)
    const suffixOrder: string[] = [...SUFFIXES]

    for (const g of groups) {
      const ann = g.annotation
      if (filters.category && filters.category !== 'all' && ann.category !== filters.category) continue
      if (filters.favoriteOnly && !ann.favorite) continue
      const suffixViews: GroupSuffixView[] = []
      let groupChanged = false
      let groupErr = 0
      let groupWarn = 0
      let haystack = g.baseId.toLowerCase()
      for (const s of suffixOrder) {
        const rowIndex = g.suffixRows[s as Suffix]
        if (rowIndex === undefined) continue
        const rec = doc.records[rowIndex]
        const id = rec?.fields[0] ?? ''
        const curRaw = rec?.raw ?? ''
        const oldRaw = orig?.records[rowIndex]?.raw ?? ''
        const changed = curRaw !== oldRaw
        if (changed) groupChanged = true
        const err = f.rowErrorCounts.get(rowIndex) ?? 0
        const warn = f.rowWarningCounts.get(rowIndex) ?? 0
        groupErr += err
        groupWarn += warn
        if (rec) haystack += ' ' + rec.fields.join(' ').toLowerCase()
        suffixViews.push({
          suffix: s,
          rowIndex,
          id,
          fields: rec?.fields ?? null,
          changed,
          errorCount: err,
          warningCount: warn
        })
      }
      for (const o of g.otherSuffixRows) {
        const rec = doc.records[o.rowIndex]
        if (rec) haystack += ' ' + rec.fields.join(' ').toLowerCase()
      }
      if (query && !haystack.includes(query)) continue
      if (filters.changedOnly && !groupChanged) continue
      if (filters.issueOnly && groupErr + groupWarn === 0) continue
      filteredTotal++
      if (filteredTotal <= off) continue
      if (out.length >= lim) continue
      out.push({
        baseId: g.baseId,
        category: ann.category,
        favorite: ann.favorite,
        tags: ann.tags,
        note: ann.note,
        annotationSource: ann.source,
        suffixes: suffixViews,
        otherSuffixRows: g.otherSuffixRows.map((o) => ({ suffix: o.suffix, rowIndex: o.rowIndex, id: doc.records[o.rowIndex]?.fields[0] ?? '' })),
        changed: groupChanged,
        errorCount: groupErr,
        warningCount: groupWarn,
        hasNonStandardSuffix: g.otherSuffixRows.length > 0
      })
    }
    return { offset: off, limit: lim, total: groups.length, filteredTotal, groups: out }
  }

  search(query: string, limit = 300, file?: string): SearchResult {
    const state = this.requireState()
    const q = query.trim()
    if (!q) return { query, total: 0, items: [] }
    const lower = compactForSearch(q).text
    if (!lower) return { query, total: 0, items: [] }
    const items: SearchMatch[] = []
    let total = 0
    const limitN = Math.max(1, Math.min(2000, limit))
    const names = file ? [file] : state.fileNames
    for (const name of names) {
      const f = state.files.get(name)
      if (!f || f.kind === 'blk' || !f.currentDoc) continue
      const schema = f.schema
      if (!schema) continue
      const commentsCol = f.currentDoc.header.findIndex((h) => /^<Comments>$/i.test(h) || h.toLowerCase() === 'comments')
      for (const rec of f.currentDoc.records) {
        for (let col = 0; col < rec.fields.length; col++) {
          if (col !== 0 && col !== commentsCol && !schema.languageColumns.includes(col)) continue
          const value = rec.fields[col] ?? ''
          const compact = compactForSearch(value)
          const idx = compact.text.indexOf(lower)
          if (idx < 0) continue
          total++
          if (items.length >= limitN) continue
          const origStart = compact.map[idx] ?? 0
          const origEnd = (compact.map[Math.min(compact.map.length - 1, idx + lower.length - 1)] ?? origStart) + 1
          const start = Math.max(0, origStart - 28)
          const end = Math.min(value.length, origEnd + 48)
          items.push({
            file: name,
            rowIndex: rec.index,
            id: rec.fields[0] ?? '',
            fieldIndex: col,
            fieldLabel: f.currentDoc.header[col] ?? `列 ${col + 1}`,
            language: col === 0 ? 'ID' : f.currentDoc.header[col] ?? '',
            value,
            snippet: (start > 0 ? '…' : '') + value.slice(start, end).replace(SEARCH_INVISIBLE_RE, '').replace(/\r?\n/g, ' ↵ ') + (end < value.length ? '…' : '')
          })
        }
      }
    }
    return { query, total, items }
  }

  private pushUndo(entry: UndoEntry): void {
    const state = this.requireState()
    state.undoStack.push(entry)
    if (state.undoStack.length > 100) state.undoStack.shift()
    state.redoStack = []
  }

  private saveFileContent(f: FileState, text: string, bom: boolean): void {
    f.currentText = text
    f.currentBom = bom
    if (f.kind !== 'blk') {
      const doc = parseCsv(text)
      doc.bom = bom
      f.currentDoc = doc
      f.schema = deriveSchema(doc.header)
      f.rowMap = new Map()
      for (const rec of doc.records) {
        const id = rec.fields[0] ?? ''
        if (id && !f.rowMap.has(id)) f.rowMap.set(id, rec.index)
      }
      f.originalDocCache = f.originalDocCache // keep cache; original unchanged
    } else {
      f.currentDoc = null
    }
    this.updateDerived(f)
    this.validateFile(f)
  }

  private async persistWorkFile(f: FileState): Promise<void> {
    await fs.writeFile(f.workPath, encodeText(f.currentText, f.currentBom))
  }

  private async persistProject(): Promise<void> {
    const state = this.requireState()
    const manifest: WorkspaceManifest = {
      schema: WORKSPACE_VERSION,
      id: state.id,
      name: state.name,
      sourcePath: state.sourcePath,
      sourceKind: state.sourceKind,
      sourceHash: state.sourceHash,
      createdAt: state.createdAt,
      revision: state.revision,
      fileNames: state.fileNames
    }
    await fs.writeFile(path.join(state.workspaceDir, 'workspace.json'), JSON.stringify(manifest, null, 2), 'utf8')
    const ann: AnnotationsFile = { schema: WORKSPACE_VERSION, unit: state.overrides.unit, row: state.overrides.row }
    await fs.writeFile(path.join(state.workspaceDir, 'annotations.json'), JSON.stringify(ann, null, 2), 'utf8')
    const p: ProfilesFile = { schema: WORKSPACE_VERSION, profiles: state.profiles }
    await fs.writeFile(path.join(state.workspaceDir, 'profiles.json'), JSON.stringify(p, null, 2), 'utf8')
  }

  private async commitFileMutation(f: FileState): Promise<void> {
    const state = this.requireState()
    state.revision++
    await this.persistWorkFile(f)
    if (f.name === 'units.csv') this.rebuildGroups()
    await this.persistProject()
  }

  async applyCellEdit(file: string, rowIndex: number, column: number, value: string): Promise<SaveResult> {
    const state = this.requireState()
    const f = this.requireFile(file)
    if (!f.editable) throw new Error('这个文件是只读的')
    if (!f.currentDoc || !f.schema) throw new Error('不支持直接编辑这个文件')
    if (!f.schema.languageColumns.includes(column)) throw new Error('只能修改语言列（ID、Comments、max_chars 锁定）')
    const rec = f.currentDoc.records[rowIndex]
    if (!rec) throw new Error('行不存在')
    if (rec.fields[column] === value) return { ok: true, revision: state.revision, project: this.getSummary() }
    const beforeText = f.currentText
    const beforeBom = f.currentBom
    const newRaw = replaceFieldsInRecord(rec, [{ index: column, value }])
    const text = f.currentDoc.headerRaw + f.currentDoc.records.map((r, i) => (i === rowIndex ? newRaw : r.raw)).join('')
    this.saveFileContent(f, text, f.currentBom)
    this.pushUndo({ file, beforeText, beforeBom, afterText: f.currentText, afterBom: f.currentBom, label: '编辑单元格' })
    await this.commitFileMutation(f)
    return { ok: true, revision: state.revision, project: this.getSummary() }
  }

  async applyBlkEdit(text: string): Promise<SaveResult> {
    const state = this.requireState()
    const f = this.requireFile('localization.blk')
    if (!f) throw new Error('localization.blk 不存在')
    const csvFiles = [...state.files.values()].filter((x) => x.kind !== 'blk').map((x) => ({ name: x.name, header: x.currentDoc?.header ?? [] }))
    const issues = validateBlk(text, csvFiles, f.originalText)
    const errors = issues.filter((i) => i.severity === 'error')
    if (errors.length) throw new Error(errors[0].message)
    const beforeText = f.currentText
    const beforeBom = f.currentBom
    f.currentText = text
    f.originalDocCache = undefined
    this.updateDerived(f)
    f.issues = issues
    this.updateIssueMaps(f)
    this.pushUndo({ file: f.name, beforeText, beforeBom, afterText: f.currentText, afterBom: f.currentBom, label: '编辑 localization.blk' })
    await this.commitFileMutation(f)
    return { ok: true, revision: state.revision, project: this.getSummary() }
  }

  private async restoreFileText(f: FileState, text: string, bom: boolean): Promise<void> {
    this.saveFileContent(f, text, bom)
    await this.persistWorkFile(f)
  }

  async undo(): Promise<SaveResult> {
    const state = this.requireState()
    const entry = state.undoStack.pop()
    if (!entry) throw new Error('没有可撤销的操作')
    const f = this.requireFile(entry.file)
    state.redoStack.push(entry)
    await this.restoreFileText(f, entry.beforeText, entry.beforeBom)
    if (entry.file === 'units.csv') this.rebuildGroups()
    state.revision++
    await this.persistProject()
    return { ok: true, revision: state.revision, project: this.getSummary() }
  }

  async redo(): Promise<SaveResult> {
    const state = this.requireState()
    const entry = state.redoStack.pop()
    if (!entry) throw new Error('没有可重做的操作')
    const f = this.requireFile(entry.file)
    state.undoStack.push(entry)
    await this.restoreFileText(f, entry.afterText, entry.afterBom)
    if (entry.file === 'units.csv') this.rebuildGroups()
    state.revision++
    await this.persistProject()
    return { ok: true, revision: state.revision, project: this.getSummary() }
  }

  private async setUnitOverrides(update: AnnotationUpdate | AnnotationBulkUpdate): Promise<void> {
    const state = this.requireState()
    const ids = 'targetIds' in update ? update.targetIds : [update.targetId]
    for (const id of ids) {
      if (!state.groups.byEntryKey.has(id)) throw new Error(`标注目标不存在：${id}`)
      const prev = state.overrides.unit[id] ?? {}
      state.overrides.unit[id] = { ...prev, ...update.patch }
    }
    this.rebuildGroups()
    await this.persistProject()
  }

  private async setRowOverrides(update: AnnotationUpdate | AnnotationBulkUpdate): Promise<void> {
    const state = this.requireState()
    const file = update.file
    if (!file) throw new Error('行标注缺少文件')
    const f = this.requireFile(file)
    const ids = 'targetIds' in update ? update.targetIds : [update.targetId]
    for (const id of ids) {
      if (!f.rowMap.has(id)) throw new Error(`行 ID 不存在：${file} / ${id}`)
      const key = `${file}::${id}`
      const prev = state.overrides.row[key] ?? {}
      state.overrides.row[key] = { ...prev, ...update.patch }
    }
    await this.persistProject()
  }

  async updateAnnotation(update: AnnotationUpdate): Promise<SaveResult> {
    const state = this.requireState()
    if (update.target === 'unit') await this.setUnitOverrides(update)
    else await this.setRowOverrides(update)
    state.revision++
    await this.persistProject()
    return { ok: true, revision: state.revision, project: this.getSummary() }
  }

  async bulkUpdateAnnotations(update: AnnotationBulkUpdate): Promise<SaveResult> {
    const state = this.requireState()
    if (update.target === 'unit') await this.setUnitOverrides(update)
    else await this.setRowOverrides(update)
    state.revision++
    await this.persistProject()
    return { ok: true, revision: state.revision, project: this.getSummary() }
  }

  async resetAnnotation(reset: AnnotationReset): Promise<SaveResult> {
    const state = this.requireState()
    if (reset.target === 'unit') {
      if (!state.groups.byEntryKey.has(reset.targetId)) throw new Error(`标注目标不存在：${reset.targetId}`)
      delete state.overrides.unit[reset.targetId]
      this.rebuildGroups()
    } else {
      if (!reset.file) throw new Error('行标注缺少文件')
      const f = this.requireFile(reset.file)
      if (!f.rowMap.has(reset.targetId)) throw new Error(`行 ID 不存在：${reset.file} / ${reset.targetId}`)
      delete state.overrides.row[`${reset.file}::${reset.targetId}`]
    }
    state.revision++
    await this.persistProject()
    return { ok: true, revision: state.revision, project: this.getSummary() }
  }

  exportAnnotations(): AnnotationExport {
    const state = this.requireState()
    const unit: Record<string, RowAnnotation> = {}
    for (const g of state.groups.entries) unit[g.entryKey] = g.annotation
    const row: Record<string, RowAnnotation> = {}
    for (const [key, ov] of Object.entries(state.overrides.row)) {
      row[key] = applyOverride(defaultAnnotation('other', 'default'), ov)
    }
    return {
      schema: 'wt-lang-studio-annotations-v1',
      exportedAt: new Date().toISOString(),
      builtin: 'air_v1',
      unit,
      row
    }
  }

  async importAnnotations(data: AnnotationExport): Promise<SaveResult> {
    const state = this.requireState()
    if (!data || data.schema !== 'wt-lang-studio-annotations-v1') throw new Error('标注文件格式不支持')
    const newUnit: Record<string, AnnotationOverride> = {}
    for (const [key, ann] of Object.entries(data.unit ?? {})) {
      if (!state.groups.byEntryKey.has(key)) continue
      if (!ann) continue
      newUnit[key] = { category: ann.category, favorite: ann.favorite, tags: ann.tags, note: ann.note }
    }
    const newRow: Record<string, AnnotationOverride> = {}
    for (const [key, ann] of Object.entries(data.row ?? {})) {
      if (!ann) continue
      const [file, ...rest] = key.split('::')
      const id = rest.join('::')
      if (!file || !state.files.get(file)?.rowMap.has(id)) continue
      newRow[key] = { category: ann.category, favorite: ann.favorite, tags: ann.tags, note: ann.note }
    }
    state.overrides = { unit: newUnit, row: newRow }
    this.rebuildGroups()
    state.revision++
    await this.persistProject()
    return { ok: true, revision: state.revision, project: this.getSummary() }
  }

  getProfiles(): UnifyProfile[] {
    return this.requireState().profiles
  }

  async saveProfile(profile: UnifyProfile): Promise<{ project: ProjectSummary; profiles: UnifyProfile[] }> {
    const state = this.requireState()
    const idx = state.profiles.findIndex((p) => p.id === profile.id)
    const clean: UnifyProfile = {
      ...profile,
      id: profile.id || 'user-' + Date.now().toString(36),
      name: (profile.name || '未命名规则').trim(),
      categories: profile.categories.filter((c): c is Category => (CATEGORIES as string[]).includes(c)),
      rule: {
        source: profile.rule.source,
        fallback: profile.rule.fallback.filter((s) => (SUFFIXES as string[]).includes(s)),
        targets: profile.rule.targets.filter((s) => (SUFFIXES as string[]).includes(s)),
        fields: profile.rule.fields,
        mode: profile.rule.mode
      },
      overrides: profile.overrides ?? {}
    }
    if (!clean.categories.length) clean.categories = ['air']
    if (idx >= 0) state.profiles[idx] = clean
    else state.profiles.push(clean)
    state.revision++
    await this.persistProject()
    return { project: this.getSummary(), profiles: state.profiles }
  }

  async deleteProfile(id: string): Promise<{ project: ProjectSummary; profiles: UnifyProfile[] }> {
    const state = this.requireState()
    const p = state.profiles.find((x) => x.id === id)
    if (!p) throw new Error('规则不存在')
    if (p.builtIn) throw new Error('内置规则不能删除，可复制后修改')
    state.profiles = state.profiles.filter((x) => x.id !== id)
    state.revision++
    await this.persistProject()
    return { project: this.getSummary(), profiles: state.profiles }
  }

  async resetProfiles(): Promise<{ project: ProjectSummary; profiles: UnifyProfile[] }> {
    const state = this.requireState()
    state.profiles = defaultProfiles()
    state.revision++
    await this.persistProject()
    return { project: this.getSummary(), profiles: state.profiles }
  }

  previewUnify(profileId: string, options: { selectedKeys?: string[]; filteredKeys?: string[] } = {}): UnifyPreview {
    const state = this.requireState()
    const profile = state.profiles.find((p) => p.id === profileId)
    if (!profile) throw new Error('规则 profile 不存在')
    const units = this.requireFile('units.csv')
    if (!units.currentDoc) throw new Error('units.csv 不是 CSV')
    return buildUnifyPlan(units.currentDoc, state.groups, profile, options).preview
  }

  async applyUnify(
    profileId: string,
    options: { selectedKeys?: string[]; filteredKeys?: string[] } = {}
  ): Promise<{ result: UnifyApplyResult; project: ProjectSummary }> {
    const state = this.requireState()
    const profile = state.profiles.find((p) => p.id === profileId)
    if (!profile) throw new Error('规则 profile 不存在')
    const units = this.requireFile('units.csv')
    if (!units.currentDoc) throw new Error('units.csv 不是 CSV')
    const plan = buildUnifyPlan(units.currentDoc, state.groups, profile, options)
    if (plan.preview.changedRows === 0) {
      return {
        result: {
          revision: state.revision,
          changedGroups: 0,
          changedRows: 0,
          changedCells: 0,
          changedFiles: [],
          preview: plan.preview
        },
        project: this.getSummary()
      }
    }
    const beforeText = units.currentText
    const beforeBom = units.currentBom
    const text = applyUnifyPlan(units.currentDoc, plan)
    this.saveFileContent(units, text, units.currentBom)
    this.pushUndo({ file: 'units.csv', beforeText, beforeBom, afterText: units.currentText, afterBom: units.currentBom, label: '统一 ' + profile.name })
    state.revision++
    await this.persistWorkFile(units)
    await this.persistProject()
    const result: UnifyApplyResult = {
      revision: state.revision,
      changedGroups: plan.preview.changedGroups,
      changedRows: plan.preview.changedRows,
      changedCells: plan.preview.changedCells,
      changedFiles: ['units.csv'],
      preview: plan.preview
    }
    return { result, project: this.getSummary() }
  }

  getFileText(name: string): { name: string; text: string; originalText: string; editable: boolean; kind: string } {
    const f = this.requireFile(name)
    return { name: f.name, text: f.currentText, originalText: f.originalText, editable: f.editable, kind: f.kind }
  }

  async exportZip(kind: 'full' | 'units', targetPath: string): Promise<ExportResult> {
    const state = this.requireState()
    const entries: Record<string, Uint8Array> = {}
    const names = kind === 'units' ? ['units.csv'] : state.fileNames
    for (const name of names) {
      const f = state.files.get(name)
      if (!f) continue
      entries[name] = encodeText(f.currentText, f.currentBom)
    }
    const zipped = zipSync(entries, { level: 6 })
    await fs.mkdir(path.dirname(targetPath), { recursive: true })
    await fs.writeFile(targetPath, Buffer.from(zipped))
    return {
      path: targetPath,
      sha256: sha256Hex(Buffer.from(zipped)),
      bytes: zipped.length,
      entries: Object.keys(entries).length
    }
  }

  async deployToLang(targetDir: string): Promise<DeployResult> {
    const state = this.requireState()
    const err = [...state.files.values()].flatMap((f) => f.issues.filter((i) => i.severity === 'error'))
    if (err.length) throw new Error(`存在校验错误，不能部署：${err[0].message}`)
    const stat = await fs.stat(targetDir).catch(() => null)
    if (!stat?.isDirectory()) throw new Error('目标目录不存在')
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const backupPath = path.join(state.workspaceDir, 'deploy-backups', stamp)
    await fs.mkdir(backupPath, { recursive: true })
    const written: string[] = []
    const existed = new Map<string, Buffer | null>()
    try {
      for (const name of state.fileNames) {
        const f = state.files.get(name)!
        const dest = path.join(targetDir, name)
        const old = await fs.readFile(dest).catch(() => null)
        existed.set(name, old)
        if (old) await fs.writeFile(path.join(backupPath, name), old)
        const tmp = dest + '.wtlang-tmp'
        await fs.writeFile(tmp, encodeText(f.currentText, f.currentBom))
        await fs.rename(tmp, dest)
        written.push(name)
      }
      await fs.writeFile(path.join(backupPath, '_backup-manifest.json'), JSON.stringify({ targetDir, createdAt: new Date().toISOString(), files: state.fileNames }, null, 2))
      return { ok: true, backupPath, targetPath: targetDir }
    } catch (e) {
      for (const name of written) {
        const old = existed.get(name)
        if (old) await fs.writeFile(path.join(targetDir, name), old).catch(() => undefined)
        else await fs.rm(path.join(targetDir, name), { force: true }).catch(() => undefined)
      }
      throw e
    }
  }

  getBlkValidation(): ValidationIssue[] {
    return this.requireFile('localization.blk')?.issues ?? []
  }

  getCandidateAir(): CandidateInfo[] {
    return this.candidates
  }

  getIssues(file?: string): ValidationIssue[] {
    const state = this.requireState()
    if (file) return this.requireFile(file).issues
    return [...state.files.values()].flatMap((f) => f.issues)
  }

  /** For diagnostics/tests: deep-ish state snapshot. */
  getWorkspaceDir(): string | null {
    return this.state?.workspaceDir ?? null
  }
}

function fileNamesOrdered(state: ProjectState): string[] {
  return sortFileNames(state.fileNames)
}
