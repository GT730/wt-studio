import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Bug,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Cpu,
  Download,
  FileAudio,
  FileText,
  FolderOpen,
  Gamepad2,
  Globe2,
  Info,
  Loader2,
  Monitor,
  Music,
  Play,
  Plus,
  RefreshCw,
  Rocket,
  Save,
  Scissors,
  Search,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  X,
  type LucideIcon
} from 'lucide-react'
import type { GameState, GameSwitchKind, SoundBankSummary, SoundSampleSummary } from '../../shared/game'
import { decodeBlkValue, encodeBlkValue, getBlkProperty, parseBlk, replaceBlkValue, type BlkBlockNode, type BlkPropertyNode } from '../../core/blk-cst'
import { getBlockMeta, getFieldMeta, isUnknownField, type BlkBlockMeta, type BlkFieldMeta } from '../../core/blk-schema'
import { SOUND_CATEGORIES, soundCategoryFor } from '../../core/sound-categories'

type Notify = (text: string, kind?: 'ok' | 'error' | 'info') => void
type HubSub = 'hub' | 'config' | 'sound'

const fmtBytes = (n: number): string => n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(2)} MB` : n >= 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} B`
const cleanError = (e: unknown): string => {
  const raw = e instanceof Error ? e.message : String(e)
  return raw.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '').replace(/^Error:\s*/, '')
}

function LocalToast({ toast, onClose }: { toast: { kind: 'ok' | 'error' | 'info'; text: string }; onClose: () => void }): React.ReactElement {
  return (
    <div className={`toast toast-${toast.kind}`}>
      {toast.kind === 'error' ? <AlertCircle size={16} /> : toast.kind === 'info' ? <Info size={16} /> : <Check size={16} />}
      <span>{toast.text}</span><button onClick={onClose}><X size={13} /></button>
    </div>
  )
}

