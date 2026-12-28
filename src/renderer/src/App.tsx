import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileArchive,
  FileText,
  FolderOpen,
  Info,
  Layers3,
  ListTree,
  Loader2,
  Minus,
  Music,
  Plus,
  Redo2,
  RefreshCw,
  Rocket,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  Table2,
  Trash2,
  Undo2,
  Upload,
  X
} from 'lucide-react'
import type {
  AnnotationBulkUpdate,
  AnnotationReset,
  AnnotationUpdate,
  AppSettings,
  Category,
  FileMeta,
  FileRow,
  GroupViewRow,
  ProjectSummary,
  RowFilter,
  UnifyProfile
} from '../../shared/types'
import { CATEGORIES, CATEGORY_LABELS } from '../../shared/types'
import { GROUP_ORDER } from '../../shared/catalog'
import { RuleCenterModal, SearchModal, UnifyModal, ValidationModal } from './Modals'
import GameHub from './GameHub'

type ViewMode = 'table' | 'groups'
type ModalKind = 'rules' | 'unify' | 'search' | 'issues' | null

const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  showPreviewBeforeApply: true,
  rememberLastProject: true,
  defaultProfileId: 'builtin-half',
  recentProjects: []
}

const CATEGORY_COLORS: Record<Category, string> = {
  air: 'var(--cat-air)',
  ground: 'var(--cat-ground)',
  naval: 'var(--cat-naval)',
  other: 'var(--cat-other)'
}

function cleanError(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e)
  return raw
    .replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '')
    .replace(/^Error:\s*/, '')
}

function flatten(s: string): string {
  return s.replace(/\r\n|\n/g, ' ↵ ').replace(/\t/g, ' ⇥ ')
}

function uniqueSuffixKeys(rows: FileRow[]): string[] {
  const out = new Set<string>()
  for (const r of rows) out.add(r.groupBaseId ?? r.id)
  return [...out]
}

function categoryCountLabel(c: Category): string {
  return CATEGORY_LABELS[c]
}

function shortCategoryLabel(c: Category): string {
  return c === 'other' ? '其他' : CATEGORY_LABELS[c]
}

function useDebounced<T>(value: T, ms = 180): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = window.setTimeout(() => setV(value), ms)
    return () => window.clearTimeout(t)
  }, [value, ms])
  return v
}

