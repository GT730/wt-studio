import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  Info,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  Wand2,
  X
} from 'lucide-react'
import type {
  Category,
  FieldScope,
  ProjectSummary,
  Suffix,
  UnifyPreview,
  UnifyPreviewItem,
  UnifyProfile,
  ValidationIssue
} from '../../shared/types'
import { CATEGORIES, CATEGORY_LABELS, SUFFIXES } from '../../shared/types'

export interface NotifyFn {
  (text: string, kind?: 'ok' | 'error' | 'info'): void
}

function ModalShell({
  title, kicker, icon, onClose, children, footer, className = ''
}: {
  title: string
  kicker?: string
  icon?: React.ReactNode
  onClose: () => void
  children: React.ReactNode
  footer?: React.ReactNode
  className?: string
}): React.ReactElement {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className={`modal ${className}`} role="dialog" aria-modal="true">
        <div className="modal-head">
          <div className="modal-title-wrap">
            {icon && <div className="modal-icon">{icon}</div>}
            <div>
              {kicker && <div className="modal-kicker">{kicker}</div>}
              <div className="modal-title">{title}</div>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="关闭"><X size={16} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  )
}

function deepClone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T
}

function normalizeSuffix(v: string): Suffix | '' {
  return (SUFFIXES as string[]).includes(v) ? (v as Suffix) : ''
}

function parseTargets(v: string): Suffix[] {
  return v.split(/[,，\s]+/).map((s) => s.trim()).filter(Boolean).map(normalizeSuffix).filter(Boolean) as Suffix[]
}

function fieldScopeLabel(f: FieldScope): string {
  if (f === 'all-content') return '全部内容（21 语言 + Comments + max_chars）'
  if (f.languages.includes('<Chinese>')) return '仅中文'
  if (f.languages.includes('<English>')) return '仅英文'
  return '自定义语言'
}

function profileBrief(p: UnifyProfile): string {
  return `${p.categories.map((c) => CATEGORY_LABELS[c]).join('/')} · ${p.rule.source} → ${p.rule.targets.join(',') || '—'}`
}

function suffixMeaning(s: Suffix): string {
  switch (s) {
    case '_shop': return '商店/菜单名称'
    case '_0': return '完整名称'
    case '_1': return '近/中距离显示名'
    case '_2': return '远距离显示名'
    case '_3': return '备用变体名'
  }
}

function rulePlainSummary(p: UnifyProfile): string {
  const cats = p.categories.map((c) => CATEGORY_LABELS[c]).join('、') || '未选类别'
  const targets = p.rule.targets.map((s) => `${s}（${suffixMeaning(s)}）`).join('、') || '未选目标'
  const mode = p.rule.mode === 'overwrite' ? '目标已有文本也直接替换' : '只填空目标，已有文本保留'
  const fields = p.rule.fields === 'all-content' ? '全部内容（21 语言 + Comments + max_chars）' : p.rule.fields.languages.includes('<Chinese>') ? '仅中文列' : p.rule.fields.languages.includes('<English>') ? '仅英文列' : '自定义语言列'
  return `对「${cats}」：把 ${p.rule.source}（${suffixMeaning(p.rule.source)}）复制到 ${targets}；${mode}；字段范围：${fields}。`
}

/* -------------------------------------------------------------------------- */
/* Rule center                                                                */
/* -------------------------------------------------------------------------- */