export default function GameHub({
  onClose, onOpenLangPath
}: {
  onClose: () => void
  onOpenLangPath: (path: string) => void
}): React.ReactElement {
  const [game, setGame] = useState<GameState | null>(null)
  const [sub, setSub] = useState<HubSub>('hub')
  const [busy, setBusy] = useState<string | null>(null)
  const [toast, setToast] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null)
  const timer = useRef<number | null>(null)
  const notify: Notify = (text, kind = 'ok') => {
    setToast({ kind, text })
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setToast(null), 4800)
  }

  const refresh = async (silent = false): Promise<GameState | null> => {
    try {
      const s = await window.langStudio.gameGetState()
      setGame(s)
      return s
    } catch (e) {
      if (!silent) notify(cleanError(e), 'error')
      return null
    }
  }
  useEffect(() => { void refresh(true) }, [])

  const pickRoot = async () => {
    setBusy('pick')
    try {
      const s = await window.langStudio.gamePickRoot()
      if (s) {
        setGame(s)
        notify(s.valid ? '已选择 War Thunder 游戏目录' : '这个目录里没有找到 config.blk')
      }
    } catch (e) { notify(cleanError(e), 'error') } finally { setBusy(null) }
  }

  const toggle = async (kind: GameSwitchKind, enabled: boolean) => {
    setBusy(`switch-${kind}`)
    try {
      const res = await window.langStudio.gameSetSwitch(kind, enabled)
      setGame(res.state)
      notify(res.changed ? `${kind === 'text' ? '自定义文本' : '自定义音效'}已${enabled ? '开启' : '关闭'}${res.backupPath ? '，已备份 config.blk' : ''}` : '开关已经是目标状态')
    } catch (e) { notify(cleanError(e), 'error') } finally { setBusy(null) }
  }

  const topLabel = sub === 'hub' ? '游戏接入' : sub === 'config' ? 'config.blk 配置编辑' : '音效工作台'
  return (
    <div className="app-shell gamehub-shell">
      <header className="topbar gh-topbar">
        <div className="brand drag-region">
          <div className="brand-mark"><span>W</span><span>T</span></div>
          <div className="brand-text">
            <div className="brand-name">WT STUDIO</div>
            <div className="brand-sub">GAME INTEGRATION & AUDIO</div>
          </div>
        </div>
        <div className="gh-title">{topLabel}</div>
        <div className="topbar-spacer drag-region" />
        <div className="topbar-actions no-drag">
          {sub !== 'hub' && <button className="btn btn-ghost" onClick={() => setSub('hub')}><ArrowLeft size={15} />游戏接入</button>}
          <button className="btn btn-ghost" onClick={() => { if (sub === 'hub') onClose(); else setSub('hub') }}><X size={15} />{sub === 'hub' ? '关闭' : '返回'}</button>
        </div>
      </header>
      {sub === 'config' && game ? (
        <ConfigEditor game={game} onState={(s) => setGame(s)} notify={notify} onBack={() => setSub('hub')} />
      ) : sub === 'sound' && game ? (
        <SoundWorkbench game={game} onState={(s) => setGame(s)} notify={notify} />
      ) : (
        <div className="gh-scroll">
          <div className="gh-inner">
            <div className="gh-hero">
              <div>
                <div className="gh-kicker">WAR THUNDER · LOCAL MOD CONTROL</div>
                <h1>游戏接入 <span>/ GAME INTEGRATION</span></h1>
                <p>文本、配置和音效，都在这里。</p>
              </div>
              <button className="btn btn-ghost" disabled={busy === 'pick'} onClick={() => void pickRoot()}><FolderOpen size={15} />{game?.root ? '更换游戏目录' : '选择 War Thunder 游戏目录'}</button>
            </div>

            {!game ? (
              <div className="gh-loading"><Loader2 size={18} className="spin" />读取游戏接入状态…</div>
            ) : !game.root ? (
              <RootPickerCard busy={busy === 'pick'} onPick={() => void pickRoot()} />
            ) : !game.valid ? (
              <div className="gh-error"><AlertTriangle size={16} /><div><b>目录 #{game.root}</b><span>没有找到 config.blk。请选择 War Thunder 根目录（包含 aces.exe、config.blk、sound 的那一层）。</span></div><button className="btn btn-ghost btn-sm" onClick={() => void pickRoot()}>重新选择</button></div>
            ) : (
              <>
                <div className="game-root-card">
                  <div className="game-root-icon"><FolderOpen size={18} /></div>
                  <div className="game-root-main">
                    <div className="game-root-label">当前游戏根目录</div>
                    <div className="game-root-path mono">{game.root}</div>
                  </div>
                  <div className="game-root-actions">
                    <span className="root-chip"><span className="status-dot ok" />已识别</span>
                    <button className="btn btn-sm btn-ghost" onClick={() => void refresh()}><RefreshCw size={13} />刷新状态</button>
                  </div>
                </div>

                <div className="mod-grid">
                  <section className={`mod-card ${game.config.flags.testLocalization.enabled ? 'on' : ''}`}>
                    <div className="mod-card-head">
                      <div className="mod-icon text"><FileText size={19} /></div>
                      <div className="mod-card-title"><div className="mod-kicker">LOCALIZATION</div><h2>自定义文本</h2></div>
                      <button role="switch" aria-checked={game.config.flags.testLocalization.enabled} className={`switch ${game.config.flags.testLocalization.enabled ? 'on' : ''}`} disabled={busy !== null} onClick={() => void toggle('text', !game.config.flags.testLocalization.enabled)}><span /></button>
                    </div>
                    <div className="mod-card-body">
                      <div className="mod-line"><span>配置键</span><code>debug.testLocalization</code><b className={game.config.flags.testLocalization.enabled ? 'ok-text' : 'dim'}>{game.config.flags.testLocalization.present ? (game.config.flags.testLocalization.enabled ? 'yes' : 'no') : '未设置'}</b></div>
                      <div className="mod-line"><span>lang 文件夹</span><code>{game.lang.exists ? `${game.lang.csvCount} 个 CSV` : '不存在'}</code><b className={game.lang.ready ? 'ok-text' : 'warn-text'}>{game.lang.ready ? '可编辑' : '待生成'}</b></div>
                      {game.lang.ready ? (
                        <div className="mod-ready"><Check size={14} />lang/ 已生成，可以打开文本工作台。</div>
                      ) : game.config.flags.testLocalization.enabled ? (
                        <div className="mod-pending"><AlertTriangle size={14} /><span>开关已启用，但还没有 <code>lang/</code>。请启动游戏一次（到主菜单即可），游戏会自动创建 lang 文件夹；退出游戏后点“刷新状态”。</span></div>
                      ) : (
                        <div className="mod-hint">开启后启动游戏一次，游戏会自动创建 <code>lang/</code> 文件夹。</div>
                      )}
                      <div className="mod-actions">
                        <button className="btn btn-primary btn-sm" disabled={!game.lang.ready} onClick={() => { const p = game.lang.path; if (p) onOpenLangPath(p) }}><FileText size={13} />打开文本工作台</button>
                        {!game.lang.exists && <button className="btn btn-ghost btn-sm" disabled={!game.config.flags.testLocalization.enabled} onClick={() => void refresh()}><RefreshCw size={13} />检测 lang</button>}
                      </div>
                    </div>
                  </section>

                  <section className={`mod-card ${game.config.flags.enableMod.enabled ? 'on' : ''}`}>
                    <div className="mod-card-head">
                      <div className="mod-icon audio"><Volume2 size={19} /></div>
                      <div className="mod-card-title"><div className="mod-kicker">CUSTOM SOUND</div><h2>自定义音效</h2></div>
                      <button role="switch" aria-checked={game.config.flags.enableMod.enabled} className={`switch ${game.config.flags.enableMod.enabled ? 'on' : ''}`} disabled={busy !== null} onClick={() => void toggle('sound', !game.config.flags.enableMod.enabled)}><span /></button>
                    </div>
                    <div className="mod-card-body">
                      <div className="mod-line"><span>配置键</span><code>sound.enable_mod</code><b className={game.config.flags.enableMod.enabled ? 'ok-text' : 'dim'}>{game.config.flags.enableMod.present ? (game.config.flags.enableMod.enabled ? 'yes' : 'no') : '未设置'}</b></div>
                      <div className="mod-line"><span>音效库</span><code>{game.sound.library.length} 个 bank</code><b className={game.sound.rootBankCount > 0 ? 'ok-text' : 'warn-text'}>{game.sound.rootBankCount} 原版</b></div>
                      <div className="mod-line"><span>Mod 覆盖层</span><code>sound/mod/WTStudio</code><b className={game.sound.managedReady ? 'ok-text' : 'warn-text'}>{game.sound.managedReady ? '已建立' : '未建立'}</b></div>
                      {game.sound.library.length === 0 ? (
                        <div className="mod-pending"><AlertTriangle size={14} /><span>没有找到 <code>sound/*.bank</code>，请确认游戏根目录。</span></div>
                      ) : game.sound.managedReady ? (
                        <div className="mod-ready"><Check size={14} />覆盖层已就绪，可以继续编辑音效。</div>
                      ) : (
                        <div className="mod-hint"><Info size={13} />打开音效工作台开始制作；编辑先写入本地草稿。</div>
                      )}
                      <div className="mod-actions">
                        <button className="btn btn-primary btn-sm" onClick={() => setSub('sound')}><Music size={13} />打开音效工作台</button>
                      </div>
                    </div>
                  </section>
                </div>

                <div className="gh-two-col">
                  <section className="gh-panel config-card">
                    <div className="gh-panel-head"><div><div className="mod-kicker">CONFIG FILE</div><h3>配置文件</h3></div><button className="btn btn-ghost btn-sm" onClick={() => setSub('config')}><Settings2 size={13} />编辑 config.blk</button></div>
                    <div className="config-summary">
                      <div><span>路径</span><code>{game.config.path}</code></div>
                      <div><span>SHA-256</span><code>{game.config.sha256?.slice(0, 20) ?? '—'}…</code></div>
                      <div><span>编码</span><b>{game.config.hasBom ? 'UTF-8 BOM' : 'UTF-8 无 BOM'} · {game.config.newline === '\r\n' ? 'CRLF' : game.config.newline === '\n' ? 'LF' : 'CR'}</b></div>
                      <div><span>当前语言</span><b>{game.config.flags.language ?? '—'}</b></div>
                      <div><span>自定义文本</span><b className={game.config.flags.testLocalization.enabled ? 'ok-text' : ''}>{game.config.flags.testLocalization.enabled ? '已开启' : '未开启'}</b></div>
                      <div><span>自定义音效</span><b className={game.config.flags.enableMod.enabled ? 'ok-text' : ''}>{game.config.flags.enableMod.enabled ? '已开启' : '未开启'}</b></div>
                    </div>
                    <div className="config-note"><Info size={13} />结构树和源码都能编辑；写回前会校验、备份，只修改你改过的字段。</div>
                  </section>
                  <section className="gh-panel">
                    <div className="gh-panel-head"><div><div className="mod-kicker">WORKFLOW</div><h3>首次启用顺序</h3></div></div>
                    <ol className="gh-steps">
                      <li><b>选择根目录</b><span>指向 War Thunder 游戏根目录，而不是 lang 或 sound 子目录。</span></li>
                      <li><b>开启文本 / 音效开关</b><span>写入 config.blk 的 debug.testLocalization / sound.enable_mod。</span></li>
                      <li><b>启动游戏一次</b><span>游戏生成 lang/ 文件夹；退出游戏后刷新，再进入文本工作台。</span></li>
                      <li><b>制作 / 替换</b><span>文本用现有标注与规则；音效在音效工作台里替换采样或整 bank。</span></li>
                    </ol>
                  </section>
                </div>
              </>
            )}
          </div>
        </div>
      )}
      {toast && <LocalToast toast={toast} onClose={() => setToast(null)} />}
    </div>
  )
}

function RootPickerCard({ busy, onPick }: { busy: boolean; onPick: () => void }): React.ReactElement {
  return (
    <div className="root-picker-card">
      <div className="root-picker-art"><FolderOpen size={40} /></div>
      <h2>先选择 War Thunder 游戏根目录</h2>
      <p>WT Studio 需要读取并修改根目录下的 <code>config.blk</code>，检测 <code>lang/</code> 与 <code>sound/mod/</code>。<br />不会上传任何内容，所有改动都在本机进行。</p>
      <button className="btn btn-primary btn-lg" disabled={busy} onClick={onPick}><FolderOpen size={18} />{busy ? '正在打开…' : '选择游戏目录'}</button>
      <div className="root-picker-example"><code>…\steamapps\common\War Thunder</code></div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Config editor                                                              */
/* -------------------------------------------------------------------------- */

const BLK_BLOCK_ICONS: Record<string, LucideIcon> = {
  bug: Bug, monitor: Monitor, sliders: SlidersHorizontal, sparkles: Sparkles, gpu: Cpu,
  gamepad: Gamepad2, volume: Volume2, download: Download, rocket: Rocket, globe: Globe2
}

function propKeys(doc: ReturnType<typeof parseBlk>): Map<string, string> {
  const counts = new Map<string, number>()
  const out = new Map<string, string>()
  for (const p of doc.properties) {
    const base = `${p.parentPath}\u0000${p.name}`
    const n = counts.get(base) ?? 0
    counts.set(base, n + 1)
    out.set(p.id, `${base}\u0000${n}`)
  }
  return out
}

function fieldFilterMatch(prop: BlkPropertyNode, query: string, filter: 'all' | 'modified' | 'risk' | 'unknown', modifiedIds: Set<string>): boolean {
  const meta = getFieldMeta(prop.parentPath, prop.name)
  if (filter === 'modified' && !modifiedIds.has(prop.id)) return false
  if (filter === 'risk' && !meta.risk) return false
  if (filter === 'unknown' && !isUnknownField(prop.parentPath, prop.name)) return false
  const q = query.trim().toLowerCase()
  if (!q) return true
  return prop.name.toLowerCase().includes(q) || meta.label.toLowerCase().includes(q) || meta.help.toLowerCase().includes(q)
}

function filterBlkBlock(block: BlkBlockNode, match: (p: BlkPropertyNode) => boolean): BlkBlockNode | null {
  const children = block.children
    .map((n) => n.kind === 'property' ? (match(n) ? n : null) : n.kind === 'block' ? filterBlkBlock(n, match) : null)
    .filter((n): n is NonNullable<typeof n> => n !== null)
  if (children.length === 0) return null
  return {
    ...block,
    children,
    properties: children.filter((n): n is BlkPropertyNode => n.kind === 'property'),
    childBlocks: children.filter((n): n is BlkBlockNode => n.kind === 'block')
  }
}

function allBlockIds(blocks: BlkBlockNode[], out: Set<string> = new Set()): Set<string> {
  for (const b of blocks) {
    out.add(b.id)
    allBlockIds(b.childBlocks, out)
  }
  return out
}

function ConfigEditor({
  game, onState, notify, onBack
}: {
  game: GameState
  onState: (s: GameState) => void
  notify: Notify
  onBack: () => void
}): React.ReactElement {
  const [loaded, setLoaded] = useState('')
  const [text, setText] = useState('')
  const [mode, setMode] = useState<'tree' | 'raw'>('tree')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'modified' | 'risk' | 'unknown'>('all')
  const [closedBlocks, setClosedBlocks] = useState<Set<string>>(new Set())
  const doc = useMemo(() => parseBlk(text), [text])
  const loadedDoc = useMemo(() => parseBlk(loaded), [loaded])
  const loadedProps = useMemo(() => {
    const keys = propKeys(loadedDoc)
    const out = new Map<string, string>()
    for (const p of loadedDoc.properties) out.set(keys.get(p.id)!, p.valueRaw)
    return out
  }, [loadedDoc])
  const modifiedIds = useMemo(() => {
    const keys = propKeys(doc)
    const out = new Set<string>()
    for (const p of doc.properties) {
      const key = keys.get(p.id)!
      if (loadedProps.has(key) && loadedProps.get(key) !== p.valueRaw) out.add(p.id)
    }
    return out
  }, [doc, loadedProps])
  const dirty = text !== loaded
  const canSave = dirty && !saving && doc.errors.length === 0
  const riskCount = doc.properties.filter((p) => getFieldMeta(p.parentPath, p.name).risk).length
  const unknownCount = doc.properties.filter((p) => isUnknownField(p.parentPath, p.name)).length
  const filterActive = filter !== 'all' || query.trim() !== ''
  const match = (p: BlkPropertyNode): boolean => fieldFilterMatch(p, query, filter, modifiedIds)
  const visibleNodes = useMemo(() => doc.nodes
    .map((n) => n.kind === 'property' ? (match(n) ? n : null) : n.kind === 'block' ? filterBlkBlock(n, match) : null)
    .filter((n): n is NonNullable<typeof n> => n !== null), [doc, query, filter, modifiedIds])
  const visibleCount = visibleNodes.reduce((sum, n) => sum + (n.kind === 'property' ? 1 : n.properties.reduce((s, p) => s + 1, 0)), 0)

  useEffect(() => {
    void window.langStudio.gameGetConfig().then((r) => {
      setLoaded(r.text); setText(r.text); setLoading(false)
    }).catch((e) => { setError(cleanError(e)); setLoading(false) })
  }, [])

  const commit = (prop: Parameters<typeof replaceBlkValue>[1], raw: string): void => {
    setText((prev) => replaceBlkValue(prev, prop, raw))
  }

  const save = async (): Promise<void> => {
    if (!canSave) return
    setSaving(true); setError(null)
    try {
      const res = await window.langStudio.gameSaveConfig(text)
      onState(res.state)
      setLoaded(text)
      notify(`config.blk 已保存（备份：${res.backupPath}）`)
    } catch (e) { setError(cleanError(e)); notify(cleanError(e), 'error') } finally { setSaving(false) }
  }

  if (loading) return <div className="gh-loading"><Loader2 size={18} className="spin" />读取 config.blk…</div>

  const toggleBlock = (id: string): void => {
    setClosedBlocks((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }
  const allClosed = (): boolean => {
    const ids = allBlockIds(doc.blocks)
    return ids.size > 0 && [...ids].every((id) => closedBlocks.has(id))
  }
  const toggleAll = (): void => {
    setClosedBlocks(allClosed() ? new Set() : allBlockIds(doc.blocks))
  }
  const filters: Array<{ id: typeof filter; label: string }> = [
    { id: 'all', label: `全部 ${doc.properties.length}` },
    { id: 'modified', label: `已修改 ${modifiedIds.size}` },
    { id: 'risk', label: `需谨慎 ${riskCount}` },
    { id: 'unknown', label: `未收录说明 ${unknownCount}` }
  ]

  return (
    <div className="gh-scroll">
      <div className="gh-inner config-editor config-editor-v2">
        <div className="editor-head cfg-head">
          <div>
            <div className="gh-kicker">CONFIG.BLK · READABLE CONFIG EDITOR</div>
            <h1>游戏配置 <span className="sound-path mono">{game.config.path}</span></h1>
            <div className="editor-sub"><span><i className="status-dot ok" />{game.config.hasBom ? 'UTF-8 BOM' : 'UTF-8 无 BOM'}</span><span>{game.config.newline === '\r\n' ? 'CRLF' : game.config.newline === '\n' ? 'LF' : 'CR'}</span><span>{doc.properties.length} 个属性 / {doc.blocks.length} 个块</span><span>原始 SHA {game.config.sha256?.slice(0, 12)}…</span></div>
          </div>
          <div className="editor-head-actions">
            <div className="segmented"><button className={mode === 'tree' ? 'active' : ''} onClick={() => setMode('tree')}>简洁视图</button><button className={mode === 'raw' ? 'active' : ''} onClick={() => setMode('raw')}>源码</button></div>
            <button className="btn btn-ghost btn-sm" disabled={!dirty} onClick={() => setText(loaded)}><X size={13} />还原</button>
            <button className="btn btn-primary btn-sm" disabled={!canSave} onClick={() => void save()}><Save size={13} />{saving ? '保存中…' : '保存 config.blk'}</button>
          </div>
        </div>

        <div className="cfg-hero">
          <div className="cfg-stat"><span>属性总数</span><b>{doc.properties.length}</b><small>{doc.blocks.length} 个设置分组</small></div>
          <div className={`cfg-stat ${modifiedIds.size ? 'active' : ''}`}><span>已修改</span><b>{modifiedIds.size}</b><small>{modifiedIds.size ? '尚未保存' : '与磁盘一致'}</small></div>
          <div className={`cfg-stat ${riskCount ? 'warn' : ''}`}><span>需谨慎</span><b>{riskCount}</b><small>反作弊 / 高级配置</small></div>
          <div className="cfg-stat"><span>说明覆盖</span><b>{doc.properties.length - unknownCount}/{doc.properties.length}</b><small>{unknownCount ? `${unknownCount} 个新字段按原样编辑` : '全部字段都有中文说明'}</small></div>
        </div>
        <div className="config-safety"><Info size={14} />修改前请退出游戏和启动器。保存时只写回目标字段，写前自动备份，不重排其他行；带“需谨慎”标记的字段请先确认作用。</div>
        {error && <div className="gh-error"><AlertCircle size={15} /><span>{error}</span></div>}
        {doc.errors.length > 0 && (
          <div className="gh-error"><AlertTriangle size={15} /><div><b>当前文本有 {doc.errors.length} 处 BLK 语法错误，未修复前不能保存。</b><span>{doc.errors.slice(0, 3).map((e) => `第 ${e.line} 行：${e.message}`).join('；')}</span></div></div>
        )}
        {dirty && doc.errors.length === 0 && <div className="config-dirty"><span className="dirty-dot">● 有未保存修改</span><span>保存后会生成 config.blk 备份；可随时用“还原”放弃。</span></div>}

        {mode === 'tree' ? (
          <>
            <div className="cfg-toolbar">
              <div className="cfg-search"><Search size={14} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索参数名、中文译名或解释…" aria-label="搜索配置参数" /></div>
              <div className="cfg-filters">{filters.map((f) => <button key={f.id} className={filter === f.id ? 'active' : ''} onClick={() => setFilter(f.id)}>{f.label}</button>)}</div>
              <button className="btn btn-ghost btn-sm cfg-expand" onClick={toggleAll}><ChevronDown size={13} />{allClosed() ? '展开全部' : '收起全部'}</button>
            </div>
            {filterActive && <div className="cfg-filter-note"><Info size={12} />筛选到 {visibleCount} 个属性（{doc.properties.length} 个中）；清空搜索或切回“全部”查看整份配置。</div>}
            {visibleNodes.length === 0 ? (
              <div className="cfg-empty"><Search size={24} /><b>没有匹配的配置项</b><span>试试其他关键词，或切回“全部”。</span></div>
            ) : (
              <div className="cfg-blocks">
                {visibleNodes.map((n) => n.kind === 'property'
                  ? <ConfigPropertyRow key={n.id} prop={n} depth={0} modifiedIds={modifiedIds} onCommit={commit} />
                  : n.kind === 'block'
                    ? <ConfigBlock key={n.id} block={n} depth={0} modifiedIds={modifiedIds} closedBlocks={closedBlocks} onToggleBlock={toggleBlock} forceOpen={filterActive} onCommit={commit} match={match} />
                    : null)}
              </div>
            )}
          </>
        ) : (
          <div className="config-raw">
            <textarea value={text} spellCheck={false} onChange={(e) => setText(e.target.value)} aria-label="config.blk source" />
          </div>
        )}
        <div className="config-footnote"><Info size={13} />简洁视图按分组展示属性和中文说明；搜索 / 筛选不会修改文件。需要添加、删除任意键或添加注释时切换到“源码”。</div>
      </div>
    </div>
  )
}

function ConfigBlock({
  block, depth, modifiedIds, closedBlocks, onToggleBlock, forceOpen, onCommit, match
}: {
  block: BlkBlockNode
  depth: number
  modifiedIds: Set<string>
  closedBlocks: Set<string>
  onToggleBlock: (id: string) => void
  forceOpen: boolean
  onCommit: (prop: BlkPropertyNode, raw: string) => void
  match: (p: BlkPropertyNode) => boolean
}): React.ReactElement {
  const meta: BlkBlockMeta = getBlockMeta(block.name) ?? { label: block.name, help: '该分组尚未收录中文说明，可展开查看原始属性。', icon: 'sliders' }
  const Icon = BLK_BLOCK_ICONS[meta.icon] ?? SlidersHorizontal
  const open = forceOpen || depth === 0 ? forceOpen || !closedBlocks.has(block.id) : !closedBlocks.has(block.id)
  const props = block.properties.filter(match)
  const children = block.children
    .map((n) => n.kind === 'property' ? (match(n) ? n : null) : n.kind === 'block' ? filterBlkBlock(n, match) : null)
    .filter((n): n is NonNullable<typeof n> => n !== null)
  const modifiedInBlock = block.properties.filter((p) => modifiedIds.has(p.id)).length
  return (
    <section className={`cfg-block ${open ? 'open' : ''}`}>
      <button className="cfg-block-head" onClick={() => onToggleBlock(block.id)} aria-expanded={open}>
        <span className="cfg-block-icon"><Icon size={17} /></span>
        <span className="cfg-block-title"><b>{meta.label}</b><span className="mono">{block.name}</span></span>
        <span className="cfg-block-help">{meta.help}</span>
        <span className="cfg-block-stats">{modifiedInBlock > 0 && <span className="cfg-mod-count">{modifiedInBlock} 已改</span>}<span className="config-block-count">{block.properties.length}</span>{open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</span>
      </button>
      {open && (
        <div className="cfg-block-body">
          {children.map((n) => n.kind === 'property'
            ? <ConfigPropertyRow key={n.id} prop={n} depth={depth + 1} modifiedIds={modifiedIds} onCommit={onCommit} />
            : n.kind === 'block'
              ? <ConfigBlock key={n.id} block={n} depth={depth + 1} modifiedIds={modifiedIds} closedBlocks={closedBlocks} onToggleBlock={onToggleBlock} forceOpen={forceOpen} onCommit={onCommit} match={match} />
              : null)}
        </div>
      )}
    </section>
  )
}

function ConfigPropertyRow({
  prop, depth, modifiedIds, onCommit
}: {
  prop: BlkPropertyNode
  depth: number
  modifiedIds: Set<string>
  onCommit: (prop: BlkPropertyNode, raw: string) => void
}): React.ReactElement {
  const meta: BlkFieldMeta = getFieldMeta(prop.parentPath, prop.name)
  const decoded = decodeBlkValue(prop)
  const [val, setVal] = useState(decoded)
  useEffect(() => { setVal(decoded) }, [decoded, prop.valueRaw, prop.id])
  const commitText = (value = val): void => {
    if (value === decoded) return
    onCommit(prop, encodeBlkValue(prop.type, value))
  }
  const modified = modifiedIds.has(prop.id)
  const unknown = isUnknownField(prop.parentPath, prop.name)
  const highRisk = !!meta.risk || /^use_eac$/i.test(prop.name) || /^hangarBlk$/i.test(prop.name)
  const boolOn = ['yes', 'true', '1', 'on'].includes(decoded.trim().toLowerCase())
  const kind: BlkFieldKindLike = prop.type === 'b' ? 'bool' : (meta.kind ?? (prop.type === 't' ? 'text' : 'number'))
  const options = meta.options ? [...meta.options] : []
  if ((kind === 'enum' || kind === 'bool') && !options.some((o) => o.value === decoded)) options.push({ value: decoded, label: `${decoded}（当前）` })
  return (
    <div className={`cfg-prop ${modified ? 'modified' : ''} ${highRisk ? 'risk' : ''}`} style={{ paddingLeft: 14 + depth * 16 }} title={highRisk ? '需谨慎：修改前请确认你知道后果；工具只按你的输入写回。' : undefined}>
      <div className="cfg-prop-indicator" />
      <div className="cfg-prop-main">
        <div className="cfg-prop-title">
          <span className="cfg-label">{meta.label || prop.name}</span>
          {meta.label && meta.label !== prop.name && <code className="cfg-key mono">{prop.name}</code>}
          {modified && <span className="cfg-changed">已修改</span>}
          {unknown && <span className="cfg-unknown">未收录说明</span>}
          {highRisk && <span className="cfg-risk"><AlertTriangle size={11} />需谨慎</span>}
        </div>
        <div className="cfg-prop-help">{meta.help}</div>
      </div>
      <div className="cfg-prop-control">
        {kind === 'bool' ? (
          <button type="button" role="switch" aria-checked={boolOn} aria-label={meta.label || prop.name} className={`cfg-switch ${boolOn ? 'on' : ''}`} onClick={() => onCommit(prop, boolOn ? 'no' : 'yes')}><span>{boolOn ? 'yes' : 'no'}</span><i /></button>
        ) : kind === 'enum' ? (
          <select className="select select-sm cfg-select" value={val} aria-label={meta.label || prop.name} onChange={(e) => { setVal(e.target.value); onCommit(prop, encodeBlkValue(prop.type, e.target.value)) }}>
            {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        ) : (
          <div className="cfg-input-wrap">
            <input
              className={`input input-sm cfg-input ${kind === 'text' || kind === 'resolution' ? 'mono-ish' : ''}`}
              type={kind === 'number' || kind === 'resolution' ? 'text' : 'text'}
              inputMode={kind === 'number' ? 'decimal' : undefined}
              value={val}
              spellCheck={false}
              placeholder={kind === 'resolution' ? '宽 x 高' : undefined}
              aria-label={meta.label || prop.name}
              onChange={(e) => setVal(e.target.value)}
              onBlur={() => commitText()}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.currentTarget.blur() } else if (e.key === 'Escape') { setVal(decoded); e.currentTarget.blur() } }}
            />
            {meta.unit && <span className="cfg-unit">{meta.unit}</span>}
          </div>
        )}
      </div>
      <div className="cfg-prop-meta"><span className={`config-type mono ${prop.type === 't' ? 't' : prop.type === 'b' ? 'b' : 'n'}`}>{prop.type || '?'}</span><span>L{prop.line}</span></div>
    </div>
  )
}

type BlkFieldKindLike = 'bool' | 'enum' | 'number' | 'text' | 'resolution'

/* -------------------------------------------------------------------------- */
/* Sound workbench                                                            */
/* -------------------------------------------------------------------------- */

function int16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength)
  let s = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode(...bytes.subarray(i, i + chunk))
  return btoa(s)
}

function base64ToInt16(b64: string): Int16Array {
  const bin = atob(b64)
  const len = bin.length - (bin.length % 2)
  const bytes = new Uint8Array(len)
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i)
  return new Int16Array(bytes.buffer, 0, Math.floor(len / 2))
}

function encodeWav(pcm: Int16Array, sampleRate: number, channels = 1): Blob {
  const out = new ArrayBuffer(44 + pcm.byteLength)
  const v = new DataView(out)
  const w = (o: number, s: string): void => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)) }
  const ch = channels === 2 ? 2 : 1
  w(0, 'RIFF'); v.setUint32(4, 36 + pcm.byteLength, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, pcm.byteLength, true); new Int16Array(out, 44).set(pcm)
  return new Blob([out], { type: 'audio/wav' })
}

interface EditParams {
  gainDb: number
  normalize: boolean
  mute: boolean
  fadeInMs: number
  fadeOutMs: number
  trimStartMs: number
  trimEndMs: number
  reverse: boolean
  highPassHz: number
  lowPassHz: number
}

function applySimpleEdits(base: Int16Array, sampleRate: number, channels: number, p: EditParams): Int16Array {
  const ch = channels === 2 ? 2 : 1
  const out = new Float64Array(base.length)
  const frames = Math.floor(base.length / ch)
  const start = Math.min(frames, Math.max(0, Math.round((p.trimStartMs || 0) * sampleRate / 1000)))
  const endTrim = Math.min(frames, Math.max(0, Math.round((p.trimEndMs || 0) * sampleRate / 1000)))
  const end = Math.max(start, frames - endTrim)
  const active = end - start
  const gain = Math.pow(10, (Number.isFinite(p.gainDb) ? p.gainDb : 0) / 20)
  const fadeIn = Math.min(active, Math.max(0, Math.round((p.fadeInMs || 0) * sampleRate / 1000)))
  const fadeOut = Math.min(active, Math.max(0, Math.round((p.fadeOutMs || 0) * sampleRate / 1000)))
  for (let i = 0; i < active; i++) {
    if (p.mute) continue
    const sourceFrame = start + (p.reverse ? active - 1 - i : i)
    for (let c = 0; c < ch; c++) {
      let v = (base[sourceFrame * ch + c] ?? 0) * gain
      if (fadeIn > 0 && i < fadeIn) v *= i / fadeIn
      if (fadeOut > 0 && i >= active - fadeOut) v *= (active - i - 1) / fadeOut
      out[i * ch + c] = v
    }
  }
  // One-pole filters per channel. Values of 0 disable a filter; sensible UI range 20–20000 Hz.
  const hp = Number.isFinite(p.highPassHz) ? Math.max(0, p.highPassHz) : 0
  const lp = Number.isFinite(p.lowPassHz) ? Math.max(0, p.lowPassHz) : 0
  if (!p.mute && (hp > 0 || lp > 0)) {
    const hpAlpha = hp > 0 ? 1 / (1 + (2 * Math.PI * hp) / sampleRate) : 1
    const lpAlpha = lp > 0 ? 1 / (1 + (2 * Math.PI * lp) / sampleRate) : 1
    for (let c = 0; c < ch; c++) {
      let prevX = 0
      let prevHp = 0
      let prevLp = 0
      for (let i = 0; i < active * ch; i += ch) {
        const x = out[i + c]
        let y = x
        if (hp > 0) { const h = hpAlpha * (prevHp + y - prevX); prevX = y; prevHp = h; y = h }
        if (lp > 0) { prevLp = prevLp + lpAlpha * (y - prevLp); y = prevLp }
        out[i + c] = y
      }
    }
  }
  if (p.normalize && !p.mute) {
    let peak = 0
    for (let i = 0; i < active * ch; i++) peak = Math.max(peak, Math.abs(out[i]))
    if (peak > 0) { const s = 0.95 * 32767 / peak; for (let i = 0; i < active * ch; i++) out[i] *= s }
  }
  const result = new Int16Array(base.length)
  for (let i = 0; i < base.length; i++) {
    const v = out[i]
    result[i] = v > 32767 ? 32767 : v < -32768 ? -32768 : Math.round(v)
  }
  return result
}

function defaultParams(): EditParams {
  return { gainDb: 0, normalize: false, mute: false, fadeInMs: 0, fadeOutMs: 0, trimStartMs: 0, trimEndMs: 0, reverse: false, highPassHz: 0, lowPassHz: 0 }
}

async function decodeAudioFileToPcm(file: File, targetRate: number, targetChannels: number): Promise<Int16Array> {
  const ab = await file.arrayBuffer()
  const dec = new AudioContext()
  let buf: AudioBuffer
  try { buf = await dec.decodeAudioData(ab.slice(0)) } finally { await dec.close() }
  const ch = targetChannels === 2 ? 2 : 1
  const length = Math.max(1, Math.round(buf.duration * targetRate))
  const offline = new OfflineAudioContext(ch, length, targetRate)
  const src = offline.createBufferSource()
  src.buffer = buf
  src.connect(offline.destination)
  src.start(0)
  const rendered = await offline.startRendering()
  const channelData = Array.from({ length: ch }, (_, c) => rendered.getChannelData(c))
  const pcm = new Int16Array(length * ch)
  for (let i = 0; i < length; i++) {
    for (let c = 0; c < ch; c++) {
      const v = Math.max(-1, Math.min(1, channelData[c][i]))
      pcm[i * ch + c] = Math.round(v * 32767)
    }
  }
  return pcm
}

function WaveformCanvas({ pcm, color = '#4de3b5', height = 86, channels = 1 }: { pcm: Int16Array | null; color?: string; height?: number; channels?: number }): React.ReactElement {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const dpr = window.devicePixelRatio || 1
    const w = Math.max(120, c.clientWidth || 500)
    c.width = Math.round(w * dpr); c.height = Math.round(height * dpr)
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.scale(dpr, dpr)
    ctx.clearRect(0, 0, w, height)
    ctx.fillStyle = '#0a1118'; ctx.fillRect(0, 0, w, height)
    ctx.strokeStyle = '#1b2a39'; ctx.beginPath(); ctx.moveTo(0, height / 2); ctx.lineTo(w, height / 2); ctx.stroke()
    if (!pcm || pcm.length === 0) return
    const ch = channels === 2 ? 2 : 1
    const frames = Math.floor(pcm.length / ch)
    const step = Math.max(1, Math.floor(frames / w))
    ctx.fillStyle = color
    for (let x = 0; x < w; x++) {
      let lo = 1, hi = -1
      const a = x * step, b = Math.min(frames, a + step)
      for (let i = a; i < b; i++) {
        for (let c = 0; c < ch; c++) {
          const v = pcm[i * ch + c] / 32768
          if (v < lo) lo = v
          if (v > hi) hi = v
        }
      }
      if (lo > hi) continue
      const y1 = (1 - hi) * (height / 2), y2 = (1 - lo) * (height / 2)
      ctx.fillRect(x, y1, 1, Math.max(1, y2 - y1))
    }
  }, [pcm, color, height, channels])
  return <canvas ref={ref} className="wave-canvas" style={{ height }} />
}