export default function App(): React.ReactElement {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS)
  const [project, setProject] = useState<ProjectSummary | null>(null)
  const [profiles, setProfiles] = useState<UnifyProfile[]>([])
  const [activeFile, setActiveFile] = useState<string>('units.csv')
  const [viewMode, setViewMode] = useState<ViewMode>('groups')
  const [primaryLang, setPrimaryLang] = useState('Chinese')
  const [compareLang, setCompareLang] = useState('English')
  const [filters, setFilters] = useState<RowFilter>({})
  const [queryInput, setQueryInput] = useState('')
  const effectiveQuery = useDebounced(queryInput, 160)
  const [rows, setRows] = useState<FileRow[]>([])
  const [groups, setGroups] = useState<GroupViewRow[]>([])
  const [filteredTotal, setFilteredTotal] = useState(0)
  const [fileTotal, setFileTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [selectedRowIndex, setSelectedRowIndex] = useState<number | null>(null)
  const [selectedGroupKey, setSelectedGroupKey] = useState<string | null>(null)
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set())
  const [modal, setModal] = useState<ModalKind>(null)
  const [exportMenu, setExportMenu] = useState(false)
  const [blkText, setBlkText] = useState<{ text: string; originalText: string } | null>(null)
  const [toast, setToast] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null)
  const [dragging, setDragging] = useState(false)
  const [opening, setOpening] = useState(false)
  const [showGameHub, setShowGameHub] = useState(false)
  const toastTimer = useRef<number | null>(null)

  const notify = useCallback((text: string, kind: 'ok' | 'error' | 'info' = 'ok') => {
    setToast({ kind, text })
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 4200)
  }, [])

  useEffect(() => {
    void window.langStudio.getSettings().then(setSettings).catch(() => undefined)
  }, [])

  const acceptOpen = useCallback((res: Awaited<ReturnType<typeof window.langStudio.openPath>>) => {
    setProject(res.project)
    setProfiles(res.profiles)
    setSettings(res.settings)
    setActiveFile('units.csv')
    setViewMode('groups')
    setFilters({})
    setQueryInput('')
    setSelectedRowIndex(null)
    setSelectedGroupKey(null)
    setSelectedKeys(new Set())
    setModal(null)
    setExportMenu(false)
    setBlkText(null)
  }, [])

  const openWithDialog = useCallback(async (kind: 'folder' | 'zip') => {
    setOpening(true)
    try {
      const res = await window.langStudio.pickAndOpen(kind)
      if (res) acceptOpen(res)
    } catch (e) {
      notify(cleanError(e), 'error')
    } finally {
      setOpening(false)
    }
  }, [acceptOpen, notify])

  const openPath = useCallback(async (sourcePath: string) => {
    setOpening(true)
    try {
      const res = await window.langStudio.openPath(sourcePath)
      acceptOpen(res)
    } catch (e) {
      notify(cleanError(e), 'error')
    } finally {
      setOpening(false)
    }
  }, [acceptOpen, notify])

  const activeMeta = useMemo(() => project?.files.find((f) => f.name === activeFile) ?? null, [project, activeFile])
  const languageNames = useMemo(() => {
    if (!activeMeta) return []
    return activeMeta.header
      .map((h, i) => ({ h, i }))
      .filter(({ h }) => h.startsWith('<') && !['<ID|readonly|noverify>', '<Comments>', '<max_chars>'].includes(h))
      .map(({ h }) => h.slice(1, -1))
  }, [activeMeta])

  // Files such as _missing.csv may not contain Chinese/English. Fall back to
  // the first available language for rendering, while keeping selectors honest.
  const effectivePrimary = languageNames.includes(primaryLang)
    ? primaryLang
    : (languageNames.includes('Chinese') ? 'Chinese' : languageNames[0] ?? primaryLang)
  const effectiveCompare = languageNames.includes(compareLang)
    ? compareLang
    : (languageNames.find((n) => n !== effectivePrimary) ?? compareLang)

  const filterKey = useMemo(() => JSON.stringify({ ...filters, query: effectiveQuery || undefined, primaryLang, compareLang }), [filters, effectiveQuery])

  // Reset selection when the file changes.
  useEffect(() => {
    setSelectedRowIndex(null)
    setSelectedGroupKey(null)
    setSelectedKeys(new Set())
    setQueryInput('')
  }, [activeFile])

  // Load data for current file/view/filter.
  useEffect(() => {
    if (!project) return
    let cancelled = false
    const run = async () => {
      if (activeFile === 'localization.blk') {
        try {
          const r = await window.langStudio.getFileText('localization.blk')
          if (cancelled) return
          setBlkText({ text: r.text, originalText: r.originalText })
          setRows([])
          setGroups([])
        } catch (e) {
          if (!cancelled) notify(cleanError(e), 'error')
        }
        return
      }
      if (activeFile.startsWith('units.csv.backup')) {
        setRows([])
        setGroups([])
        return
      }
      setLoading(true)
      try {
        const f: RowFilter = { ...filters, query: effectiveQuery || undefined }
        if (viewMode === 'groups' && activeFile === 'units.csv') {
          const p = await window.langStudio.getGroupPage(0, 5000, f)
          if (cancelled) return
          setGroups(p.groups)
          setFilteredTotal(p.filteredTotal)
          setFileTotal(p.total)
        } else {
          const p = await window.langStudio.getFilePage(activeFile, 0, 25000, f)
          if (cancelled) return
          setRows(p.rows)
          setFilteredTotal(p.filteredTotal)
          setFileTotal(p.total)
        }
      } catch (e) {
        if (!cancelled) notify(cleanError(e), 'error')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void run()
    return () => { cancelled = true }
  }, [project?.revision, activeFile, viewMode, filterKey])

  const selectedRow = useMemo(
    () => (selectedRowIndex === null ? null : rows.find((r) => r.rowIndex === selectedRowIndex) ?? null),
    [rows, selectedRowIndex]
  )
  const selectedGroup = useMemo(
    () => (selectedGroupKey === null ? null : groups.find((g) => g.baseId === selectedGroupKey) ?? null),
    [groups, selectedGroupKey]
  )

  // Options consumed by profiles whose selection is "filtered" or "selected".
  // They only make sense for units.csv groups, which are the only thing suffix
  // rules can operate on.
  const unifyOptions = useMemo(() => {
    if (activeFile !== 'units.csv') return {}
    const filteredKeys = viewMode === 'groups'
      ? groups.map((g) => g.baseId)
      : [...new Set(rows.map((r) => r.groupBaseId).filter((x): x is string => !!x))]
    return { selectedKeys: [...selectedKeys], filteredKeys }
  }, [activeFile, viewMode, groups, rows, selectedKeys])

  const selectFile = (name: string) => {
    setActiveFile(name)
    const f = project?.files.find((x) => x.name === name)
    if (f && name === 'units.csv') setViewMode('groups')
    else setViewMode('table')
  }

  const changeFilter = (patch: Partial<RowFilter>) => {
    setFilters((prev) => ({ ...prev, ...patch }))
    setSelectedKeys(new Set())
    setSelectedRowIndex(null)
    setSelectedGroupKey(null)
  }

  const refreshProject = useCallback(async (p: ProjectSummary) => {
    setProject(p)
  }, [])

  const applyEdit = useCallback(async (file: string, rowIndex: number, column: number, value: string) => {
    try {
      const res = await window.langStudio.applyCellEdit(file, rowIndex, column, value)
      setProject(res.project)
      notify('已保存到工作区')
      return true
    } catch (e) {
      notify(cleanError(e), 'error')
      return false
    }
  }, [notify])

  const applyAnnotation = useCallback(async (update: AnnotationUpdate) => {
    try {
      const res = await window.langStudio.updateAnnotation(update)
      setProject(res.project)
      setSelectedKeys(new Set())
      return true
    } catch (e) {
      notify(cleanError(e), 'error')
      return false
    }
  }, [notify])

  const resetAnnotation = useCallback(async (reset: AnnotationReset) => {
    try {
      const res = await window.langStudio.resetAnnotation(reset)
      setProject(res.project)
      notify('已恢复初始标注')
      return true
    } catch (e) {
      notify(cleanError(e), 'error')
      return false
    }
  }, [notify])

  const toggleStarRow = useCallback((row: FileRow) => {
    if (!project) return
    if (activeFile === 'units.csv' && row.groupBaseId) {
      void applyAnnotation({ target: 'unit', targetId: row.groupBaseId, patch: { favorite: !row.favorite } })
    } else {
      void applyAnnotation({ target: 'row', file: activeFile, targetId: row.id, patch: { favorite: !row.favorite } })
    }
  }, [activeFile, applyAnnotation, project])

  const toggleStarGroup = useCallback((group: GroupViewRow) => {
    void applyAnnotation({ target: 'unit', targetId: group.baseId, patch: { favorite: !group.favorite } })
  }, [applyAnnotation])

  const bulkAnnotate = async (patch: Partial<{ category: Category; favorite: boolean }>) => {
    if (!selectedKeys.size) return
    try {
      let res
      if (activeFile === 'units.csv') {
        res = await window.langStudio.bulkUpdateAnnotations({ target: 'unit', targetIds: [...selectedKeys], patch })
      } else {
        res = await window.langStudio.bulkUpdateAnnotations({ target: 'row', file: activeFile, targetIds: [...selectedKeys], patch })
      }
      setProject(res.project)
      setSelectedKeys(new Set())
      notify(`已批量更新 ${selectedKeys.size} 项`)
    } catch (e) {
      notify(cleanError(e), 'error')
    }
  }

  const onUndo = async () => {
    try {
      const res = await window.langStudio.undo()
      setProject(res.project)
      notify('已撤销')
    } catch (e) {
      notify(cleanError(e), 'error')
    }
  }

  const onRedo = async () => {
    try {
      const res = await window.langStudio.redo()
      setProject(res.project)
      notify('已重做')
    } catch (e) {
      notify(cleanError(e), 'error')
    }
  }

  const doExport = async (kind: 'full' | 'units') => {
    setExportMenu(false)
    try {
      const res = await window.langStudio.exportZip(kind)
      if (res) notify(`已导出：${res.path}（${res.entries} 个文件）`)
    } catch (e) {
      notify(cleanError(e), 'error')
    }
  }

  const doDeploy = async () => {
    setExportMenu(false)
    try {
      const res = await window.langStudio.deployToLang()
      if (res) notify(`已部署到 ${res.targetPath}；备份：${res.backupPath}`)
    } catch (e) {
      notify(cleanError(e), 'error')
    }
  }

  const exportAnnotations = async () => {
    setExportMenu(false)
    try {
      const p = await window.langStudio.exportAnnotationsToFile()
      if (p) notify(`标注已导出：${p}`)
    } catch (e) {
      notify(cleanError(e), 'error')
    }
  }

  const importAnnotations = async () => {
    setExportMenu(false)
    try {
      const res = await window.langStudio.importAnnotationsFromFile()
      if (res) {
        setProject(res.project)
        notify('标注已导入')
      }
    } catch (e) {
      notify(cleanError(e), 'error')
    }
  }

  const saveBlk = async (text: string) => {
    try {
      const res = await window.langStudio.applyBlkEdit(text)
      setProject(res.project)
      notify('localization.blk 已保存')
      return true
    } catch (e) {
      notify(cleanError(e), 'error')
      return false
    }
  }

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault()
    setDragging(false)
    if (opening) return
    const file = e.dataTransfer.files?.[0]
    if (!file) return
    try {
      const p = window.langStudio.pathForFile(file)
      if (p) await openPath(p)
    } catch (err) {
      notify(cleanError(err), 'error')
    }
  }

  // Global shortcuts. Text fields keep their native Ctrl+Z/Y; only project
  // shortcuts when not typing in a form control.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      const tag = el?.tagName ?? ''
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!el?.isContentEditable
      if (e.key === 'F1') { e.preventDefault(); notify('双击 / F2 编辑；Enter 保存；Ctrl+Z 撤销；Ctrl+K 搜索', 'info'); return }
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      const k = e.key.toLowerCase()
      if (k === 's') {
        e.preventDefault()
        notify('所有改动已自动保存到项目工作区')
        return
      }
      if (typing) return
      if (k === 'k') { e.preventDefault(); if (!modal) setModal('search'); return }
      if (modal) return
      if (k === 'z') { e.preventDefault(); if (e.shiftKey) void onRedo(); else void onUndo(); return }
      if (k === 'y') { e.preventDefault(); void onRedo(); return }
      if (k === 'e') { e.preventDefault(); setExportMenu((v) => !v) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [modal, project?.revision])

  const openGroupInTable = (baseId: string) => {
    setViewMode('table')
    setFilters({})
    setQueryInput(baseId)
    setSelectedGroupKey(null)
    setSelectedRowIndex(null)
    setSelectedKeys(new Set())
  }

  const categoryCounts = project?.annotationCounts
  const allLabel = (count?: number) => `全部${count !== undefined ? ' ' + count.toLocaleString() : ''}`

  if (showGameHub) {
    return (
      <GameHub
        onClose={() => setShowGameHub(false)}
        onOpenLangPath={(p) => { setShowGameHub(false); void openPath(p) }}
      />
    )
  }

  if (!project) {
    return (
      <div
        className={`app-shell welcome-shell ${dragging ? 'is-dragging' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
      >
        <div className="titlebar-drag" />
        <WelcomeView
          settings={settings}
          opening={opening}
          onOpenFolder={() => void openWithDialog('folder')}
          onOpenZip={() => void openWithDialog('zip')}
          onRecent={(p) => void openPath(p)}
          onOpenGameHub={() => setShowGameHub(true)}
          dragging={dragging}
        />
        {toast && <Toast toast={toast} onClose={() => setToast(null)} />}
      </div>
    )
  }

  return (
    <div
      className={`app-shell ${dragging ? 'is-dragging' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
    >
      <header className="topbar">
        <div className="brand drag-region">
          <div className="brand-mark"><span>W</span><span>T</span></div>
          <div className="brand-text">
            <div className="brand-name">WT STUDIO</div>
            <div className="brand-sub">LOCALIZATION & AUDIO WORKBENCH</div>
          </div>
        </div>
        <div className="project-chip no-drag" title={project.sourcePath}>
          <span className="project-dot" />
          <span className="project-name">{project.name}</span>
          <span className="chip-meta">{project.totalCsvFiles} CSV · {project.totalRows.toLocaleString()} 行</span>
        </div>
        <div className="topbar-spacer drag-region" />
        <div className="topbar-actions no-drag">
          <button className="icon-btn" title="搜索（Ctrl+K）" onClick={() => setModal('search')}><Search size={16} /></button>
          <button className="icon-btn" title="撤销（Ctrl+Z）" disabled={!project.hasUndo} onClick={() => void onUndo()}><Undo2 size={16} /></button>
          <button className="icon-btn" title="重做（Ctrl+Y）" disabled={!project.hasRedo} onClick={() => void onRedo()}><Redo2 size={16} /></button>
          <button className="icon-btn" title="游戏接入 / 配置 / 音效" onClick={() => setShowGameHub(true)}><Settings2 size={16} /></button>
          <span className="topbar-divider" />
          <button className="btn btn-ghost" onClick={() => setModal('rules')}><SlidersHorizontal size={15} />规则中心</button>
          <button className="btn btn-primary" onClick={() => setModal('unify')}><Sparkles size={15} />识别并统一</button>
          <div className="menu-wrap no-drag">
            <button className="btn btn-ghost" onClick={() => setExportMenu((v) => !v)}><Download size={15} />导出 <ChevronDown size={13} /></button>
            {exportMenu && (
              <div className="menu-panel" onMouseLeave={() => setExportMenu(false)}>
                <button onClick={() => void doExport('full')}><FileArchive size={15} /><span><b>导出完整 lang ZIP</b><small>56 个文件，含原版 backup</small></span></button>
                <button onClick={() => void doExport('units')}><FileText size={15} /><span><b>仅导出 units.csv ZIP</b><small>只替换当前版本名称表</small></span></button>
                <div className="menu-sep" />
                <button onClick={() => void doDeploy()}><Rocket size={15} /><span><b>部署到游戏 lang 目录</b><small>先自动备份，失败回滚</small></span></button>
                <div className="menu-sep" />
                <button onClick={() => void exportAnnotations()}><Download size={15} /><span><b>导出标注</b><small>JSON（含类别/星标/标签）</small></span></button>
                <button onClick={() => void importAnnotations()}><Upload size={15} /><span><b>导入标注</b><small>与内置/用户标注合并</small></span></button>
              </div>
            )}
          </div>
          <button className="icon-btn" title="校验" onClick={() => setModal('issues')}>
            <ShieldCheck size={16} />
            {(project.issues.errors > 0 || project.issues.warnings > 0) && (
              <span className={`issue-dot ${project.issues.errors > 0 ? 'error' : 'warn'}`}>{project.issues.errors + project.issues.warnings}</span>
            )}
          </button>
          <button className="icon-btn" title="返回欢迎页 / 打开其他项目" onClick={() => { setProject(null); setProfiles([]); setModal(null) }}><X size={16} /></button>
        </div>
      </header>

      <div className="workspace-body">
        <aside className="sidebar">
          <div className="sidebar-head">
            <div className="sidebar-title"><ListTree size={14} /> LANG FILES <span>{project.files.length}</span></div>
          </div>
          <FileTree
            files={project.files}
            activeFile={activeFile}
            onSelect={selectFile}
          />
          <div className="sidebar-foot">
            <div className="mini-stat"><span>已修改</span><b>{project.changedFiles} 文件 / {project.changedRows} 行</b></div>
            <div className="mini-stat"><span>内置空军</span><b>{project.builtinAirCount.toLocaleString()} 基名</b></div>
            <div className="mini-stat"><span>问题</span><b>{project.issues.errors} 错误 · {project.issues.warnings} 警告</b></div>
          </div>
        </aside>

        <main className="main-pane">
          <div className="file-header">
            <div className="file-heading">
              <div className="file-title-row">
                <h1>{activeFile}</h1>
                {activeMeta?.readOnly && <span className="tag tag-readonly">只读</span>}
                {activeMeta?.changed && <span className="tag tag-changed">已修改</span>}
                {activeFile === 'units.csv' && <span className="tag tag-core">CORE</span>}
              </div>
              <div className="file-purpose">{activeMeta?.purpose ?? '—'}</div>
            </div>
            <div className="file-header-actions">
                {activeFile === 'units.csv' && activeMeta?.kind === 'csv' && (
                <div className="segmented">
                  <button className={viewMode === 'groups' ? 'active' : ''} onClick={() => setViewMode('groups')}><Layers3 size={14} />载具组</button>
                  <button className={viewMode === 'table' ? 'active' : ''} onClick={() => setViewMode('table')}><Table2 size={14} />表格</button>
                </div>
              )}
              {activeMeta?.kind === 'csv' && (
                <div className="lang-quick">
                  <span>主语言</span>
                  <select value={effectivePrimary} onChange={(e) => setPrimaryLang(e.target.value)}>
                    {languageNames.map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                  {viewMode === 'table' && (
                    <>
                      <span>对照</span>
                      <select value={effectiveCompare} onChange={(e) => setCompareLang(e.target.value)}>
                        {languageNames.map((n) => <option key={n} value={n}>{n}</option>)}
                      </select>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {activeFile !== 'localization.blk' && !activeFile.startsWith('units.csv.backup') && (
            <div className="filter-bar">
              <button className={`chip ${!filters.category || filters.category === 'all' ? 'active' : ''}`} onClick={() => changeFilter({ category: undefined })}>
                {allLabel(fileTotal)}
              </button>
              {CATEGORIES.map((c) => (
                <button key={c} className={`chip ${filters.category === c ? 'active' : ''}`} onClick={() => changeFilter({ category: filters.category === c ? undefined : c })}>
                  <span className="cat-dot" style={{ background: CATEGORY_COLORS[c] }} />{categoryCountLabel(c)}
                  {activeFile === 'units.csv' && categoryCounts?.[c] !== undefined && <span className="chip-count">{categoryCounts[c]}</span>}
                </button>
              ))}
              <span className="filter-sep" />
              <button className={`chip ${filters.favoriteOnly ? 'active gold' : ''}`} onClick={() => changeFilter({ favoriteOnly: !filters.favoriteOnly })}><Star size={13} />收藏</button>
              <button className={`chip ${filters.changedOnly ? 'active' : ''}`} onClick={() => changeFilter({ changedOnly: !filters.changedOnly })}>已修改</button>
              <button className={`chip ${filters.issueOnly ? 'active' : ''}`} onClick={() => changeFilter({ issueOnly: !filters.issueOnly })}>有警告</button>
              <div className="filter-search">
                <Search size={14} />
                <input value={queryInput} onChange={(e) => setQueryInput(e.target.value)} placeholder="筛选 ID / 文本…" />
                {queryInput && <button className="tiny-clear" onClick={() => setQueryInput('')}><X size={13} /></button>}
              </div>
              <div className="filter-count">
                {loading ? <Loader2 size={14} className="spin" /> : <span>{filteredTotal.toLocaleString()} / {fileTotal.toLocaleString()} 条</span>}
              </div>
            </div>
          )}

          {selectedKeys.size > 0 && (
            <div className="bulk-bar">
              <span className="bulk-count"><Check size={14} />已选 {selectedKeys.size} 项</span>
              <span className="bulk-hint">批量设为</span>
              {CATEGORIES.map((c) => (
                <button key={c} className="btn btn-sm btn-ghost" onClick={() => void bulkAnnotate({ category: c })}>
                  <span className="cat-dot" style={{ background: CATEGORY_COLORS[c] }} />{categoryCountLabel(c)}
                </button>
              ))}
              <span className="filter-sep" />
              <button className="btn btn-sm btn-ghost" onClick={() => void bulkAnnotate({ favorite: true })}><Star size={13} />加星</button>
              <button className="btn btn-sm btn-ghost" onClick={() => void bulkAnnotate({ favorite: false })}>取消星</button>
              <button className="btn btn-sm btn-ghost" onClick={() => setSelectedKeys(new Set())}>清除选择</button>
            </div>
          )}

          <div className="content-area">
            {activeFile === 'localization.blk' ? (
              <BlkEditor text={blkText?.text ?? ''} originalText={blkText?.originalText ?? ''} onSave={saveBlk} notify={notify} />
            ) : activeFile.startsWith('units.csv.backup') ? (
              <BackupView meta={activeMeta} />
            ) : viewMode === 'groups' && activeFile === 'units.csv' && activeMeta?.kind === 'csv' ? (
              <GroupView
                groups={groups}
                primaryLang={effectivePrimary}
                header={activeMeta.header}
                selectedGroupKey={selectedGroupKey}
                onSelectGroup={(g) => { setSelectedGroupKey(g.baseId); setSelectedRowIndex(null) }}
                onOpenGroupInTable={openGroupInTable}
                onToggleStar={toggleStarGroup}
                selectedKeys={selectedKeys}
                onToggleSelect={(key) => {
                  setSelectedKeys((prev) => {
                    const next = new Set(prev)
                    if (next.has(key)) next.delete(key); else next.add(key)
                    return next
                  })
                }}
                onToggleSelectAll={(keys) => {
                  setSelectedKeys((prev) => {
                    const all = keys.length > 0 && keys.every((k) => prev.has(k))
                    return all ? new Set() : new Set(keys)
                  })
                }}
              />
            ) : (
              <TableView
                rows={rows}
                meta={activeMeta}
                primaryLang={effectivePrimary}
                compareLang={effectiveCompare}
                selectedRowIndex={selectedRowIndex}
                onSelectRow={(idx) => { setSelectedRowIndex(idx); setSelectedGroupKey(null) }}
                onToggleStar={toggleStarRow}
                onCommitEdit={(rowIndex, col, value) => void applyEdit(activeFile, rowIndex, col, value)}
                selectedKeys={selectedKeys}
                onToggleSelect={(key) => {
                  setSelectedKeys((prev) => {
                    const next = new Set(prev)
                    if (next.has(key)) next.delete(key); else next.add(key)
                    return next
                  })
                }}
                onToggleSelectAll={(keys) => {
                  setSelectedKeys((prev) => {
                    const all = keys.length > 0 && keys.every((k) => prev.has(k))
                    return all ? new Set() : new Set(keys)
                  })
                }}
              />
            )}
          </div>

          <footer className="statusbar">
            <div className="status-left">
              <span className="status-pill">{viewMode === 'groups' && activeFile === 'units.csv' ? '载具组视图' : '表格视图'}</span>
              {activeMeta?.kind === 'csv' && <span>{activeMeta.rowCount.toLocaleString()} 行 · {activeMeta.columnCount} 列</span>}
              {activeMeta?.kind === 'blk' && <span>{activeMeta.rowCount} 行 · 加载注册表</span>}
              {activeMeta?.multilineRows ? <span>{activeMeta.multilineRows} 条跨行文本</span> : null}
              {loading && <span className="status-loading"><Loader2 size={12} className="spin" />读取中…</span>}
            </div>
            <div className="status-right">
              <span><span className="status-key">CHINESE</span> 已启用</span>
              <span className="status-sep" />
              <span>{project.issues.errors} err · {project.issues.warnings} warn</span>
              <span className="status-sep" />
              <span>UTF-8 · CRLF · LF 混合原样保留</span>
            </div>
          </footer>
        </main>

        <aside className="inspector">
          {activeMeta?.kind === 'csv' && (viewMode === 'table' && activeFile === 'units.csv' || activeFile !== 'units.csv') ? (
            <Inspector
              file={activeMeta}
              row={selectedRow}
              primaryLang={effectivePrimary}
              onAnnotation={applyAnnotation}
              onResetAnnotation={resetAnnotation}
              onCommitEdit={(rowIndex, col, value) => void applyEdit(activeFile, rowIndex, col, value)}
              onClose={() => { setSelectedRowIndex(null) }}
            />
          ) : activeMeta?.kind === 'csv' && activeFile === 'units.csv' && viewMode === 'groups' ? (
            <GroupInspector
              file={activeMeta}
              group={selectedGroup}
              primaryLang={effectivePrimary}
              onAnnotation={applyAnnotation}
              onResetAnnotation={resetAnnotation}
              onOpenInTable={openGroupInTable}
              onClose={() => setSelectedGroupKey(null)}
            />
          ) : (
            <div className="inspector-empty">
              <div className="inspector-empty-mark"><FileText size={26} /></div>
              <div className="inspector-empty-title">未选择文件行</div>
              <p>从左侧选择一个文本文件，在表格中点击单元格或一行，这里会显示完整的多语言字段、标注和校验信息。</p>
            </div>
          )}
        </aside>
      </div>

      {modal === 'rules' && (
        <RuleCenterModal
          profiles={profiles}
          project={project}
          suggestedBaseId={selectedGroup?.baseId ?? (activeFile === 'units.csv' ? selectedRow?.groupBaseId : undefined)}
          onClose={() => setModal(null)}
          onProfilesChange={(p) => setProfiles(p)}
          onProjectChange={(p) => setProject(p)}
          notify={notify}
        />
      )}
      {modal === 'unify' && (
        <UnifyModal
          profiles={profiles}
          project={project}
          options={unifyOptions}
          defaultProfileId={settings.defaultProfileId}
          onClose={() => setModal(null)}
          onOpenRules={() => setModal('rules')}
          onProjectChange={(p) => setProject(p)}
          onProfilesChange={(p) => setProfiles(p)}
          notify={notify}
        />
      )}
      {modal === 'search' && (
        <SearchModal
          currentFile={activeFile}
          onClose={() => setModal(null)}
          onJump={(file, id) => {
            setModal(null)
            setActiveFile(file)
            setViewMode('table')
            setFilters({})
            setQueryInput(id)
            setSelectedRowIndex(null)
            setSelectedGroupKey(null)
            setSelectedKeys(new Set())
          }}
        />
      )}
      {modal === 'issues' && (
        <ValidationModal
          onClose={() => setModal(null)}
          onJump={(file, id) => {
            setModal(null)
            setActiveFile(file)
            setViewMode('table')
            setFilters({})
            setQueryInput(id)
            setSelectedRowIndex(null)
            setSelectedGroupKey(null)
          }}
        />
      )}
      {dragging && (
        <div className="drop-overlay">
          <div className="drop-card"><FolderOpen size={28} /><b>松开以打开 lang 文件夹 / ZIP</b><span>不会覆盖源文件；先复制到工作区</span></div>
        </div>
      )}
      {toast && <Toast toast={toast} onClose={() => setToast(null)} />}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Welcome                                                                    */
/* -------------------------------------------------------------------------- */

function WelcomeView({
  settings, opening, onOpenFolder, onOpenZip, onRecent, onOpenGameHub, dragging
}: {
  settings: AppSettings
  opening: boolean
  onOpenFolder: () => void
  onOpenZip: () => void
  onRecent: (p: string) => void
  onOpenGameHub: () => void
  dragging: boolean
}): React.ReactElement {
  const recent = settings.recentProjects ?? []
  return (
    <div className="welcome">
      <div className="welcome-grid" />
      <div className="welcome-inner">
        <div className="welcome-kicker"><span className="kicker-line" />WAR THUNDER · 本地工具</div>
        <h1 className="welcome-title">WT <span>STUDIO</span></h1>
        <div className="open-actions">
          <button className="btn btn-primary btn-lg" onClick={onOpenGameHub}><Settings2 size={18} />游戏接入 / Mod 开关</button>
          <button className="btn btn-ghost btn-lg" disabled={opening} onClick={onOpenFolder}><FolderOpen size={18} />{opening ? '正在打开…' : '打开 lang 文件夹'}</button>
          <button className="btn btn-ghost btn-lg" disabled={opening} onClick={onOpenZip}><FileArchive size={18} />打开 lang ZIP</button>
        </div>
        <div className="welcome-hint"><Upload size={13} /> 也可以把 ZIP 或文件夹拖到这里</div>
        {recent.length > 0 && (
          <div className="recent">
            <div className="recent-title">最近打开</div>
            {recent.slice(0, 5).map((p) => (
              <button key={p} className="recent-item" onClick={() => onRecent(p)} title={p}>
                <FolderOpen size={14} /><span className="recent-path">{p}</span><ArrowRight size={14} />
              </button>
            ))}
          </div>
        )}
        <div className="welcome-foot">
          <span>v2.3.0</span><span>OFFLINE · NO TELEMETRY</span><span>BUILT FOR GT730</span>
        </div>
      </div>
      {dragging && <div className="drop-overlay"><div className="drop-card"><FolderOpen size={28} /><b>松开以打开 lang 快照</b><span>ZIP 或包含 units.csv 的文件夹</span></div></div>}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* File tree                                                                  */
/* -------------------------------------------------------------------------- */

function FileTree({
  files, activeFile, onSelect
}: {
  files: FileMeta[]
  activeFile: string
  onSelect: (name: string) => void
}): React.ReactElement {
  const grouped = useMemo(() => {
    const m = new Map<string, FileMeta[]>()
    for (const f of files) {
      if (!m.has(f.group)) m.set(f.group, [])
      m.get(f.group)!.push(f)
    }
    const order = new Map(GROUP_ORDER.map((g, i) => [g, i]))
    return [...m.entries()].sort((a, b) => (order.get(a[0]) ?? 99) - (order.get(b[0]) ?? 99))
  }, [files])
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const toggle = (g: string) => setCollapsed((prev) => {
    const next = new Set(prev)
    if (next.has(g)) next.delete(g); else next.add(g)
    return next
  })
  return (
    <div className="file-tree">
      {grouped.map(([group, list]) => {
        const isCollapsed = collapsed.has(group)
        const changed = list.filter((f) => f.changed).length
        const issues = list.reduce((n, f) => n + f.errorCount + f.warningCount, 0)
        return (
          <div className="file-group" key={group}>
            <button className="file-group-title" onClick={() => toggle(group)}>
              {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
              <span>{group}</span>
              <span className="file-group-count">{list.length}</span>
              {changed > 0 && <span className="mini-change-dot" title={`${changed} 个已修改`} />}
              {issues > 0 && <span className="mini-warn-dot" title={`${issues} 个问题`} />}
            </button>
            {!isCollapsed && list.map((f) => (
              <button
                key={f.name}
                className={`file-item ${activeFile === f.name ? 'active' : ''}`}
                onClick={() => onSelect(f.name)}
                title={f.purpose}
              >
                <span className={`file-dot ${f.errorCount ? 'error' : f.warningCount ? 'warn' : f.changed ? 'changed' : ''}`} />
                <span className="file-item-main">
                  <span className="file-item-name">{f.name}</span>
                  <span className="file-item-purpose">{f.purpose}</span>
                </span>
                <span className="file-item-meta">
                  {f.kind === 'blk' ? 'BLK' : f.kind === 'backup' ? 'BACKUP' : f.rowCount.toLocaleString()}
                </span>
              </button>
            ))}
          </div>
        )
      })}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Table view                                                                 */
/* -------------------------------------------------------------------------- */

interface TableViewProps {
  rows: FileRow[]
  meta: FileMeta | null
  primaryLang: string
  compareLang: string
  selectedRowIndex: number | null
  onSelectRow: (idx: number) => void
  onToggleStar: (row: FileRow) => void
  onCommitEdit: (rowIndex: number, col: number, value: string) => void
  selectedKeys: Set<string>
  onToggleSelect: (key: string) => void
  onToggleSelectAll: (keys: string[]) => void
}

function TableView(props: TableViewProps): React.ReactElement {
  const { rows, meta, primaryLang, compareLang, selectedRowIndex, onSelectRow, onToggleStar, onCommitEdit, selectedKeys, onToggleSelect, onToggleSelectAll } = props
  const scrollRef = useRef<HTMLDivElement>(null)
  const [editing, setEditing] = useState<{ rowIndex: number; col: number } | null>(null)
  const cancelEdit = useRef(false)

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 38,
    overscan: 14
  })

  const header = meta?.header ?? []
  const langCol = Math.max(0, header.indexOf(`<${primaryLang}>`))
  const compareCol = Math.max(0, header.indexOf(`<${compareLang}>`))
  const columns = useMemo(() => {
    return `28px 28px 18px minmax(0, 1.05fr) minmax(0, 1.7fr) ${compareLang !== primaryLang ? 'minmax(0, 1.45fr) ' : ''}68px`
  }, [compareLang, primaryLang])

  const visibleCols = useMemo(() => {
    return compareLang !== primaryLang
      ? [{ name: primaryLang, index: langCol }, { name: compareLang, index: compareCol }]
      : [{ name: primaryLang, index: langCol }]
  }, [compareLang, primaryLang, langCol, compareCol])

  const allKeys = useMemo(() => uniqueSuffixKeys(rows), [rows])
  const allSelected = allKeys.length > 0 && allKeys.every((k) => selectedKeys.has(k))

  useEffect(() => {
    // Keep a selected row in view when selection comes from search/inspector.
    if (selectedRowIndex !== null) {
      const pos = rows.findIndex((r) => r.rowIndex === selectedRowIndex)
      if (pos >= 0) {
        const item = virtualizer.getVirtualItems().find((v) => v.index === pos)
        if (!item) virtualizer.scrollToIndex(pos, { align: 'center' })
      }
    }
  }, [selectedRowIndex])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'F2' || selectedRowIndex === null) return
      if (document.querySelector('.modal-backdrop')) return
      const el = e.target as HTMLElement | null
      const tag = el?.tagName ?? ''
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      e.preventDefault()
      setEditing({ rowIndex: selectedRowIndex, col: langCol })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedRowIndex, rows, langCol])

  if (!rows.length) {
    return (
      <div className="empty-state">
        <div className="empty-mark"><Search size={26} /></div>
        <b>没有符合条件的行</b>
        <p>调整上方筛选，或清空筛选文本。</p>
      </div>
    )
  }

  return (
    <div className="table-shell">
      <div className="vt-header" style={{ gridTemplateColumns: columns }}>
        <div className="vt-c"><input type="checkbox" checked={allSelected} onChange={() => onToggleSelectAll(allKeys)} aria-label="全选" /></div>
        <div className="vt-c" />
        <div className="vt-c">●</div>
        <div className="vt-c">base_id</div>
        {visibleCols.map((c) => <div className="vt-c" key={c.name}>{c.name}</div>)}
        <div className="vt-c">类别</div>
      </div>
      <div className="vt-scroll" ref={scrollRef}>
        <div className="vt-inner" style={{ height: `${virtualizer.getTotalSize()}px` }}>
          {virtualizer.getVirtualItems().map((vi) => {
            const row = rows[vi.index]
            if (!row) return null
            const isSelected = selectedRowIndex === row.rowIndex
            const groupKey = row.groupBaseId ?? row.id
            const isChecked = selectedKeys.has(groupKey)
            const primaryVal = row.fields[langCol] ?? ''
            const compareVal = compareCol >= 0 ? row.fields[compareCol] ?? '' : ''
            return (
              <div
                key={`${row.rowIndex}-${row.id}`}
                className={`vt-row ${isSelected ? 'selected' : ''} ${row.changed ? 'changed' : ''}`}
                style={{ height: 38, transform: `translateY(${vi.start}px)`, gridTemplateColumns: columns }}
                onClick={() => onSelectRow(row.rowIndex)}
                onDoubleClick={() => { setEditing({ rowIndex: row.rowIndex, col: langCol }); onSelectRow(row.rowIndex) }}
              >
                <div className="vt-c no-drag" onClick={(e) => e.stopPropagation()}>
                  <input type="checkbox" checked={isChecked} onChange={() => onToggleSelect(groupKey)} aria-label="选择" />
                </div>
                <div className="vt-c no-drag" onClick={(e) => e.stopPropagation()}>
                  <button className={`star-btn ${row.favorite ? 'on' : ''}`} onClick={() => onToggleStar(row)} title={row.favorite ? '取消收藏' : '收藏'}>
                    <Star size={14} fill={row.favorite ? 'currentColor' : 'none'} />
                  </button>
                </div>
                <div className="vt-c">
                  {row.errorCount > 0 ? <span className="row-dot error" title={`${row.errorCount} 个错误`} /> : row.warningCount > 0 ? <span className="row-dot warn" title={`${row.warningCount} 个警告`} /> : row.changed ? <span className="row-dot changed" /> : <span className="row-dot faint" />}
                </div>
                <div className="vt-c mono id-cell" title={row.id}>{row.id}</div>
                {visibleCols.map((c) => {
                  const isEditing = editing?.rowIndex === row.rowIndex && editing?.col === c.index
                  const val = row.fields[c.index] ?? ''
                  return (
                    <div
                      className={`vt-c text-cell ${isEditing ? 'editing' : ''}`}
                      key={`${row.rowIndex}-${c.index}`}
                      onDoubleClick={(e) => { e.stopPropagation(); setEditing({ rowIndex: row.rowIndex, col: c.index }); onSelectRow(row.rowIndex) }}
                      title={isEditing ? undefined : flatten(val)}
                    >
                      {isEditing ? (
                        <EditTextarea
                          initial={val}
                          onDone={(next, cancelled) => {
                            if (!cancelled && next !== val) onCommitEdit(row.rowIndex, c.index, next)
                            setEditing(null)
                          }}
                        />
                      ) : (
                        <span className="text-ellipsis">{val ? flatten(val) : <i className="empty-val">（空）</i>}</span>
                      )}
                    </div>
                  )
                })}
                <div className="vt-c">
                  <span className="cat-chip" style={{ color: CATEGORY_COLORS[row.category ?? 'other'], borderColor: CATEGORY_COLORS[row.category ?? 'other'] }}>
                    <span className="cat-dot" style={{ background: CATEGORY_COLORS[row.category ?? 'other'] }} />{shortCategoryLabel(row.category ?? 'other')}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function EditTextarea({ initial, onDone }: { initial: string; onDone: (value: string, cancelled: boolean) => void }): React.ReactElement {
  const [val, setVal] = useState(initial)
  const ref = useRef<HTMLTextAreaElement>(null)
  const cancelled = useRef(false)
  useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [])
  return (
    <textarea
      ref={ref}
      className="cell-editor"
      value={val}
      onChange={(e) => setVal(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onBlur={() => { if (!cancelled.current) onDone(val, false) }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          cancelled.current = true
          onDone(initial, true)
        } else if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault()
          ref.current?.blur()
        } else if (e.key === 'Tab') {
          e.preventDefault()
          ref.current?.blur()
        }
      }}
    />
  )
}

/* -------------------------------------------------------------------------- */
/* Group view                                                                 */
/* -------------------------------------------------------------------------- */

function GroupView({
  groups, primaryLang, header, selectedGroupKey, onSelectGroup, onOpenGroupInTable, onToggleStar, selectedKeys, onToggleSelect, onToggleSelectAll
}: {
  groups: GroupViewRow[]
  primaryLang: string
  header: string[]
  selectedGroupKey: string | null
  onSelectGroup: (g: GroupViewRow) => void
  onOpenGroupInTable: (baseId: string) => void
  onToggleStar: (g: GroupViewRow) => void
  selectedKeys: Set<string>
  onToggleSelect: (key: string) => void
  onToggleSelectAll: (keys: string[]) => void
}): React.ReactElement {
  const scrollRef = useRef<HTMLDivElement>(null)
  const langIndex = header.indexOf(`<${primaryLang}>`)
  const suffixOrder = ['_shop', '_0', '_1', '_2', '_3']
  const columns = '28px 28px 68px minmax(0, 1.3fr) repeat(5, minmax(0, 1fr)) 40px'
  const virtualizer = useVirtualizer({
    count: groups.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 44,
    overscan: 12
  })
  const allKeys = useMemo(() => groups.map((g) => g.baseId), [groups])
  const allSelected = allKeys.length > 0 && allKeys.every((k) => selectedKeys.has(k))

  if (!groups.length) {
    return (
      <div className="empty-state">
        <div className="empty-mark"><Layers3 size={26} /></div>
        <b>没有符合条件的载具组</b>
        <p>调整类别或筛选条件再试。</p>
      </div>
    )
  }

  return (
    <div className="table-shell group-shell">
      <div className="vt-header group-header" style={{ gridTemplateColumns: columns }}>
        <div className="vt-c"><input type="checkbox" checked={allSelected} onChange={() => onToggleSelectAll(allKeys)} aria-label="全选载具组" /></div>
        <div className="vt-c" />
        <div className="vt-c">类别</div>
        <div className="vt-c">base_id</div>
        {suffixOrder.map((s) => <div className="vt-c suffix-col" key={s}>{s}</div>)}
        <div className="vt-c">状态</div>
      </div>
      <div className="vt-scroll" ref={scrollRef}>
        <div className="vt-inner" style={{ height: `${virtualizer.getTotalSize()}px` }}>
          {virtualizer.getVirtualItems().map((vi) => {
            const g = groups[vi.index]
            if (!g) return null
            const isSelected = selectedGroupKey === g.baseId
            const isChecked = selectedKeys.has(g.baseId)
            const suffixMap = new Map(g.suffixes.map((s) => [s.suffix, s]))
            return (
              <div
                key={g.baseId}
                className={`vt-row group-row ${isSelected ? 'selected' : ''} ${g.changed ? 'changed' : ''}`}
                style={{ height: 44, transform: `translateY(${vi.start}px)`, gridTemplateColumns: columns }}
                onClick={() => onSelectGroup(g)}
                onDoubleClick={() => onOpenGroupInTable(g.baseId)}
                title="双击在表格中打开此载具组"
              >
                <div className="vt-c no-drag" onClick={(e) => e.stopPropagation()}>
                  <input type="checkbox" checked={isChecked} onChange={() => onToggleSelect(g.baseId)} aria-label="选择载具组" />
                </div>
                <div className="vt-c no-drag" onClick={(e) => e.stopPropagation()}>
                  <button className={`star-btn ${g.favorite ? 'on' : ''}`} onClick={() => onToggleStar(g)} title={g.favorite ? '取消收藏' : '收藏'}>
                    <Star size={14} fill={g.favorite ? 'currentColor' : 'none'} />
                  </button>
                </div>
                <div className="vt-c">
                  <span className="cat-chip" style={{ color: CATEGORY_COLORS[g.category], borderColor: CATEGORY_COLORS[g.category] }}>
                    <span className="cat-dot" style={{ background: CATEGORY_COLORS[g.category] }} />{shortCategoryLabel(g.category)}
                  </span>
                </div>
                <div className="vt-c mono id-cell" title={g.baseId}>{g.baseId}</div>
                {suffixOrder.map((s) => {
                  const sv = suffixMap.get(s)
                  const val = sv?.fields && langIndex >= 0 ? sv.fields[langIndex] ?? '' : ''
                  return (
                    <div
                      key={s}
                      className={`vt-c text-cell suffix-cell ${sv?.changed ? 'suffix-changed' : ''} ${!sv ? 'suffix-missing' : ''}`}
                      title={sv?.fields ? flatten(sv.fields[header.indexOf('<English>')] ?? '') : '此载具没有该后缀'}
                    >
                      {sv ? <span className="text-ellipsis">{val ? flatten(val) : <i className="empty-val">（空）</i>}</span> : <span className="suffix-dash">—</span>}
                      {sv && (sv.errorCount > 0 || sv.warningCount > 0) && <span className={`row-dot ${sv.errorCount ? 'error' : 'warn'}`} />}
                    </div>
                  )
                })}
                <div className="vt-c">
                  {g.changed ? <span className="state-tag changed">已改</span> : g.errorCount ? <span className="state-tag error">错误</span> : g.warningCount ? <span className="state-tag warn">警告</span> : <span className="state-tag">OK</span>}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Inspector                                                                  */
/* -------------------------------------------------------------------------- */

function LanguageList({
  file, fields, onCommit
}: {
  file: FileMeta
  fields: string[]
  onCommit: (column: number, value: string) => void
}): React.ReactElement {
  const langCols = useMemo(() => {
    return file.header
      .map((h, i) => ({ h, i }))
      .filter(({ h }) => h.startsWith('<') && !['<ID|readonly|noverify>', '<Comments>', '<max_chars>'].includes(h))
      .map(({ h, i }) => ({ name: h.slice(1, -1), index: i, value: fields[i] ?? '' }))
  }, [file.header, fields])
  return (
    <div className="lang-list">
      {langCols.map((l) => (
        <LanguageField key={l.name} name={l.name} value={l.value} onCommit={(v) => onCommit(l.index, v)} />
      ))}
    </div>
  )
}

function LanguageField({ name, value, onCommit }: { name: string; value: string; onCommit: (v: string) => void }): React.ReactElement {
  const [val, setVal] = useState(value)
  const [dirty, setDirty] = useState(false)
  useEffect(() => { setVal(value); setDirty(false) }, [value])
  const rows = Math.min(5, Math.max(1, val.split('\n').length))
  return (
    <label className={`lang-field ${dirty ? 'dirty' : ''}`}>
      <span className="lang-name">{name}</span>
      <textarea
        value={val}
        rows={rows}
        onChange={(e) => { setVal(e.target.value); setDirty(e.target.value !== value) }}
        onBlur={() => { if (dirty && val !== value) { onCommit(val); setDirty(false) } }}
        spellCheck={false}
      />
    </label>
  )
}

function CategoryButtons({ value, onChange }: { value: Category; onChange: (c: Category) => void }): React.ReactElement {
  return (
    <div className="cat-seg">
      {CATEGORIES.map((c) => (
        <button key={c} className={value === c ? 'active' : ''} style={{ '--cat-color': CATEGORY_COLORS[c] } as React.CSSProperties} onClick={() => onChange(c)}>
          <span className="cat-dot" style={{ background: CATEGORY_COLORS[c] }} />{CATEGORY_LABELS[c]}
        </button>
      ))}
    </div>
  )
}

function TagEditor({ tags, onCommit }: { tags: string[]; onCommit: (tags: string[]) => void }): React.ReactElement {
  const [val, setVal] = useState(tags.join(', '))
  useEffect(() => setVal(tags.join(', ')), [tags.join('|')])
  return (
    <input
      className="input input-sm"
      value={val}
      placeholder="标签，用逗号分隔…"
      onChange={(e) => setVal(e.target.value)}
      onBlur={() => {
        const next = val.split(/[,，]/).map((x) => x.trim()).filter(Boolean)
        if (next.join('\u0000') !== tags.join('\u0000')) onCommit(next)
      }}
    />
  )
}

function NoteEditor({ note, onCommit }: { note: string; onCommit: (note: string) => void }): React.ReactElement {
  const [val, setVal] = useState(note)
  useEffect(() => setVal(note), [note])
  return (
    <textarea
      className="input note-input"
      value={val}
      rows={2}
      placeholder="给这辆车 / 这一行写点备注…"
      onChange={(e) => setVal(e.target.value)}
      onBlur={() => { if (val !== note) onCommit(val) }}
    />
  )
}

function Inspector({
  file, row, primaryLang, onAnnotation, onResetAnnotation, onCommitEdit, onClose
}: {
  file: FileMeta
  row: FileRow | null
  primaryLang: string
  onAnnotation: (u: AnnotationUpdate) => Promise<boolean>
  onResetAnnotation: (r: AnnotationReset) => Promise<boolean>
  onCommitEdit: (rowIndex: number, col: number, value: string) => void
  onClose: () => void
}): React.ReactElement {
  if (!row) {
    return (
      <div className="inspector-empty">
        <div className="inspector-empty-mark"><FileText size={26} /></div>
        <div className="inspector-empty-title">点击一行查看详情</div>
        <p>右侧会显示这一行的 21 种语言字段、类别/收藏/标签，并可直接编辑。双击单元格或在这里失焦保存。</p>
        <div className="inspector-tips"><span><kbd>F2</kbd> / 双击编辑</span><span><kbd>Enter</kbd> 保存</span><span><kbd>Esc</kbd> 取消</span></div>
      </div>
    )
  }
  const targetUnit = file.name === 'units.csv' && !!row.groupBaseId
  const setCategory = (c: Category) => {
    if (targetUnit) void onAnnotation({ target: 'unit', targetId: row.groupBaseId!, patch: { category: c } })
    else void onAnnotation({ target: 'row', file: file.name, targetId: row.id, patch: { category: c } })
  }
  const setFavorite = () => {
    if (targetUnit) void onAnnotation({ target: 'unit', targetId: row.groupBaseId!, patch: { favorite: !row.favorite } })
    else void onAnnotation({ target: 'row', file: file.name, targetId: row.id, patch: { favorite: !row.favorite } })
  }
  const setTags = (tags: string[]) => {
    if (targetUnit) void onAnnotation({ target: 'unit', targetId: row.groupBaseId!, patch: { tags } })
    else void onAnnotation({ target: 'row', file: file.name, targetId: row.id, patch: { tags } })
  }
  const setNote = (note: string) => {
    if (targetUnit) void onAnnotation({ target: 'unit', targetId: row.groupBaseId!, patch: { note } })
    else void onAnnotation({ target: 'row', file: file.name, targetId: row.id, patch: { note } })
  }
  const langIdx = file.header.indexOf(`<${primaryLang}>`)
  return (
    <div className="inspector-inner">
      <div className="inspector-head">
        <div>
          <div className="inspector-kicker">{targetUnit ? 'VEHICLE GROUP' : 'SELECTED ROW'} <span>· {row.changed ? '已修改' : '未修改'}</span></div>
          <div className="inspector-id mono" title={row.id}>{row.id}</div>
        </div>
        <button className="icon-btn icon-btn-sm" onClick={onClose} title="取消选择"><X size={14} /></button>
      </div>
      <div className="inspector-scroll">
        <section className="insp-section">
          <div className="insp-label">标注 / 收藏</div>
          <div className="ann-star-row">
            <button className={`favorite-toggle ${row.favorite ? 'on' : ''}`} onClick={setFavorite}>
              <Star size={15} fill={row.favorite ? 'currentColor' : 'none'} />{row.favorite ? '已收藏' : '收藏'}
            </button>
            <button
              className="btn btn-ghost btn-sm"
              title="清除该载具/行的用户覆盖，回到内置或初始标注"
              onClick={() => {
                if (targetUnit) void onResetAnnotation({ target: 'unit', targetId: row.groupBaseId! })
                else void onResetAnnotation({ target: 'row', file: file.name, targetId: row.id })
              }}
            ><RefreshCw size={12} />恢复初始</button>
          </div>
          <CategoryButtons value={row.category ?? 'other'} onChange={setCategory} />
          <TagEditor tags={row.tags ?? []} onCommit={setTags} />
          <NoteEditor note={row.note ?? ''} onCommit={setNote} />
        </section>

        <section className="insp-section">
          <div className="insp-label">当前主语言预览 <span className="mono dim">{file.header[langIdx] ?? ''}</span></div>
          <div className="preview-box">{row.fields[langIdx] ? flatten(row.fields[langIdx]).slice(0, 500) : <i>（空）</i>}</div>
        </section>

        <section className="insp-section">
          <div className="insp-label">全部语言 <span className="dim">失焦自动保存当前文件</span></div>
          <LanguageList file={file} fields={row.fields} onCommit={(col, val) => onCommitEdit(row.rowIndex, col, val)} />
        </section>

        <section className="insp-section">
          <div className="insp-label">元数据</div>
          <div className="meta-table">
            <span>文件</span><b>{file.name}</b>
            <span>原始 SHA</span><b className="mono">{file.originalSha256.slice(0, 16)}…</b>
            <span>当前 SHA</span><b className="mono">{file.sha256.slice(0, 16)}…</b>
            <span>列数</span><b>{file.columnCount}</b>
            <span>行号</span><b>#{row.rowIndex + 1}</b>
          </div>
        </section>
      </div>
    </div>
  )
}

function GroupInspector({
  file, group, primaryLang, onAnnotation, onResetAnnotation, onOpenInTable, onClose
}: {
  file: FileMeta
  group: GroupViewRow | null
  primaryLang: string
  onAnnotation: (u: AnnotationUpdate) => Promise<boolean>
  onResetAnnotation: (r: AnnotationReset) => Promise<boolean>
  onOpenInTable: (baseId: string) => void
  onClose: () => void
}): React.ReactElement {
  if (!group) {
    return (
      <div className="inspector-empty">
        <div className="inspector-empty-mark"><Layers3 size={26} /></div>
        <div className="inspector-empty-title">点击一个载具组</div>
        <p>这里会显示同一载具的 <code>_shop / _0 / _1 / _2 / _3</code> 全部名称。双击空白处或任意后缀格可跳到表格编辑。</p>
        <div className="inspector-tips"><span><Star size={12} /> 标注收藏</span><span>批量选择</span><span>双击进表格</span></div>
      </div>
    )
  }
  const setCat = (c: Category) => void onAnnotation({ target: 'unit', targetId: group.baseId, patch: { category: c } })
  const setFav = () => void onAnnotation({ target: 'unit', targetId: group.baseId, patch: { favorite: !group.favorite } })
  const setTags = (tags: string[]) => void onAnnotation({ target: 'unit', targetId: group.baseId, patch: { tags } })
  const setNote = (note: string) => void onAnnotation({ target: 'unit', targetId: group.baseId, patch: { note } })
  const langIdx = file.header.indexOf(`<${primaryLang}>`)
  return (
    <div className="inspector-inner">
      <div className="inspector-head">
        <div>
          <div className="inspector-kicker">VEHICLE GROUP <span>· {group.suffixes.length} 个后缀</span></div>
          <div className="inspector-id mono" title={group.baseId}>{group.baseId}</div>
        </div>
        <button className="icon-btn icon-btn-sm" onClick={onClose} title="取消选择"><X size={14} /></button>
      </div>
      <div className="inspector-scroll">
        <section className="insp-section">
          <div className="insp-label">标注 / 收藏</div>
          <div className="ann-star-row">
            <button className={`favorite-toggle ${group.favorite ? 'on' : ''}`} onClick={setFav}><Star size={15} fill={group.favorite ? 'currentColor' : 'none'} />{group.favorite ? '已收藏' : '收藏'}</button>
            <button
              className="btn btn-ghost btn-sm"
              title="清除该载具组的用户覆盖，回到内置/初始标注"
              onClick={() => void onResetAnnotation({ target: 'unit', targetId: group.baseId })}
            ><RefreshCw size={12} />恢复初始</button>
          </div>
          <CategoryButtons value={group.category} onChange={setCat} />
          <TagEditor tags={group.tags} onCommit={setTags} />
          <NoteEditor note={group.note} onCommit={setNote} />
        </section>
        <section className="insp-section">
          <div className="insp-label">全距离后缀对照 <span className="dim">主语言 {primaryLang}</span></div>
          <div className="suffix-list">
            {['_shop', '_0', '_1', '_2', '_3'].map((s) => {
              const sv = group.suffixes.find((x) => x.suffix === s)
              const val = sv?.fields && langIdx >= 0 ? sv.fields[langIdx] ?? '' : ''
              return (
                <div key={s} className={`suffix-row ${sv?.changed ? 'changed' : ''}`}>
                  <span className="suffix-label mono">{s}</span>
                  <span className="suffix-value">{sv ? (val ? flatten(val) : <i>（空）</i>) : <i>—</i>}</span>
                  {sv && (sv.errorCount > 0 || sv.warningCount > 0) && <AlertTriangle size={13} />}
                </div>
              )
            })}
          </div>
          <button className="btn btn-sm btn-ghost btn-block" onClick={() => onOpenInTable(group.baseId)}><Table2 size={13} />在表格中编辑此载具组 <ArrowRight size={12} /></button>
        </section>
        <section className="insp-section">
          <div className="insp-label">状态</div>
          <div className="meta-table">
            <span>已修改</span><b>{group.changed ? '是，目标后缀已变化' : '否'}</b>
            <span>错误 / 警告</span><b>{group.errorCount} / {group.warningCount}</b>
            <span>非标准后缀</span><b>{group.hasNonStandardSuffix ? group.otherSuffixRows.map((x) => x.suffix).join(' ') : '无'}</b>
          </div>
        </section>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* BLK / backup views                                                         */
/* -------------------------------------------------------------------------- */

function BlkEditor({ text, originalText, onSave, notify }: {
  text: string
  originalText: string
  onSave: (text: string) => Promise<boolean>
  notify: (t: string, k?: 'ok' | 'error' | 'info') => void
}): React.ReactElement {
  const [val, setVal] = useState(text)
  const [advanced, setAdvanced] = useState(false)
  useEffect(() => setVal(text), [text])
  const changed = val !== text
  return (
    <div className="blk-view">
      <div className="blk-head">
        <div>
          <div className="blk-title"><BookOpen size={16} />localization.blk</div>
          <div className="blk-sub">加载注册表 · locTable 54 个 CSV · text_translation 21 种语言 · 高级模式才可编辑</div>
        </div>
        <div className="blk-actions">
          <button className={`btn btn-sm ${advanced ? 'btn-ghost' : 'btn-ghost'}`} onClick={() => setAdvanced((v) => !v)}><Settings2 size={13} />{advanced ? '锁定为只读' : '进入高级源码编辑'}</button>
          {advanced && <button className="btn btn-sm btn-primary" disabled={!changed} onClick={async () => { const ok = await onSave(val); if (ok) setAdvanced(false) }}><Check size={13} />保存修改</button>}
        </div>
      </div>
      <div className="blk-note"><Info size={13} />默认只读。源码模式会先校验大括号、locTable 引用与语言列表；缺少文件会阻断保存。</div>
      <textarea
        className={`blk-textarea ${advanced ? '' : 'readonly'}`}
        value={val}
        readOnly={!advanced}
        spellCheck={false}
        onChange={(e) => setVal(e.target.value)}
      />
      {changed && !advanced && <div className="blk-warning">有未保存的修改；进入高级模式并可保存。</div>}
    </div>
  )
}

function BackupView({ meta }: { meta: FileMeta | null }): React.ReactElement {
  return (
    <div className="empty-state backup-state">
      <div className="empty-mark"><ShieldCheck size={26} /></div>
      <b>原版 units.csv 备份（只读）</b>
      <p>这是修改前的原始文件，位于 <code>units.csv.backup_20261228_003801</code>。<br />它不在 <code>localization.blk</code> 的 locTable 中，游戏不会加载它；用于回退或对照。</p>
      <div className="backup-stats">
        <span>SHA-256</span><code>{meta?.sha256.slice(0, 24)}…</code>
        <span>行数</span><b>{meta?.rowCount.toLocaleString() ?? '—'}</b>
        <span>列数</span><b>{meta?.columnCount ?? '—'}</b>
      </div>
      <p className="dim">如需恢复原版，请将备份文件复制并重命名为 <code>units.csv</code>（务必先备份当前文件）。</p>
    </div>
  )
}

function Toast({ toast, onClose }: { toast: { kind: 'ok' | 'error' | 'info'; text: string }; onClose: () => void }): React.ReactElement {
  return (
    <div className={`toast toast-${toast.kind}`}>
      {toast.kind === 'error' ? <AlertCircle size={16} /> : toast.kind === 'info' ? <Info size={16} /> : <Check size={16} />}
      <span>{toast.text}</span>
      <button onClick={onClose}><X size={13} /></button>
    </div>
  )
}