export function RuleCenterModal({
  profiles, project, suggestedBaseId, onClose, onProfilesChange, onProjectChange, notify
}: {
  profiles: UnifyProfile[]
  project: ProjectSummary
  suggestedBaseId?: string
  onClose: () => void
  onProfilesChange: (p: UnifyProfile[]) => void
  onProjectChange: (p: ProjectSummary) => void
  notify: NotifyFn
}): React.ReactElement {
  const initial = profiles.find((p) => p.id === 'builtin-half') ?? profiles[0]
  const [selectedId, setSelectedId] = useState(initial?.id ?? '')
  const [draft, setDraft] = useState<UnifyProfile | null>(() => (initial ? deepClone(initial) : null))
  const [overrideBase, setOverrideBase] = useState(suggestedBaseId ?? '')
  const [overrideSource, setOverrideSource] = useState<Suffix | ''>('')
  const [overrideTargets, setOverrideTargets] = useState('_1,_2')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const p = profiles.find((x) => x.id === selectedId) ?? profiles[0]
    if (p) {
      setSelectedId(p.id)
      setDraft(deepClone(p))
      setDirty(false)
    }
  }, [selectedId, profiles])

  const update = (patch: Partial<UnifyProfile>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d))
    setDirty(true)
  }
  const updateRule = (patch: Partial<UnifyProfile['rule']>) => {
    setDraft((d) => (d ? { ...d, rule: { ...d.rule, ...patch } } : d))
    setDirty(true)
  }
  const chooseProfile = (id: string) => {
    if (id === selectedId) return
    if (dirty && !window.confirm('当前规则有未保存的修改，切换后这些修改会丢失。继续切换？')) return
    setSelectedId(id)
  }
  const applyTemplate = (kind: 'air-full' | 'all-full' | 'fill-only') => {
    if (!draft) return
    const next = deepClone(draft)
    next.categories = kind === 'air-full' ? ['air'] : [...CATEGORIES]
    next.selection = 'all'
    next.rule = {
      ...next.rule,
      source: '_0',
      fallback: [],
      targets: ['_1', '_2'],
      fields: 'all-content',
      mode: kind === 'fill-only' ? 'fill-empty' : 'overwrite'
    }
    setDraft(next)
    setDirty(true)
  }
  const setFieldScope = (v: string) => {
    const fs: FieldScope = v === 'all-content' ? 'all-content' : v === 'zh' ? { languages: ['<Chinese>'] } : v === 'en' ? { languages: ['<English>'] } : 'all-content'
    updateRule({ fields: fs })
  }
  const fieldScopeValue = draft ? (draft.rule.fields === 'all-content' ? 'all-content' : draft.rule.fields.languages.includes('<Chinese>') ? 'zh' : draft.rule.fields.languages.includes('<English>') ? 'en' : 'all-content') : 'all-content'

  const save = async () => {
    if (!draft) return
    if (!draft.name.trim()) { notify('请填写规则名称', 'error'); return }
    if (!draft.categories.length) { notify('至少选一个作用类别', 'error'); return }
    setSaving(true)
    try {
      const res = await window.langStudio.saveProfile(draft)
      onProfilesChange(res.profiles)
      onProjectChange(res.project)
      setDirty(false)
      notify('规则已保存')
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e), 'error')
    } finally { setSaving(false) }
  }

  const clone = async () => {
    if (!draft) return
    const copy: UnifyProfile = deepClone(draft)
    copy.id = 'user-' + Date.now().toString(36)
    copy.name = draft.name + ' 副本'
    copy.builtIn = false
    try {
      const res = await window.langStudio.saveProfile(copy)
      onProfilesChange(res.profiles)
      onProjectChange(res.project)
      setSelectedId(copy.id)
      setDirty(false)
      notify('已新建规则副本')
    } catch (e) { notify(e instanceof Error ? e.message : String(e), 'error') }
  }

  const createNew = async () => {
    setSaving(true)
    try {
      const existing = new Set(profiles.map((p) => p.name))
      let n = 1
      while (existing.has(`我的新规则 ${n}`)) n++
      const id = 'user-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 5)
      const fresh: UnifyProfile = {
        id,
        name: `我的新规则 ${n}`,
        description: '',
        enabled: true,
        categories: ['air'],
        selection: 'all',
        rule: { source: '_0', fallback: [], targets: ['_1', '_2'], fields: 'all-content', mode: 'overwrite' },
        overrides: {},
        builtIn: false
      }
      const res = await window.langStudio.saveProfile(fresh)
      onProfilesChange(res.profiles)
      onProjectChange(res.project)
      setSelectedId(id)
      setDraft(fresh)
      setDirty(false)
      notify('已新建规则，可修改后在右下角保存')
    } catch (e) { notify(e instanceof Error ? e.message : String(e), 'error') } finally { setSaving(false) }
  }

  const deleteProfile = async (target: { id: string; name: string; builtIn?: boolean }) => {
    if (target.builtIn) return
    if (!window.confirm(`删除规则「${target.name}」？删除后不能恢复。`)) return
    try {
      const res = await window.langStudio.deleteProfile(target.id)
      onProfilesChange(res.profiles)
      onProjectChange(res.project)
      if (target.id === selectedId) setSelectedId(res.profiles.find((p) => p.id === 'builtin-half')?.id ?? res.profiles[0]?.id ?? '')
      notify('规则已删除')
    } catch (e) { notify(e instanceof Error ? e.message : String(e), 'error') }
  }

  const reset = async () => {
    if (!window.confirm('恢复内置规则？自定义规则会被清除。')) return
    try {
      const res = await window.langStudio.resetProfiles()
      onProfilesChange(res.profiles)
      onProjectChange(res.project)
      setSelectedId('builtin-half')
      notify('已恢复内置规则')
    } catch (e) { notify(e instanceof Error ? e.message : String(e), 'error') }
  }

  const addOverride = () => {
    const b = overrideBase.trim()
    if (!b || !draft) return
    const o = deepClone(draft.overrides ?? {})
    o[b] = {
      enabled: true,
      ...(overrideSource ? { source: overrideSource } : {}),
      targets: parseTargets(overrideTargets)
    }
    update({ overrides: o })
    setOverrideBase('')
    setOverrideSource('')
    setOverrideTargets('_1,_2')
  }

  const patchOverride = (key: string, patch: Record<string, unknown>) => {
    if (!draft) return
    const o = deepClone(draft.overrides ?? {})
    o[key] = { ...(o[key] ?? {}), ...patch }
    update({ overrides: o })
  }

  const deleteOverride = (key: string) => {
    if (!draft) return
    const o = deepClone(draft.overrides ?? {})
    delete o[key]
    update({ overrides: o })
  }

  const toggleCategoryRule = (c: Category, enabled: boolean) => {
    if (!draft) return
    const rules = deepClone(draft.categoryRules ?? {})
    if (enabled) rules[c] = { source: draft.rule.source, targets: [...draft.rule.targets] }
    else delete rules[c]
    update({ categoryRules: Object.keys(rules).length ? rules : undefined })
  }

  const patchCategoryRule = (c: Category, patch: { source?: Suffix; targets?: Suffix[] }) => {
    if (!draft) return
    const rules = deepClone(draft.categoryRules ?? {})
    rules[c] = { ...(rules[c] ?? { source: draft.rule.source, targets: [...draft.rule.targets] }), ...patch }
    update({ categoryRules: rules })
  }

  const overrideList = Object.entries(draft?.overrides ?? {})

  return (
    <ModalShell
      title="规则中心"
      kicker="RULE ENGINE"
      icon={<SlidersHorizontal size={18} />}
      onClose={onClose}
      className="modal-rules"
      footer={
        <>
          <div className="modal-foot-info">
            {dirty ? <span className="dirty-dot">有未保存修改</span> : <span className="dim">选择规则方案，或新建/复制后修改，再点“保存规则”</span>}
          </div>
          <div className="modal-foot-actions">
            <button className="btn btn-ghost btn-sm" disabled={saving} onClick={() => void createNew()}><Plus size={13} />新建规则</button>
            <button className="btn btn-ghost btn-sm" disabled={!draft || saving} onClick={() => void clone()}><Copy size={13} />复制当前规则</button>
            <button className="btn btn-ghost btn-sm" onClick={() => void reset()}>恢复内置</button>
            <button className="btn btn-primary btn-sm" disabled={!draft || saving} onClick={() => void save()}><Check size={13} />{saving ? '保存中…' : '保存规则'}</button>
          </div>
        </>
      }
    >
      <div className="rule-layout">
        <div className="profile-list">
          <div className="profile-list-head"><span>规则方案 <i>{profiles.length}</i></span><button className="btn btn-primary btn-sm profile-new-btn" disabled={saving} onClick={() => void createNew()}><Plus size={12} />新建</button></div>
          {profiles.map((p) => (
            <div key={p.id} className={`profile-item ${p.id === selectedId ? 'active' : ''}`}>
              <button className="profile-select" onClick={() => chooseProfile(p.id)} title={p.description || p.name}>
                <div className="profile-item-top">
                  <span className="profile-item-name">{p.name}</span>
                  {p.builtIn && <span className="tag tag-builtin">内置模板</span>}
                </div>
                <div className="profile-item-desc">{profileBrief(p)}</div>
                {p.overrides && Object.keys(p.overrides).length > 0 && <div className="profile-item-extra">{Object.keys(p.overrides).length} 个逐车覆盖</div>}
              </button>
              {!p.builtIn && <button className="profile-item-delete" title={`删除规则「${p.name}」`} aria-label={`删除规则 ${p.name}`} onClick={() => void deleteProfile(p)}><Trash2 size={12} /></button>}
            </div>
          ))}
          <div className="profile-list-note"><Info size={12} />内置方案是模板，不能删除；点“新建”从空白规则开始，或“复制当前规则”后改。</div>
        </div>
        {draft ? (
          <div className="rule-form">
            <div className="rule-form-head">
              <div>
                <div className="rule-form-title">{draft.builtIn ? '内置模板' : '我的规则'} <span className="mono dim">{draft.id}</span></div>
                <div className="rule-form-sub">先选“快速套用”或直接改下面几项；高级选项已折叠。保存前不会改任何文本。</div>
              </div>
              {!draft.builtIn ? <button className="btn btn-ghost btn-sm btn-danger-text" onClick={() => void deleteProfile(draft)}><Trash2 size={13} />删除这条规则</button> : <span className="rule-lock"><Lock size={12} />内置模板：可复制，不可删除</span>}
            </div>

            <div className="rule-section rule-presets">
              <div className="rule-section-title"><Wand2 size={13} />快速套用 <span className="dim">只修改当前草稿，保存规则后才会用于“识别并统一”</span></div>
              <div className="rule-preset-row">
                <button className="rule-preset" onClick={() => applyTemplate('air-full')}><b>空中 · 全距离完整</b><span>仅空军：用 <code>_0</code> 完整名替换 <code>_1</code>、<code>_2</code>，所有语言列</span></button>
                <button className="rule-preset" onClick={() => applyTemplate('all-full')}><b>陆海空 · 全距离完整</b><span>所有类别：用 <code>_0</code> 替换 <code>_1</code>、<code>_2</code>，所有语言列</span></button>
                <button className="rule-preset" onClick={() => applyTemplate('fill-only')}><b>只补空白</b><span>保留已有的 <code>_1/_2</code> 文本，只把空字段填成 <code>_0</code></span></button>
              </div>
              <div className="rule-summary"><b>当前规则会做什么</b>{rulePlainSummary(draft)}</div>
            </div>

            <div className="form-grid">
              <label className="field-label">规则名称<input className="input" value={draft.name} onChange={(e) => update({ name: e.target.value })} /></label>
              <label className="field-label">启用状态
                <select className="select" value={draft.enabled ? 'on' : 'off'} onChange={(e) => update({ enabled: e.target.value === 'on' })}>
                  <option value="on">启用</option><option value="off">停用（不参与预览/应用）</option>
                </select>
              </label>
              <label className="field-label span-2">说明<input className="input" value={draft.description ?? ''} onChange={(e) => update({ description: e.target.value })} placeholder="这套规则做什么…" /></label>
            </div>

            <div className="rule-section">
              <div className="rule-section-title">1. 作用在哪些文本 <span className="dim">没选的类别不会被这套规则修改</span></div>
              <div className="check-row">
                <span className="dim">类别</span>
                {CATEGORIES.map((c) => (
                  <label key={c} className="check-chip">
                    <input
                      type="checkbox"
                      checked={draft.categories.includes(c)}
                      onChange={(e) => {
                        const next = new Set(draft.categories)
                        if (e.target.checked) next.add(c); else next.delete(c)
                        update({ categories: CATEGORIES.filter((x) => next.has(x)) })
                      }}
                    />
                    <span className="cat-dot" style={{ background: `var(--cat-${c})` }} />{CATEGORY_LABELS[c]}
                  </label>
                ))}
              </div>
              <div className="form-grid two">
                <label className="field-label">选择哪些载具
                  <select className="select" value={draft.selection} onChange={(e) => update({ selection: e.target.value as UnifyProfile['selection'] })}>
                    <option value="all">全部符合条件的载具组（最常用）</option>
                    <option value="favorite">只处理我收藏（★）的</option>
                    <option value="filtered">只处理当前筛选结果</option>
                    <option value="selected">只处理当前选中的项目</option>
                  </select>
                </label>
                <label className="field-label">目标已有文本时怎么办
                  <select className="select" value={draft.rule.mode} onChange={(e) => updateRule({ mode: e.target.value as UnifyProfile['rule']['mode'] })}>
                    <option value="overwrite">直接替换成来源文本（强制覆盖，最常用）</option>
                    <option value="fill-empty">只填空的字段；已有内容保留</option>
                  </select>
                </label>
              </div>
            </div>

            <div className="rule-section">
              <div className="rule-section-title">2. 从哪个名称复制，改哪些名称 <span className="dim">大多数情况保持 _0 → _1、_2 即可</span></div>
              <div className="suffix-legend">
                {SUFFIXES.map((s) => <span key={s}><b className="mono">{s}</b>{suffixMeaning(s)}</span>)}
              </div>
              <div className="form-grid two">
                <label className="field-label">复制谁的文本（来源后缀）
                  <select className="select" value={draft.rule.source} onChange={(e) => updateRule({ source: e.target.value as Suffix })}>
                    {SUFFIXES.map((s) => <option key={s} value={s}>{s} · {suffixMeaning(s)}</option>)}
                  </select>
                </label>
                <label className="field-label">改哪些字段
                  <select className="select" value={fieldScopeValue} onChange={(e) => setFieldScope(e.target.value)}>
                    <option value="all-content">全部内容（21 语言 + Comments + max_chars）</option>
                    <option value="zh">仅中文</option>
                    <option value="en">仅英文</option>
                  </select>
                </label>
              </div>
              <div className="check-row target-row">
                <span className="dim">要替换哪些文本（目标后缀，可多选）</span>
                {SUFFIXES.map((s) => (
                  <label key={s} className="check-chip mono target-chip" title={suffixMeaning(s)}>
                    <input type="checkbox" checked={draft.rule.targets.includes(s)} onChange={(e) => {
                      const next = new Set(draft.rule.targets)
                      if (e.target.checked) next.add(s); else next.delete(s)
                      updateRule({ targets: SUFFIXES.filter((x) => next.has(x)) })
                    }} />{s}
                  </label>
                ))}
              </div>
              <div className="field-note">默认“全部内容”会同时复制 21 种语言、Comments 和 max_chars，能精确复现现有半改 / 全改。只选中文或英文时，Comments 与 max_chars 保留目标原值。</div>
              <details className="rule-advanced">
                <summary>高级：来源名称不存在时，按顺序回退到哪些名称？</summary>
                <div className="check-row">
                  {SUFFIXES.map((s) => (
                    <label key={s} className="check-chip mono" title={suffixMeaning(s)}>
                      <input type="checkbox" checked={draft.rule.fallback.includes(s)} onChange={(e) => {
                        const next = new Set(draft.rule.fallback)
                        if (e.target.checked) next.add(s); else next.delete(s)
                        updateRule({ fallback: SUFFIXES.filter((x) => next.has(x)) })
                      }} />{s}
                    </label>
                  ))}
                </div>
                <div className="rule-hint"><Info size={12} />一般不用改。比如来源选 _0 但某载具没有 _0 时，可以勾选 _shop 或 _1 作为临时回退。</div>
              </details>
            </div>

            <details className="rule-section rule-advanced">
              <summary>3. 高级：给个别载具单独设置 <span className="dim">{overrideList.length} 条逐车覆盖</span></summary>
              {overrideList.length === 0 && <div className="rule-empty">还没有逐车覆盖。只有需要给某个载具单独换来源/目标时才用这里；普通载具不用设置。</div>}
              {overrideList.map(([key, o]) => (
                <div className="override-row" key={key}>
                  <code className="override-id">{key}</code>
                  <label className="check-chip"><input type="checkbox" checked={o.enabled !== false} onChange={(e) => patchOverride(key, { enabled: e.target.checked })} />启用</label>
                  <select className="select select-sm" value={o.source ?? ''} onChange={(e) => patchOverride(key, { source: e.target.value ? normalizeSuffix(e.target.value) : undefined })}>
                    <option value="">继承来源 {draft.rule.source}</option>
                    {SUFFIXES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                  <input className="input input-sm mono" placeholder={`继承目标 ${draft.rule.targets.join(',')}`} value={(o.targets ?? []).join(',')} onChange={(e) => patchOverride(key, { targets: e.target.value.trim() ? parseTargets(e.target.value) : undefined })} />
                  <button className="icon-btn icon-btn-sm" title="删除覆盖" onClick={() => deleteOverride(key)}><X size={13} /></button>
                </div>
              ))}
              <div className="override-add">
                <input className="input input-sm mono" placeholder="base_id，如 fw_190a_5_u14" value={overrideBase} onChange={(e) => setOverrideBase(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addOverride() }} />
                <select className="select select-sm" value={overrideSource} onChange={(e) => setOverrideSource(e.target.value as Suffix | '')}>
                  <option value="">继承来源</option>
                  {SUFFIXES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                <input className="input input-sm mono" placeholder="目标，如 _1,_2" value={overrideTargets} onChange={(e) => setOverrideTargets(e.target.value)} />
                <button className="btn btn-sm btn-ghost" disabled={!overrideBase.trim()} onClick={addOverride}><Check size={13} />添加覆盖</button>
              </div>
              <div className="rule-hint"><Info size={12} />基础字段范围与覆盖方式沿用顶部设置；逐车覆盖只需填要改的后缀。留空表示继承。</div>
            </details>

            <details className="rule-section rule-advanced">
              <summary>4. 高级：按类别单独设置 <span className="dim">可选；覆盖全局来源/目标，其余沿用顶部</span></summary>
              {CATEGORIES.map((c) => {
                const cr = draft.categoryRules?.[c]
                return (
                  <div className="category-rule-row" key={c}>
                    <label className="check-chip">
                      <input type="checkbox" checked={!!cr} onChange={(e) => toggleCategoryRule(c, e.target.checked)} />
                      <span className="cat-dot" style={{ background: `var(--cat-${c})` }} />{CATEGORY_LABELS[c]}自定义
                    </label>
                    <select
                      className="select select-sm"
                      disabled={!cr}
                      value={cr?.source ?? draft.rule.source}
                      onChange={(e) => patchCategoryRule(c, { source: e.target.value as Suffix })}
                    >
                      {SUFFIXES.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                    <input
                      className="input input-sm mono"
                      disabled={!cr}
                      placeholder={`目标 ${draft.rule.targets.join(',')}`}
                      value={(cr?.targets ?? draft.rule.targets).join(',')}
                      onChange={(e) => patchCategoryRule(c, { targets: parseTargets(e.target.value) })}
                    />
                  </div>
                )
              })}
              <div className="rule-hint"><Info size={12} />优先级：逐车覆盖 ＞ 类别覆盖 ＞ 全局规则。类别覆盖只替换来源/目标，其余继承。</div>
            </details>
          </div>
        ) : <div className="rule-empty">没有可选的规则</div>}
      </div>
    </ModalShell>
  )
}

/* -------------------------------------------------------------------------- */
/* Unify modal                                                                */
/* -------------------------------------------------------------------------- */

type PreviewTab = 'changed' | 'warning' | 'skipped' | 'all'

function targetLabel(s: Suffix): string {
  return s
}

export function UnifyModal({
  profiles, project, options, defaultProfileId, onClose, onOpenRules, onProjectChange, onProfilesChange, notify
}: {
  profiles: UnifyProfile[]
  project: ProjectSummary
  options?: { selectedKeys?: string[]; filteredKeys?: string[] }
  defaultProfileId?: string
  onClose: () => void
  onOpenRules: () => void
  onProjectChange: (p: ProjectSummary) => void
  onProfilesChange: (p: UnifyProfile[]) => void
  notify: NotifyFn
}): React.ReactElement {
  const available = useMemo(() => profiles.filter((p) => p.enabled), [profiles])
  const [profileId, setProfileId] = useState(() => {
    if (defaultProfileId && profiles.some((p) => p.id === defaultProfileId && p.enabled)) return defaultProfileId
    return available[0]?.id ?? profiles[0]?.id ?? ''
  })
  const [preview, setPreview] = useState<UnifyPreview | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<PreviewTab>('changed')
  const [page, setPage] = useState(0)
  const [applying, setApplying] = useState(false)
  const PAGE = 60

  const profile = profiles.find((p) => p.id === profileId)
  const optionsKey = JSON.stringify(options ?? {})

  const load = async (pid = profileId) => {
    if (!pid) return
    setLoading(true); setError(null)
    try {
      const p = await window.langStudio.previewUnify(pid, options)
      setPreview(p)
      setPage(0)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally { setLoading(false) }
  }

  useEffect(() => { void load(profileId) }, [profileId, optionsKey])

  const filteredItems = useMemo(() => {
    if (!preview) return []
    let items = preview.items
    if (tab === 'changed') items = items.filter((i) => i.changedRows > 0)
    else if (tab === 'warning') items = items.filter((i) => i.warnings.length > 0 || i.skipReason?.startsWith('缺少来源'))
    else if (tab === 'skipped') items = items.filter((i) => !i.eligible || i.skipReason)
    return items
  }, [preview, tab])

  const pageCount = Math.max(1, Math.ceil(filteredItems.length / PAGE))
  const pageItems = filteredItems.slice(page * PAGE, (page + 1) * PAGE)
  const changedItems = preview ? preview.items.filter((i) => i.changedRows > 0) : []
  const warnItems = preview ? preview.items.filter((i) => i.warnings.length > 0 || i.skipReason?.startsWith('缺少来源')) : []

  const apply = async () => {
    if (!preview || preview.changedRows === 0) return
    if (!window.confirm(`将修改 ${preview.changedGroups} 个载具组、${preview.changedRows} 行、${preview.changedCells} 个字段。\n\n确认应用？之后可用 Ctrl+Z / 撤销按钮回退。`)) return
    setApplying(true)
    try {
      const res = await window.langStudio.applyUnify(profileId, options)
      onProjectChange(res.project)
      notify(`已统一：${res.result.changedGroups} 组 / ${res.result.changedRows} 行。可撤销。`)
      onClose()
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e), 'error')
    } finally { setApplying(false) }
  }

  return (
    <ModalShell
      title="识别并统一全距离名称"
      kicker="UNIFY · PREVIEW FIRST"
      icon={<Sparkles size={18} />}
      onClose={onClose}
      className="modal-unify"
      footer={
        <>
          <div className="modal-foot-info">
            {preview ? <span>共扫描 <b>{preview.totalGroups.toLocaleString()}</b> 个载具组；将改 <b>{preview.changedRows.toLocaleString()}</b> 行</span> : <span className="dim">生成预览后才会写入</span>}
          </div>
          <div className="modal-foot-actions">
            <button className="btn btn-ghost btn-sm" onClick={() => { onClose(); onOpenRules() }}><SlidersHorizontal size={13} />去规则中心改规则</button>
            <button className="btn btn-ghost btn-sm" disabled={loading} onClick={() => void load()}><RefreshCw size={13} className={loading ? 'spin' : ''} />重新预览</button>
            <button className="btn btn-primary btn-sm" disabled={!preview || preview.changedRows === 0 || applying} onClick={() => void apply()}><Sparkles size={13} />{applying ? '应用中…' : `应用 ${preview?.changedRows ?? 0} 行`}</button>
          </div>
        </>
      }
    >
      {error && <div className="modal-error"><AlertCircle size={15} />{error}</div>}
      <div className="unify-top">
        <div className="unify-select">
          <span className="field-label">当前规则 profile</span>
          <select className="select" value={profileId} onChange={(e) => setProfileId(e.target.value)}>
            {available.map((p) => <option key={p.id} value={p.id}>{p.name} — {profileBrief(p)}</option>)}
          </select>
          <div className="unify-profile-desc">{profile?.description ?? '—'}</div>
        </div>
        <div className="summary-cards">
          <div className="summary-card"><span>将改变</span><b>{preview?.changedGroups.toLocaleString() ?? '—'}<small> 组</small></b></div>
          <div className="summary-card"><span>将修改</span><b>{preview?.changedRows.toLocaleString() ?? '—'}<small> 行</small></b></div>
          <div className="summary-card"><span>字段</span><b>{preview?.changedCells.toLocaleString() ?? '—'}<small> 个</small></b></div>
          <div className="summary-card warn"><span>回退/缺失</span><b>{warnItems.length}<small> 组</small></b></div>
          <div className="summary-card"><span>未改/跳过</span><b>{preview?.skippedGroups.toLocaleString() ?? '—'}<small> 组</small></b></div>
        </div>
      </div>

      {loading && !preview && <div className="modal-loading"><Loader2 size={18} className="spin" />正在识别 {project.totalCsvFiles} 个 CSV 中的载具组…</div>}

      {preview && (
        <>
          {preview.warnings.length > 0 && (
            <div className="warn-banner">
              <AlertTriangle size={15} />
              <div>
                <b>{preview.warnings.length} 个回退 / 缺失来源需要留意</b>
                <div className="warn-chips">
                  {preview.warnings.slice(0, 12).map((w, i) => <span key={i} className={w.code === 'MISSING_SOURCE' ? 'warn-chip missing' : 'warn-chip'}>{w.message}</span>)}
                  {preview.warnings.length > 12 && <span className="dim">… 还有 {preview.warnings.length - 12} 条</span>}
                </div>
              </div>
            </div>
          )}
          <div className="preview-tabs">
            {([
              ['changed', `将变更 ${changedItems.length}`],
              ['warning', `警告 ${warnItems.length}`],
              ['skipped', `跳过 ${preview.items.filter((i) => !i.eligible).length}`],
              ['all', `全部 ${preview.items.length}`]
            ] as [PreviewTab, string][]).map(([k, label]) => (
              <button key={k} className={`tab ${tab === k ? 'active' : ''}`} onClick={() => { setTab(k); setPage(0) }}>{label}</button>
            ))}
            <div className="preview-tab-info"><span className="mono">{profile?.name}</span></div>
          </div>
          <div className="preview-list">
            {pageItems.length === 0 && <div className="rule-empty">这个分类没有条目。</div>}
            {pageItems.map((item) => <PreviewRow key={item.baseId} item={item} />)}
          </div>
          {pageCount > 1 && (
            <div className="pager">
              <button className="btn btn-ghost btn-sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}><ChevronLeft size={13} />上一页</button>
              <span className="pager-info">第 {page + 1} / {pageCount} 页</span>
              <button className="btn btn-ghost btn-sm" disabled={page >= pageCount - 1} onClick={() => setPage((p) => p + 1)}>下一页<ChevronRight size={13} /></button>
            </div>
          )}
        </>
      )}
    </ModalShell>
  )
}

function PreviewRow({ item }: { item: UnifyPreviewItem }): React.ReactElement {
  const [open, setOpen] = useState(false)
  const cls = !item.eligible ? 'skipped' : item.changedRows > 0 ? 'changed' : 'same'
  return (
    <div className={`preview-item ${cls}`}>
      <div className="preview-item-head" onClick={() => setOpen((v) => !v)}>
        <span className={`cat-dot ${item.category}`} style={{ background: `var(--cat-${item.category})` }} />
        <span className="preview-basename mono">{item.baseId}</span>
        <span className="preview-cat">{CATEGORY_LABELS[item.category]}</span>
        <span className="preview-source">来源 <code>{item.effectiveSource ?? '无'}</code>{item.usedFallback ? ' ←回退' : ''}{item.usedCaseFallback ? ' ←大小写' : ''}</span>
        <span className="preview-count">{item.changedRows ? `改 ${item.changedRows} 行 / ${item.changedCells} 格` : item.skipReason ?? '无变化'}</span>
        <span className={`preview-chev ${open ? 'open' : ''}`}><ChevronRight size={13} /></span>
      </div>
      {item.warnings.length > 0 && <div className="preview-warnline"><AlertTriangle size={12} />{item.warnings.join('；')}</div>}
      {!item.eligible && <div className="preview-warnline"><AlertTriangle size={12} />{item.skipReason}</div>}
      {open && item.changes.length > 0 && (
        <div className="preview-changes">
          {item.changes.map((c, i) => (
            <div key={i} className="preview-change">
              <span className="preview-target mono">{targetLabel(c.targetSuffix)}</span>
              <div className="preview-diff">
                <div><span className="diff-before">{c.beforeZh || '（空）'}</span><ArrowRight size={11} /><span className="diff-after">{c.afterZh || '（空）'}</span></div>
                {c.beforeEn !== c.beforeZh || c.afterEn !== c.afterZh ? (
                  <div className="preview-diff-en"><span>{c.beforeEn || '（空）'}</span><ArrowRight size={10} /><span>{c.afterEn || '（空）'}</span></div>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Search modal                                                               */
/* -------------------------------------------------------------------------- */

export function SearchModal({
  currentFile, onClose, onJump
}: {
  currentFile: string
  onClose: () => void
  onJump: (file: string, id: string) => void
}): React.ReactElement {
  const [q, setQ] = useState('')
  const [scope, setScope] = useState<'all' | 'current'>('all')
  const [res, setRes] = useState<{ total: number; items: Array<{ file: string; rowIndex: number; id: string; fieldLabel: string; snippet: string }> } | null>(null)
  const [loading, setLoading] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => { inputRef.current?.focus() }, [])

  const search = async (query = q, sc = scope) => {
    if (!query.trim()) { setRes(null); return }
    setLoading(true)
    try {
      const r = await window.langStudio.search(query, 300, sc === 'current' ? currentFile : undefined)
      setRes(r)
    } catch { setRes({ total: 0, items: [] }) } finally { setLoading(false) }
  }
  useEffect(() => {
    const t = window.setTimeout(() => { if (q.trim()) void search(q, scope) }, 260)
    return () => window.clearTimeout(t)
  }, [q, scope])

  return (
    <ModalShell title="全局搜索" kicker="SEARCH ALL LANG" icon={<Search size={18} />} onClose={onClose} className="modal-search">
      <div className="search-head">
        <div className="search-box">
          <Search size={16} />
          <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="输入载具名、中文、英文、ID…" onKeyDown={(e) => { if (e.key === 'Enter') void search() }} />
          {loading && <Loader2 size={15} className="spin" />}
        </div>
        <div className="segmented">
          <button className={scope === 'all' ? 'active' : ''} onClick={() => setScope('all')}>全部文件</button>
          <button className={scope === 'current' ? 'active' : ''} onClick={() => setScope('current')} title={currentFile}>当前文件</button>
        </div>
      </div>
      <div className="search-meta">
        {res ? <span>共 <b>{res.total.toLocaleString()}</b> 条命中；显示前 {res.items.length} 条</span> : <span className="dim">输入关键词开始搜索；支持中文 / English / ID</span>}
        {res && res.total > 300 && <span className="dim">结果较多，请缩小关键词</span>}
      </div>
      <div className="search-results">
        {res && res.items.length === 0 && <div className="rule-empty">没有找到匹配文本。</div>}
        {res?.items.map((m, i) => (
          <button key={i} className="search-result" onClick={() => onJump(m.file, m.id)}>
            <span className="search-file mono">{m.file}</span>
            <span className="search-id mono">{m.id}</span>
            <span className="search-field">{m.fieldLabel.replace(/[<>]/g, '')}</span>
            <span className="search-snippet">{m.snippet}</span>
            <ArrowRight size={13} />
          </button>
        ))}
      </div>
    </ModalShell>
  )
}

/* -------------------------------------------------------------------------- */
/* Validation modal                                                           */
/* -------------------------------------------------------------------------- */

export function ValidationModal({
  onClose, onJump
}: {
  onClose: () => void
  onJump: (file: string, id: string) => void
}): React.ReactElement {
  const [issues, setIssues] = useState<ValidationIssue[]>([])
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    void window.langStudio.getIssues().then((x) => { setIssues(x); setLoading(false) }).catch(() => setLoading(false))
  }, [])
  const errors = issues.filter((i) => i.severity === 'error')
  const warnings = issues.filter((i) => i.severity === 'warning')
  return (
    <ModalShell title="校验中心" kicker="VALIDATION GATE" icon={<AlertTriangle size={18} />} onClose={onClose} className="modal-issues">
      <div className="issue-summary">
        <div className={`issue-card ${errors.length ? 'bad' : 'good'}`}><span>ERRORS</span><b>{errors.length}</b><small>{errors.length ? '会阻断导出' : '结构正常'}</small></div>
        <div className={`issue-card ${warnings.length ? 'warn' : 'good'}`}><span>WARNINGS</span><b>{warnings.length}</b><small>需确认，不阻断</small></div>
        <div className="issue-tip"><Info size={13} />错误会阻断导出；警告需确认后仍可导出。修改后校验自动刷新。</div>
      </div>
      {loading ? <div className="modal-loading"><Loader2 size={18} className="spin" />校验中…</div> : (
        <div className="issue-list">
          {issues.length === 0 && <div className="issue-empty"><Check size={22} /><b>全部通过</b><span>当前项目没有错误或警告。</span></div>}
          {issues.map((iss, i) => (
            <button key={i} className={`issue-row ${iss.severity}`} onClick={() => { if (iss.key) onJump(iss.file, iss.key) }}>
              <span className="issue-icon">{iss.severity === 'error' ? <AlertCircle size={15} /> : iss.severity === 'warning' ? <AlertTriangle size={15} /> : <Info size={15} />}</span>
              <span className="issue-file mono">{iss.file}{iss.rowIndex !== undefined ? ` #${iss.rowIndex + 1}` : ''}</span>
              <span className="issue-code mono">{iss.code}</span>
              <span className="issue-msg">{iss.message}</span>
              {iss.key && <ArrowRight size={13} />}
            </button>
          ))}
        </div>
      )}
    </ModalShell>
  )
}