interface TimelineClip {
  id: string
  label: string
  pcm: Int16Array
  channels: number
  sampleRate: number
  trimStartMs: number
  trimEndMs: number
  gainDb: number
  fadeInMs: number
  fadeOutMs: number
  reverse: boolean
  mute: boolean
  gapMs: number
}

let clipSequence = 0
function makeTimelineClip(label: string, pcm: Int16Array, channels: number, sampleRate: number): TimelineClip {
  return {
    id: `clip-${Date.now().toString(36)}-${clipSequence++}`,
    label, pcm, channels, sampleRate,
    trimStartMs: 0, trimEndMs: 0, gainDb: 0, fadeInMs: 0, fadeOutMs: 0,
    reverse: false, mute: false, gapMs: 0
  }
}

function activeClipFrames(clip: TimelineClip): number {
  const total = Math.floor(clip.pcm.length / clip.channels)
  const a = Math.min(total, Math.max(0, Math.round((clip.trimStartMs || 0) * clip.sampleRate / 1000)))
  const b = Math.min(total, Math.max(0, Math.round((clip.trimEndMs || 0) * clip.sampleRate / 1000)))
  return Math.max(0, total - a - b)
}

function renderTimelineClip(clip: TimelineClip): Int16Array {
  const rendered = applySimpleEdits(clip.pcm, clip.sampleRate, clip.channels, {
    ...defaultParams(), gainDb: clip.gainDb, mute: clip.mute,
    fadeInMs: clip.fadeInMs, fadeOutMs: clip.fadeOutMs,
    trimStartMs: clip.trimStartMs, trimEndMs: clip.trimEndMs, reverse: clip.reverse
  })
  return rendered.subarray(0, activeClipFrames(clip) * clip.channels)
}

function timelineFrames(clips: TimelineClip[]): number {
  return clips.reduce((n, c) => n + activeClipFrames(c) + Math.max(0, Math.round((c.gapMs || 0) * c.sampleRate / 1000)), 0)
}

function renderTimeline(clips: TimelineClip[], channels: number, sampleRate: number, targetFrames: number, master: EditParams): Int16Array {
  const mix = new Int16Array(targetFrames * channels)
  let pos = 0
  for (const clip of clips) {
    const rendered = renderTimelineClip(clip)
    const frames = Math.floor(rendered.length / channels)
    if (pos < targetFrames) {
      const copyFrames = Math.min(frames, targetFrames - pos)
      if (copyFrames > 0) mix.set(rendered.subarray(0, copyFrames * channels), pos * channels)
    }
    pos += frames + Math.max(0, Math.round((clip.gapMs || 0) * clip.sampleRate / 1000))
    if (pos >= targetFrames) break
  }
  return applySimpleEdits(mix, sampleRate, channels, {
    ...defaultParams(), normalize: master.normalize, mute: master.mute,
    highPassHz: master.highPassHz, lowPassHz: master.lowPassHz
  })
}

const CLIP_COLORS = ['#4de3b5', '#5ca8ff', '#f5c451', '#ff9d6c', '#b58cff', '#5fd4d0', '#ff7e9d']

function TimelineCanvas({ clips, channels, sampleRate, targetFrames, playheadMs, onSeek, height = 118 }: {
  clips: TimelineClip[]
  channels: number
  sampleRate: number
  targetFrames: number
  playheadMs: number
  onSeek: (ms: number) => void
  height?: number
}): React.ReactElement {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const dpr = window.devicePixelRatio || 1
    const w = Math.max(180, c.clientWidth || 600)
    c.width = Math.round(w * dpr); c.height = Math.round(height * dpr)
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.scale(dpr, dpr)
    ctx.clearRect(0, 0, w, height)
    ctx.fillStyle = '#080e15'; ctx.fillRect(0, 0, w, height)
    ctx.strokeStyle = '#182b39'; ctx.beginPath(); ctx.moveTo(0, height / 2); ctx.lineTo(w, height / 2); ctx.stroke()
    // seconds ruler
    ctx.fillStyle = '#40586b'; ctx.font = '8px monospace'
    const totalSec = targetFrames / sampleRate
    const tick = totalSec > 10 ? 5 : totalSec > 3 ? 1 : 0.25
    for (let t = 0; t <= totalSec + 0.0001; t += tick) {
      const x = t / totalSec * w
      ctx.fillRect(x, 0, 1, 5); if (x + 24 < w) ctx.fillText(`${t.toFixed(tick < 1 ? 2 : 0)}s`, x + 3, 10)
    }
    let pos = 0
    clips.forEach((clip, idx) => {
      const color = CLIP_COLORS[idx % CLIP_COLORS.length]
      const rendered = renderTimelineClip(clip)
      const frames = Math.floor(rendered.length / channels)
      const x0 = Math.max(0, Math.min(w, pos / targetFrames * w))
      const x1 = Math.max(x0, Math.min(w, (pos + frames) / targetFrames * w))
      if (x1 > x0) {
        ctx.fillStyle = `${color}14`; ctx.fillRect(x0, 0, x1 - x0, height)
        ctx.fillStyle = color; ctx.globalAlpha = 0.85
        for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
          const f0 = Math.max(0, Math.floor((x - x0) / (x1 - x0) * frames))
          const f1 = Math.min(frames, Math.max(f0 + 1, Math.floor((x + 1 - x0) / (x1 - x0) * frames)))
          let lo = 1, hi = -1
          for (let f = f0; f < f1; f++) for (let ch = 0; ch < channels; ch++) {
            const v = (rendered[f * channels + ch] ?? 0) / 32768
            if (v < lo) lo = v; if (v > hi) hi = v
          }
          if (lo <= hi) {
            const y1 = 22 + (1 - hi) * (height - 34), y2 = 22 + (1 - lo) * (height - 34)
            ctx.fillRect(x, y1, 1, Math.max(1, y2 - y1))
          }
        }
        ctx.globalAlpha = 1
        if (x1 - x0 > 34) { ctx.fillStyle = color; ctx.font = '8px monospace'; ctx.fillText(clip.label, x0 + 4, height - 5) }
      }
      ctx.fillStyle = '#0b1722'; ctx.fillRect(x1 - 1, 0, 2, height)
      pos += frames + Math.max(0, Math.round((clip.gapMs || 0) * sampleRate / 1000))
    })
    const px = Math.max(0, Math.min(w, playheadMs / 1000 * sampleRate / Math.max(1, targetFrames) * w))
    ctx.fillStyle = '#ff7d6e'; ctx.fillRect(px, 0, 1.5, height)
    ctx.beginPath(); ctx.moveTo(px - 4, 0); ctx.lineTo(px + 5, 0); ctx.lineTo(px, 7); ctx.closePath(); ctx.fill()
  }, [clips, channels, sampleRate, targetFrames, playheadMs, height])
  return <canvas ref={ref} className="wave-canvas timeline-canvas" style={{ height }} onMouseDown={(e) => { const r = e.currentTarget.getBoundingClientRect(); const ms = (e.clientX - r.left) / Math.max(1, r.width) * (targetFrames / sampleRate * 1000); onSeek(Math.max(0, Math.min(targetFrames / sampleRate * 1000, ms))) }} />
}

function SoundWorkbench({
  game, onState, notify
}: {
  game: GameState
  onState: (s: GameState) => void
  notify: Notify
}): React.ReactElement {
  const banks = game.sound.library
  const [bankName, setBankName] = useState<string>('')
  const [bankSummary, setBankSummary] = useState<SoundBankSummary | null>(null)
  const [inspecting, setInspecting] = useState(false)
  const [bankFilter, setBankFilter] = useState('')
  const [showAllBanks, setShowAllBanks] = useState(false)
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [fsbIndex, setFsbIndex] = useState(0)
  const [sampleIndex, setSampleIndex] = useState(0)
  const [sampleResult, setSampleResult] = useState<{ sample: SoundSampleSummary; fsbIndex: number; pcm: Int16Array } | null>(null)
  const [loadingSample, setLoadingSample] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [params, setParams] = useState<EditParams>(defaultParams())
  const [clips, setClips] = useState<TimelineClip[]>([])
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null)
  const [playheadMs, setPlayheadMs] = useState(0)
  const [clipImportMode, setClipImportMode] = useState<'add' | 'replace'>('add')
  const [busy, setBusy] = useState(false)
  const [importing, setImporting] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const audioUrlRef = useRef<string | null>(null)

  const bank: SoundBankSummary | undefined = bankSummary && bankSummary.name === bankName ? bankSummary : undefined
  const fsb = bank?.fsb5.find((f) => f.index === fsbIndex) ?? bank?.fsb5[0]
  const sample: SoundSampleSummary | undefined = fsb?.samples.find((s) => s.index === sampleIndex) ?? fsb?.samples[0]
  // A War Thunder sound "bank" is normally a pair of files: <name>.bank (event
  // metadata, usually a few hundred bytes) and <name>.assets.bank (the FSB5 audio).
  // Showing every metadata file made 99% of the sidebar open an empty event bank.
  // Default to the audio-bearing files (and any standalone full .bank without a pair).
  const hasPair = (name: string): boolean => banks.some((b) => b.name === name.replace(/\.bank$/i, '.assets.bank'))
  const audioBanks = banks.filter((b) => b.name.endsWith('.assets.bank') || (!b.name.endsWith('.strings.bank') && !hasPair(b.name)))
  const categoryOptions = SOUND_CATEGORIES.filter((c) => audioBanks.some((b) => soundCategoryFor(b.name).id === c.id))
  const visibleBanks = (showAllBanks ? banks : audioBanks).filter((b) => (categoryFilter === 'all' || soundCategoryFor(b.name).id === categoryFilter) && (!bankFilter.trim() || b.name.toLowerCase().includes(bankFilter.trim().toLowerCase())))
  const selectBank = (name: string): void => {
    if (!name.endsWith('.assets.bank')) {
      const pair = banks.find((b) => b.name === name.replace(/\.bank$/i, '.assets.bank'))
      if (pair) { setBankName(pair.name); return }
    }
    setBankName(name)
  }

  useEffect(() => {
    if (bankName && banks.some((b) => b.name === bankName)) return
    const preferred = banks.find((b) => b.name === 'masterbank.assets.bank') ?? banks.find((b) => b.name.endsWith('.assets.bank')) ?? banks[0]
    if (preferred) setBankName(preferred.name)
  }, [banks.length, bankName])

  useEffect(() => {
    if (!bankName) return
    let cancelled = false
    setBankSummary(null); setSampleResult(null); setError(null); setInspecting(true)
    setFsbIndex(0); setSampleIndex(0)
    window.langStudio.soundBeginStage(bankName).then((summary) => {
      if (cancelled) return
      setBankSummary(summary)
      // Most War Thunder .assets.bank files contain two FSB5 chunks: #0 is
      // Vorbis (read-only for us) and #1 is FADPCM (many mono samples are
      // editable). Picking #0 made every large bank look read-only; default to
      // the first chunk/sample that can actually be edited.
      const editableFsb = summary.fsb5.find((f) => f.samples.some((s) => s.editable)) ?? summary.fsb5[0]
      const editableSample = editableFsb?.samples.find((s) => s.editable) ?? editableFsb?.samples[0]
      setFsbIndex(editableFsb?.index ?? 0)
      setSampleIndex(editableSample?.index ?? 0)
      void window.langStudio.soundRefresh().then((state) => { if (!cancelled) onState(state) }).catch(() => undefined)
    }).catch((e) => { if (!cancelled) setError(cleanError(e)) }).finally(() => { if (!cancelled) setInspecting(false) })
    return () => { cancelled = true }
  }, [bankName])

  const loadSample = async (name = bankName, fi = fsbIndex, si = sampleIndex) => {
    setSampleResult(null); setParams(defaultParams()); setError(null)
    if (!name) return
    setLoadingSample(true)
    try {
      const r = await window.langStudio.soundReadSample(name, fi, si)
      const pcm = base64ToInt16(r.pcmBase64)
      setSampleResult({ sample: r.sample, fsbIndex: fi, pcm })
      const clip = makeTimelineClip('原样本', pcm, r.sample.channels, r.sample.sampleRate)
      setClips([clip]); setSelectedClipId(clip.id); setPlayheadMs(0)
    } catch (e) { setError(cleanError(e)) } finally { setLoadingSample(false) }
  }

  useEffect(() => {
    if (!bank) return
    if (!sample || !fsb) { setSampleResult(null); return }
    if (!sample.editable) { setSampleResult(null); setError(null); return }
    void loadSample(bank.name, fsb.index, sample.index)
  }, [bank?.name, fsb?.index, sample?.index])

  const selectedClip = clips.find((c) => c.id === selectedClipId) ?? null
  const targetFrames = sample?.sampleCount ?? 0
  const editedPcm = useMemo(() => (sample && clips.length ? renderTimeline(clips, sample.channels, sample.sampleRate, sample.sampleCount, params) : null), [clips, sample?.channels, sample?.sampleRate, sample?.sampleCount, params])
  const totalTimelineFrames = timelineFrames(clips)

  const stopAudio = () => {
    if (audioRef.current) { audioRef.current.pause(); audioRef.current = null }
    if (audioUrlRef.current) { URL.revokeObjectURL(audioUrlRef.current); audioUrlRef.current = null }
  }
  useEffect(() => () => stopAudio(), [])
  const playPcm = (pcm: Int16Array | null) => {
    stopAudio()
    if (!pcm || !sample) return
    const url = URL.createObjectURL(encodeWav(pcm, sample.sampleRate, sample.channels))
    audioUrlRef.current = url
    const a = new Audio(url)
    audioRef.current = a
    a.onended = () => stopAudio()
    void a.play().catch((e) => notify(`播放失败：${cleanError(e)}`, 'error'))
  }

  const update = (patch: Partial<EditParams>) => setParams((p) => ({ ...p, ...patch }))

  const onAudioFile = async (file: File, mode: 'add' | 'replace') => {
    if (!sample) return
    setError(null)
    try {
      if (!sample.editable) throw new Error('这个样本不可编辑')
      const pcm = await decodeAudioFileToPcm(file, sample.sampleRate, sample.channels)
      const clip = makeTimelineClip(file.name, pcm, sample.channels, sample.sampleRate)
      if (mode === 'replace' && selectedClipId) {
        setClips((cs) => cs.map((c) => c.id === selectedClipId ? { ...clip, id: selectedClipId } : c))
      } else {
        setClips((cs) => [...cs, clip]); setSelectedClipId(clip.id)
      }
      notify(`已导入 ${file.name}（${(pcm.length / sample.channels / sample.sampleRate).toFixed(2)} 秒）。可在时间线上裁剪、拼接、调增益和淡入淡出；原样本上限 ${(sample.sampleCount / sample.sampleRate).toFixed(2)} 秒，超出会截断。`)
    } catch (e) { setError(cleanError(e)) }
  }

  const updateClip = (id: string, patch: Partial<TimelineClip>): void => {
    setClips((cs) => cs.map((c) => c.id === id ? { ...c, ...patch } : c))
  }
  const addOriginalClip = (): void => {
    if (!sampleResult || !sample) return
    const clip = makeTimelineClip('原样本', sampleResult.pcm, sample.channels, sample.sampleRate)
    setClips((cs) => [...cs, clip]); setSelectedClipId(clip.id)
  }
  const duplicateClip = (): void => {
    if (!selectedClip) return
    const copy = { ...selectedClip, id: `clip-${Date.now().toString(36)}-${clipSequence++}`, label: `${selectedClip.label} 副本` }
    setClips((cs) => { const i = cs.findIndex((c) => c.id === selectedClip.id); return [...cs.slice(0, i + 1), copy, ...cs.slice(i + 1)] })
    setSelectedClipId(copy.id)
  }
  const deleteClip = (): void => {
    if (!selectedClip) return
    setClips((cs) => { const i = cs.findIndex((c) => c.id === selectedClip.id); const next = cs.filter((c) => c.id !== selectedClip.id); setSelectedClipId(next[Math.min(i, next.length - 1)]?.id ?? null); return next })
  }
  const moveClip = (delta: number): void => {
    if (!selectedClip) return
    setClips((cs) => {
      const i = cs.findIndex((c) => c.id === selectedClip.id); const j = i + delta
      if (i < 0 || j < 0 || j >= cs.length) return cs
      const next = [...cs]; [next[i], next[j]] = [next[j], next[i]]; return next
    })
  }
  const splitSelectedClip = (): void => {
    if (!selectedClip || !sample) return
    if (selectedClip.reverse) { notify('反转后的片段不能按播放头拆分，请先取消“反转”。', 'info'); return }
    const total = Math.floor(selectedClip.pcm.length / selectedClip.channels)
    const before = clips.slice(0, clips.findIndex((c) => c.id === selectedClip.id))
    const clipStartFrame = before.reduce((n, c) => n + activeClipFrames(c) + Math.round((c.gapMs || 0) * c.sampleRate / 1000), 0)
    const startF = Math.round(selectedClip.trimStartMs * sample.sampleRate / 1000)
    const endF = total - Math.round(selectedClip.trimEndMs * sample.sampleRate / 1000)
    const slice = Math.round(playheadMs / 1000 * sample.sampleRate) - clipStartFrame
    if (slice <= 0 || slice >= endF - startF) { notify('播放头不在所选片段内部：先在时间线上点击要拆分的位置。', 'info'); return }
    const cutMs = (startF + slice) / sample.sampleRate * 1000
    const endMs = endF / sample.sampleRate * 1000
    const left: TimelineClip = { ...selectedClip, trimEndMs: Math.max(0, total / sample.sampleRate * 1000 - cutMs), fadeOutMs: 0, gapMs: 0 }
    const right: TimelineClip = { ...selectedClip, id: `clip-${Date.now().toString(36)}-${clipSequence++}`, trimStartMs: cutMs, fadeInMs: 0, gapMs: selectedClip.gapMs, trimEndMs: Math.max(0, total / sample.sampleRate * 1000 - endMs) }
    setClips((cs) => cs.flatMap((c) => c.id === selectedClip.id ? [left, right] : [c]))
    setSelectedClipId(right.id)
  }
  const resetEdit = () => {
    setParams(defaultParams()); setError(null); setPlayheadMs(0)
    if (sampleResult && sample) {
      const clip = makeTimelineClip('原样本', sampleResult.pcm, sample.channels, sample.sampleRate)
      setClips([clip]); setSelectedClipId(clip.id)
    }
  }

  const applyToBank = async () => {
    if (!editedPcm || !sample || !bank) return
    if (!window.confirm(`将把时间线结果写入本地草稿（${bank.name} / ${sample.name}）。\n草稿保存在 WT Studio 工作区，不会修改游戏目录；点“应用到游戏”后才写入 sound/mod/WTStudio 覆盖层。\n\n继续？`)) return
    setBusy(true); setError(null)
    try {
      const res = await window.langStudio.soundApplySample({ bank: bank.name, fsbIndex: sampleResult?.fsbIndex ?? fsbIndex, sampleIndex: sample.index, pcmBase64: int16ToBase64(editedPcm), label: 'timeline' })
      onState(res.state)
      try { setBankSummary(await window.langStudio.soundInspectBank(bank.name)) } catch { /* refresh is best-effort */ }
      notify(`已写入本地草稿 ${bank.name} · ${sample.name}（未应用到游戏）。点“应用到游戏”提交覆盖层。`)
      setTimeout(() => { void loadSample(bank.name, sampleResult?.fsbIndex ?? fsbIndex, sample.index) }, 80)
    } catch (e) { setError(cleanError(e)); notify(cleanError(e), 'error') } finally { setBusy(false) }
  }

  const importMod = async (kind: 'zip' | 'folder' = 'zip') => {
    setImporting(true)
    try {
      const res = await window.langStudio.soundImportMod(kind)
      if (res) { onState(res.state); notify(`导入 ${res.imported.length} 个 bank${res.skipped.length ? `，跳过 ${res.skipped.length} 个` : ''}`); setBankName('') }
    } catch (e) { notify(cleanError(e), 'error') } finally { setImporting(false) }
  }
  const importSingle = async () => {
    setImporting(true)
    try {
      const res = await window.langStudio.soundImportSingleBank()
      if (res) { onState(res.state); notify(`已替换/导入 ${res.imported.join(', ') || '无'}`) }
    } catch (e) { notify(cleanError(e), 'error') } finally { setImporting(false) }
  }

  const exportPack = async () => {
    setImporting(true)
    try {
      if (game.sound.stagedBanks.length > 0) {
        const committed = await window.langStudio.soundCommitStage()
        onState(committed.state)
        if (bankName) { try { setBankSummary(await window.langStudio.soundInspectBank(bankName)) } catch { /* best-effort */ } }
      }
      const res = await window.langStudio.soundExportPack()
      if (res) notify(`已导出音效包：${res.targetPath}（${res.files.length} 个 bank，${fmtBytes(res.bytes)}）`)
    } catch (e) { notify(cleanError(e), 'error') } finally { setImporting(false) }
  }

  const commitStage = async () => {
    setImporting(true)
    try {
      const res = await window.langStudio.soundCommitStage()
      onState(res.state)
      notify(res.banks.length ? `已应用 ${res.banks.length} 个草稿 bank 到 sound/mod/WTStudio，并开启 sound.enable_mod` : '没有待应用的草稿')
      if (bankName) { try { setBankSummary(await window.langStudio.soundBeginStage(bankName)); onState(await window.langStudio.soundRefresh()) } catch { /* best-effort */ } }
      setTimeout(() => { void loadSample(bankName, fsbIndex, sampleIndex) }, 80)
    } catch (e) { notify(cleanError(e), 'error') } finally { setImporting(false) }
  }

  const discardStage = async () => {
    if (!window.confirm('放弃全部本地音频草稿？草稿中的修改会被还原为游戏/Mod 当前版本，已写入的覆盖层不受影响。')) return
    setImporting(true)
    try {
      const state = await window.langStudio.soundDiscardStage()
      onState(state)
      notify('已放弃本地音频草稿')
      if (bankName) { try { setBankSummary(await window.langStudio.soundBeginStage(bankName)); onState(await window.langStudio.soundRefresh()) } catch { /* best-effort */ } }
      setTimeout(() => { void loadSample(bankName, fsbIndex, sampleIndex) }, 80)
    } catch (e) { notify(cleanError(e), 'error') } finally { setImporting(false) }
  }

  const exportBank = async () => {
    if (!bank) return
    setImporting(true)
    try {
      const p = await window.langStudio.soundExportBank(bank.name)
      if (p) notify(`已导出当前 bank：${p}`)
    } catch (e) { notify(cleanError(e), 'error') } finally { setImporting(false) }
  }

  const exportWav = () => {
    if (!sample || !editedPcm) return
    const url = URL.createObjectURL(encodeWav(editedPcm, sample.sampleRate, sample.channels))
    const a = document.createElement('a')
    a.href = url
    a.download = `${sample.name || `sample_${sample.index}`}.wav`
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 5000)
    notify('已导出当前样本 WAV（含当前编辑效果）。')
  }

  return (
    <div className="gh-scroll">
      <div className="gh-inner sound-workbench">
        <div className="editor-head studio-head">
          <div>
            <div className="gh-kicker">WT STUDIO · AUDIO WORKBENCH</div>
            <h1>音频编辑器</h1>
            <div className="studio-pills"><span><i className="status-dot ok" />{banks.length} 个 bank</span><span>音频库 {audioBanks.length}</span><span>覆盖层 {game.sound.managedReady ? '就绪' : '未建立'}</span></div>
          </div>
          <div className="editor-head-actions studio-actions">
            <button className="btn btn-ghost btn-sm" disabled={importing} onClick={() => void importMod('zip')}><Upload size={13} />导入包</button>
            <button className="btn btn-ghost btn-sm" disabled={importing} onClick={() => void importMod('folder')}><FolderOpen size={13} />导入文件夹</button>
            <button className="btn btn-ghost btn-sm" disabled={importing} onClick={() => void importSingle()}><FileAudio size={13} />替换 bank</button>
            <button className="btn btn-ghost btn-sm" disabled={importing || !bank} onClick={() => void exportBank()}><Download size={13} />导出 bank</button>
            <button className="btn btn-ghost btn-sm" disabled={importing} onClick={() => void exportPack()}><Download size={13} />导出音效包</button>
          </div>
        </div>
        <div className="studio-stagebar">
          <div className="stage-info" title={game.sound.stageDir ?? undefined}>
            <i className={`status-dot ${game.sound.stagedDirtyBanks.length ? 'warn' : 'ok'}`} />
            <span>本地草稿：<b>{game.sound.stagedBanks.length ? `${game.sound.stagedBanks.length} bank · ${game.sound.stagedDirtyBanks.length} 已修改` : '未打开'}</b></span>
            <small>编辑只改工作区副本，不直接写游戏目录</small>
          </div>
          <div className="stage-actions">
            {game.sound.stagedBanks.length > 0 && <button className="btn btn-ghost btn-sm" disabled={importing} onClick={() => void discardStage()}><X size={13} />放弃草稿</button>}
            <button className="btn btn-primary btn-sm" disabled={!game.sound.stagedBanks.length || importing} onClick={() => void commitStage()}><Check size={13} />应用到游戏</button>
          </div>
        </div>
        <div className="sw-layout">
          <aside className="sw-banks">
            <div className="sw-col-title">音频 BANK <span>{audioBanks.length}</span></div>
            <div className="sw-bank-view">
              <button className={!showAllBanks ? 'active' : ''} onClick={() => setShowAllBanks(false)}>仅音频 bank</button>
              <button className={showAllBanks ? 'active' : ''} onClick={() => setShowAllBanks(true)}>全部 {banks.length}</button>
            </div>
            <select className="select select-sm sw-cat-filter" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} aria-label="音效分类">
              <option value="all">全部分类</option>
              {categoryOptions.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
            <input className="input input-sm sw-filter" value={bankFilter} onChange={(e) => setBankFilter(e.target.value)} placeholder="搜索 bank 名称…" aria-label="搜索音效 bank" />
            {banks.length === 0 && <div className="sw-empty"><Music size={22} /><b>游戏 sound 目录里没有 bank</b><span>请确认游戏根目录正确。</span></div>}
            {banks.length > 0 && visibleBanks.length === 0 && <div className="sw-empty"><span>{bankFilter ? `没有匹配 “${bankFilter}” 的 bank。` : '这个目录没有音频 bank。'}</span></div>}
            {visibleBanks.map((b) => (
              <button key={b.name} className={`sw-bank ${bankName === b.name ? 'active' : ''}`} onClick={() => selectBank(b.name)} title={b.path}>
                <div className="sw-bank-name mono">{b.name}</div>
                <div className="sw-bank-meta"><span className="sw-cat-tag">{soundCategoryFor(b.name).label}</span><span className={`sw-kind ${b.origin === 'managed' || b.origin === 'legacy' ? 'fsb5' : 'event'}`}>{b.origin === 'managed' ? 'WTStudio 覆盖' : b.origin === 'legacy' ? '旧 Mod' : b.origin === 'other' ? '其他 Mod' : '原版'}</span><span>{fmtBytes(b.size)}</span></div>
              </button>
            ))}
            {!showAllBanks && banks.length > audioBanks.length && <div className="sw-bank-note">已隐藏 {banks.length - audioBanks.length} 个事件/元数据 .bank（它们没有自己的音频样本；同名 .assets.bank 才是音频）。</div>}
          </aside>
          <section className="sw-samples">
            <div className="sw-col-title">SAMPLES {bank ? <span>{bank.sampleCount}</span> : null}</div>
            {inspecting ? <div className="sw-empty"><Loader2 size={20} className="spin" /><span>正在扫描 bank 与样本…</span></div> : !bank ? <div className="sw-empty"><FileAudio size={22} /><b>选择左侧的 bank</b></div> : bank.kind !== 'fsb5' ? (
              <div className="sw-empty">
                <FileAudio size={22} /><b>这是一个事件 bank</b>
                <span>文件不含 FSB5 样本，不能在这里逐样本编辑。<br />可以整 bank 替换，或给它配上对应的 .assets.bank。</span>
                <span className="mono dim">{bank.name}</span>
              </div>
            ) : (
              <>
                {bank.editableCount === 0 && (
                  <div className="mod-pending sw-readonly-bank"><AlertTriangle size={13} /><span>此 bank 为只读编码（Vorbis/MPEG）。导出 bank → 外部重编 → 替换 bank。</span></div>
                )}
                {bank.fsb5.length > 1 && bank.fsb5.map((f) => <button key={f.index} className={`sw-fsb-tab ${fsbIndex === f.index ? 'active' : ''}`} onClick={() => { setFsbIndex(f.index); setSampleIndex(f.samples.find((s) => s.editable)?.index ?? f.samples[0]?.index ?? 0) }}>FSB5 #{f.index + 1} · {f.codecName} · {f.samples.length} 样本{f.editableSamples > 0 ? ` · ${f.editableSamples} 可编辑` : ' · 只读'}</button>)}
                {fsb && fsb.samples.length > 0 && fsb.samples.every((s) => !s.editable) && bank.fsb5.some((f) => f.samples.some((s) => s.editable)) && (
                  <div className="mod-pending"><AlertTriangle size={13} /><span>这个 FSB5 是只读编码；请切换到上方带“可编辑”的 FSB5 标签。</span></div>
                )}
                {fsb && fsb.samples.map((s) => (
                  <button key={s.index} className={`sw-sample ${sample?.index === s.index ? 'active' : ''}`} onClick={() => setSampleIndex(s.index)}>
                    <span className="sw-sample-name mono">{s.name || `#${s.index}`}</span>
                    <span className="sw-sample-meta"><span>{s.codecName}</span><span>{s.channels === 1 ? 'MONO' : s.channels === 2 ? 'STEREO' : `${s.channels}ch`}</span><span>{s.sampleRate} Hz</span><span>{(s.sampleCount / s.sampleRate).toFixed(2)}s</span></span>
                    {s.editable ? <span className="sw-editable">可编辑</span> : <span className="sw-readonly">只读</span>}
                  </button>
                ))}
              </>
            )}
          </section>
          <section className="sw-editor">
            {inspecting ? (
              <div className="sw-empty big"><Loader2 size={20} className="spin" /><span>正在扫描 {bankName}…</span></div>
            ) : !sample || !bank ? (
              <div className="sw-empty big"><WaveformCanvas pcm={null} /><b>选择一个可编辑样本</b><span>左侧会显示 bank 与 FSB5 采样列表。</span></div>
            ) : !sample.editable ? (
              <div className="sw-empty big"><WaveformCanvas pcm={null} /><b>{sample.name || `#${sample.index}`} 不可逐样本编辑</b><span>{sample.readonlyReason ?? `${sample.codecName} 编码`}<br />可“导出当前 bank”外部重编后“替换单个 bank”；或导入别人重编好的整 bank。</span></div>
            ) : loadingSample || !sampleResult ? (
              <div className="sw-empty big"><Loader2 size={20} className="spin" /><span>正在解码 {sample.name || `#${sample.index}`}…</span></div>
            ) : (
              <>
                <div className="sw-editor-head studio-sample-head">
                  <div><div className="sw-sample-title mono">{sample.name || `#${sample.index}`}</div><div className="sw-sample-sub">{sample.codecName} · {sample.channels === 1 ? '单声道' : `立体声`} · {sample.sampleRate} Hz · {sample.duration.toFixed(3)}s</div></div>
                  <span className={`studio-duration ${totalTimelineFrames > sample.sampleCount ? 'over' : ''}`}>{Math.min(totalTimelineFrames, sample.sampleCount) / sample.sampleRate >= sample.duration ? sample.duration.toFixed(2) : (totalTimelineFrames / sample.sampleRate).toFixed(2)} / {sample.duration.toFixed(2)} s</span>
                </div>
                <TimelineCanvas clips={clips} channels={sample.channels} sampleRate={sample.sampleRate} targetFrames={sample.sampleCount} playheadMs={playheadMs} onSeek={setPlayheadMs} height={124} />
                <div className="sw-play-row studio-transport">
                  <button className="btn btn-ghost btn-sm" onClick={() => playPcm(sampleResult.pcm)}><Play size={13} />原版</button>
                  <button className="btn btn-primary btn-sm" onClick={() => playPcm(editedPcm)}><Play size={13} />试听成品</button>
                  <button className="btn btn-ghost btn-sm" onClick={stopAudio}><Square size={12} />停止</button>
                  <span className="timeline-playhead">播放头 {Math.round(playheadMs)} ms</span>
                  <button className="btn btn-ghost btn-sm" onClick={exportWav}><Download size={13} />导出 WAV</button>
                </div>
                <div className="timeline-strip" aria-label="时间线片段">
                  {clips.map((c, i) => (
                    <button key={c.id} className={`timeline-clip ${c.id === selectedClipId ? 'active' : ''}`} onClick={() => setSelectedClipId(c.id)} style={{ '--clip-color': CLIP_COLORS[i % CLIP_COLORS.length] } as React.CSSProperties}>
                      <b>{i + 1}. {c.label}</b><span>{(activeClipFrames(c) / sample.sampleRate).toFixed(2)}s{c.gapMs > 0 ? ` + ${c.gapMs}ms` : ''}</span>
                    </button>
                  ))}
                  {clips.length === 0 && <span className="timeline-empty">时间线为空</span>}
                </div>
                <div className="timeline-toolbar">
                  <button className="btn btn-ghost btn-sm" onClick={addOriginalClip}><Plus size={13} />原样本片段</button>
                  <button className="btn btn-ghost btn-sm" onClick={duplicateClip} disabled={!selectedClip}><Copy size={13} />复制片段</button>
                  <button className="btn btn-ghost btn-sm" onClick={splitSelectedClip} disabled={!selectedClip}><Scissors size={13} />在播放头拆分</button>
                  <button className="icon-btn icon-btn-sm" title="前移片段" onClick={() => moveClip(-1)} disabled={!selectedClip}><ChevronLeft size={14} /></button>
                  <button className="icon-btn icon-btn-sm" title="后移片段" onClick={() => moveClip(1)} disabled={!selectedClip}><ChevronRight size={14} /></button>
                  <button className="icon-btn icon-btn-sm" title="删除所选片段" onClick={deleteClip} disabled={!selectedClip}><Trash2 size={14} /></button>
                  <span className="timeline-tools-sep" />
                  <button className="btn btn-ghost btn-sm" onClick={() => { setClipImportMode('replace'); fileRef.current?.click() }}><Upload size={13} />替换所选音频…</button>
                  <button className="btn btn-ghost btn-sm" onClick={() => { setClipImportMode('add'); fileRef.current?.click() }}><Plus size={13} />导入音频片段…</button>
                  <input ref={fileRef} type="file" accept="audio/*,.wav,.mp3,.ogg,.flac,.m4a" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; if (f) void onAudioFile(f, clipImportMode); e.currentTarget.value = '' }} />
                </div>
                {selectedClip && (
                  <div className="clip-inspector">
                    <div className="clip-inspector-title"><span className="clip-dot" style={{ background: CLIP_COLORS[Math.max(0, clips.findIndex((c) => c.id === selectedClip.id)) % CLIP_COLORS.length] }} /><b>{selectedClip.label}</b><small>时长 {(activeClipFrames(selectedClip) / sample.sampleRate).toFixed(3)} s</small></div>
                    <div className="sw-params clip-params">
                      <label>增益 dB<input className="input input-sm" type="number" step="0.5" min="-48" max="24" value={selectedClip.gainDb} onChange={(e) => updateClip(selectedClip.id, { gainDb: Number(e.target.value) || 0 })} /></label>
                      <label>裁剪头 ms<input className="input input-sm" type="number" step="10" min="0" value={selectedClip.trimStartMs} onChange={(e) => updateClip(selectedClip.id, { trimStartMs: Math.max(0, Number(e.target.value) || 0) })} /></label>
                      <label>裁剪尾 ms<input className="input input-sm" type="number" step="10" min="0" value={selectedClip.trimEndMs} onChange={(e) => updateClip(selectedClip.id, { trimEndMs: Math.max(0, Number(e.target.value) || 0) })} /></label>
                      <label>淡入 ms<input className="input input-sm" type="number" step="10" min="0" value={selectedClip.fadeInMs} onChange={(e) => updateClip(selectedClip.id, { fadeInMs: Math.max(0, Number(e.target.value) || 0) })} /></label>
                      <label>淡出 ms<input className="input input-sm" type="number" step="10" min="0" value={selectedClip.fadeOutMs} onChange={(e) => updateClip(selectedClip.id, { fadeOutMs: Math.max(0, Number(e.target.value) || 0) })} /></label>
                      <label>间隔 ms<input className="input input-sm" type="number" step="10" min="0" value={selectedClip.gapMs} onChange={(e) => updateClip(selectedClip.id, { gapMs: Math.max(0, Number(e.target.value) || 0) })} /></label>
                      <label className="sw-check"><input type="checkbox" checked={selectedClip.reverse} onChange={(e) => updateClip(selectedClip.id, { reverse: e.target.checked })} />反转</label>
                      <label className="sw-check"><input type="checkbox" checked={selectedClip.mute} onChange={(e) => updateClip(selectedClip.id, { mute: e.target.checked })} />静音片段</label>
                    </div>
                  </div>
                )}
                <div className="master-strip">
                  <span className="master-label">整段处理</span>
                  <label className="sw-check"><input type="checkbox" checked={params.normalize} onChange={(e) => update({ normalize: e.target.checked })} />归一化峰值</label>
                  <label className="sw-check"><input type="checkbox" checked={params.mute} onChange={(e) => update({ mute: e.target.checked })} />整段静音</label>
                  <label>低切 Hz<input className="input input-sm" type="number" step="10" min="0" max="20000" value={params.highPassHz} onChange={(e) => update({ highPassHz: Math.max(0, Math.min(20000, Number(e.target.value) || 0)) })} /></label>
                  <label>高切 Hz<input className="input input-sm" type="number" step="100" min="0" max="24000" value={params.lowPassHz} onChange={(e) => update({ lowPassHz: Math.max(0, Math.min(24000, Number(e.target.value) || 0)) })} /></label>
                </div>
                {totalTimelineFrames > sample.sampleCount && <div className="timeline-over"><AlertTriangle size={12} />时间线 { (totalTimelineFrames / sample.sampleRate).toFixed(2) } s 超过原样本上限 {sample.duration.toFixed(2)} s，写入时只取前 {sample.duration.toFixed(2)} s。</div>}
                {error && <div className="sw-error"><AlertTriangle size={14} />{error}</div>}
                <div className="sw-actions">
                  <button className="btn btn-ghost btn-sm" onClick={resetEdit}><RefreshCw size={13} />还原所选样本</button>
                  <button className="btn btn-primary" disabled={busy || !editedPcm} onClick={() => void applyToBank()}><Save size={14} />{busy ? '写入中…' : '写入本地草稿'}</button>
                </div>
              </>
            )}
            {error && (!sample || !sample.editable || !sampleResult) && <div className="sw-error"><AlertTriangle size={14} />{error}</div>}
          </section>
        </div>
      </div>
    </div>
  )
}
