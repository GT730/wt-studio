import { promises as fs } from 'node:fs'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import type {
  ConfigReadResult,
  ConfigSaveResult,
  Fsb5Summary,
  GameState,
  GameSwitchKind,
  ModImportResult,
  SampleReadResult,
  SoundApplyResult,
  SoundBankSummary,
  SoundEditRequest,
  SoundLibraryEntry,
  SoundPackExportResult,
  SoundSampleSummary,
  SoundStageResult,
  SwitchWriteResult
} from '../shared/game'
import { decodeBlkValue, getBlkProperty, parseBlk, setBlkProperty, truthyBlk } from '../core/blk-cst'
import { decodeSampleToInt16, encodeSampleForSlot, findFsb5Instances, replaceSampleInBank, type Fsb5Document } from '../core/sound'
import { extractZipEntries, listZipEntries } from './zip-slim'
import { writeZip } from './zip-write'
import { decodeVorbisFsb, replaceEmbeddedFsb, replaceVorbisFsb } from './vorbis-helper'

interface GameSettings {
  root?: string
}

interface BankCacheEntry {
  stamp: string
  summary: SoundBankSummary
}

function sha256(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex')
}

function decodeText(buf: Buffer): { body: string; bom: boolean } {
  let body = buf.toString('utf8')
  let bom = false
  if (body.charCodeAt(0) === 0xfeff) { body = body.slice(1); bom = true }
  return { body, bom }
}

function emptySwitch(): GameState['config']['flags']['testLocalization'] {
  return { present: false, enabled: false, valueRaw: null, line: null }
}

function isBankHeader(buf: Buffer): boolean {
  return buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'FEV '
}

const SOUND_EXTS = /\.(bank)$/i
const MANAGED_MOD_NAME = 'WTStudio'
/** Current 2.59 client gate: these 47 banks must all exist in a mod folder or the whole mod is disabled. */
const REQUIRED_BANK_PREFIXES = ['masterbank', 'aircraft_', 'tanks_', 'ships_']

function isRequiredBankName(name: string): boolean {
  return REQUIRED_BANK_PREFIXES.some((p) => name.startsWith(p))
}

function listBankNamesSync(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isFile() && SOUND_EXTS.test(e.name))
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b))
  } catch {
    return []
  }
}

function listSubdirsSync(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort((a, b) => a.localeCompare(b))
  } catch {
    return []
  }
}

function isGameRoot(dir: string): boolean {
  try {
    return existsSync(path.join(dir, 'config.blk')) && existsSync(path.join(dir, 'sound'))
  } catch {
    return false
  }
}

/**
 * Best-effort zero-config game detection. The explicit selection made in WT Studio is
 * always persisted in game-settings.json; this scan only fills the gap on a first run.
 */
function autoDetectGameRoot(): string | null {
  const candidates: string[] = []
  const add = (p?: string | null): void => {
    if (p && !candidates.some((c) => c.toLowerCase() === p.toLowerCase())) candidates.push(p)
  }
  add(process.env.WT_GAME_DIR ? path.resolve(process.env.WT_GAME_DIR) : null)
  add(process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'WarThunder') : null)
  for (const drive of ['C:', 'D:', 'E:', 'F:', 'G:', 'H:']) {
    for (const rel of [
      'SteamLibrary\\steamapps\\common\\War Thunder',
      'Steam\\steamapps\\common\\War Thunder',
      'Games\\War Thunder',
      'War Thunder',
      'Program Files (x86)\\Steam\\steamapps\\common\\War Thunder',
      'Program Files\\Steam\\steamapps\\common\\War Thunder'
    ]) add(path.join(drive + '\\', rel))
  }
  for (const pf of [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.ProgramW6432, 'C:\\Program Files (x86)', 'C:\\Program Files']) {
    if (!pf) continue
    const steam = path.join(pf, 'Steam')
    for (const vdf of [path.join(steam, 'steamapps', 'libraryfolders.vdf'), path.join(steam, 'config', 'libraryfolders.vdf')]) {
      try {
        if (!existsSync(vdf)) continue
        const text = readFileSync(vdf, 'utf8')
        for (const m of text.matchAll(/"path"\s+"([^"]+)"/g)) {
          const lib = m[1].replace(/\\\\/g, '\\')
          add(path.join(lib, 'steamapps', 'common', 'War Thunder'))
        }
      } catch {
        // ignore a malformed Steam config and try the next location
      }
    }
  }
  return candidates.find(isGameRoot) ?? null
}

export class GameService {
  private settingsPath: string
  private settings: GameSettings = {}
  private root: string | null = null
  private bankCache = new Map<string, BankCacheEntry>()
  private vorbisHelperPath: string

  constructor(private userDataDir: string, helperPath?: string) {
    this.settingsPath = path.join(userDataDir, 'game-settings.json')
    this.vorbisHelperPath = helperPath ?? path.resolve(process.cwd(), 'resources', 'fsb5-vorbis', 'wtstudio-fsb5-vorbis.exe')
    try {
      mkdirSync(userDataDir, { recursive: true })
      if (existsSync(this.settingsPath)) {
        const parsed = JSON.parse(readFileSync(this.settingsPath, 'utf8')) as GameSettings
        if (parsed.root && typeof parsed.root === 'string') this.root = parsed.root
      }
    } catch {
      // use defaults
    }
    try {
      if (!this.root || !isGameRoot(this.root)) {
        const detected = autoDetectGameRoot()
        if (detected) {
          this.root = detected
          this.saveSettings()
        }
      }
    } catch {
      // detection is best-effort; the user can still pick the folder manually
    }
  }

  private saveSettings(): void {
    try {
      mkdirSync(path.dirname(this.settingsPath), { recursive: true })
      writeFileSync(this.settingsPath, JSON.stringify({ root: this.root } as GameSettings, null, 2), 'utf8')
    } catch {
      // best effort
    }
  }

  private rootKey(): string {
    return sha256((this.root ?? '').toLowerCase()).slice(0, 12)
  }

  private backupsRoot(): string {
    return path.join(this.userDataDir, 'backups', this.rootKey())
  }

  /** Scratch copy of a bank. Edits are non-destructive until commitStaged(). */
  private stageDir(): string {
    return path.join(this.userDataDir, 'audio-workspace', this.rootKey())
  }

  private stageBanksDir(): string {
    return path.join(this.stageDir(), 'banks')
  }

  private readDirtyMarkers(): string[] {
    try {
      const dir = path.join(this.stageDir(), 'dirty')
      return readdirSync(dir).filter((n) => n.endsWith('.dirty')).map((n) => n.slice(0, -6)).filter((n) => SOUND_EXTS.test(n)).sort()
    } catch { return [] }
  }

  private async markStageDirty(name: string): Promise<void> {
    const dir = path.join(this.stageDir(), 'dirty')
    mkdirSync(dir, { recursive: true })
    await fs.writeFile(path.join(dir, `${name}.dirty`), '')
  }

  private async clearStageDirty(name?: string): Promise<void> {
    const dir = path.join(this.stageDir(), 'dirty')
    if (name) await fs.rm(path.join(dir, `${name}.dirty`), { force: true }).catch(() => undefined)
    else await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }

  private async sourceBankPath(bank: string): Promise<string> {
    // effectiveBankPath() resolves game/mod sources; staging is handled by stageBank().
    return this.effectiveBankPath(bank)
  }

  private async stageBankIfNeeded(name: string, copyFrom?: string): Promise<string> {
    const stagePath = path.join(this.stageBanksDir(), name)
    if (!existsSync(stagePath)) {
      mkdirSync(this.stageBanksDir(), { recursive: true })
      const source = copyFrom ?? await this.effectiveBankPath(name)
      await fs.copyFile(source, stagePath)
    }
    return stagePath
  }

  /** Copy a bank's audio out into the app-local scratch workspace and inspect it. */
  async beginStage(bankName: string): Promise<SoundBankSummary> {
    const p = await this.stageBankIfNeeded(bankName)
    return this.summarizeBank(path.dirname(p), path.basename(p))
  }

  async setRoot(rootPath: string): Promise<GameState> {
    const abs = path.resolve(rootPath)
    this.root = abs
    this.saveSettings()
    this.bankCache.clear()
    return this.getState()
  }

  async getState(): Promise<GameState> {
    if (!this.root || !isGameRoot(this.root)) {
      const detected = autoDetectGameRoot()
      if (detected) { this.root = detected; this.saveSettings() }
    }
    const root = this.root
    const configPath = root ? path.join(root, 'config.blk') : null
    const soundPath = root ? path.join(root, 'sound') : null
    const modPath = soundPath ? path.join(soundPath, 'mod') : null
    const langPath = root ? path.join(root, 'lang') : null
    const result: GameState = {
      root,
      valid: false,
      config: {
        path: configPath,
        exists: false,
        size: 0,
        sha256: null,
        hasBom: false,
        newline: '\r\n',
        parseErrors: 0,
        flags: { testLocalization: emptySwitch(), enableMod: emptySwitch(), language: null, hangarBlk: null, fmodSoundEnable: false }
      },
      lang: { path: langPath, exists: false, csvCount: 0, ready: false, message: '尚未选择游戏根目录' },
      sound: { path: soundPath, exists: false, modPath, modExists: false, banks: [], library: [], managedPath: modPath ? path.join(modPath, MANAGED_MOD_NAME) : null, managedReady: false, requiredCount: 0, rootBankCount: 0, mergedLegacyCount: 0, stageDir: root ? this.stageDir() : null, stagedBanks: [], stagedDirtyBanks: [] },
      backupsDir: root ? this.backupsRoot() : null
    }
    if (!root) return result
    if (!existsSync(root)) return result

    if (configPath && existsSync(configPath)) {
      result.valid = true
      try {
        const raw = await fs.readFile(configPath)
        const { body, bom } = decodeText(raw)
        const doc = parseBlk(body)
        const tl = getBlkProperty(doc, 'debug', 'testLocalization')
        const em = getBlkProperty(doc, 'sound', 'enable_mod')
        const lang = getBlkProperty(doc, '', 'language')
        const hangar = getBlkProperty(doc, '', 'hangarBlk')
        const fmod = getBlkProperty(doc, 'sound', 'fmod_sound_enable')
        result.config = {
          path: configPath,
          exists: true,
          size: raw.length,
          sha256: sha256(raw),
          hasBom: bom,
          newline: doc.newline,
          parseErrors: doc.errors.length,
          flags: {
            testLocalization: tl
              ? { present: true, enabled: truthyBlk(decodeBlkValue(tl)), valueRaw: tl.valueRaw, line: tl.line }
              : { present: false, enabled: false, valueRaw: null, line: null },
            enableMod: em
              ? { present: true, enabled: truthyBlk(decodeBlkValue(em)), valueRaw: em.valueRaw, line: em.line }
              : { present: false, enabled: false, valueRaw: null, line: null },
            language: lang ? decodeBlkValue(lang) : null,
            hangarBlk: hangar ? decodeBlkValue(hangar) : null,
            fmodSoundEnable: fmod ? truthyBlk(decodeBlkValue(fmod)) : false
          }
        }
      } catch (e) {
        result.config.parseErrors = 1
      }
    }

    if (langPath && existsSync(langPath)) {
      try {
        const entries = await fs.readdir(langPath, { withFileTypes: true })
        const csvCount = entries.filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.csv')).length
        result.lang = { path: langPath, exists: true, csvCount, ready: csvCount > 0, message: csvCount > 0 ? 'lang 文件夹已就绪' : 'lang 文件夹存在，但没有 CSV' }
      } catch {
        result.lang = { path: langPath, exists: true, csvCount: 0, ready: false, message: '无法读取 lang 文件夹' }
      }
    }

    if (soundPath && existsSync(soundPath)) {
      result.sound.exists = true
      if (modPath && existsSync(modPath)) {
        result.sound.modExists = true
        try {
          result.sound.banks = await this.scanBanks(modPath)
        } catch (e) {
          result.sound.error = e instanceof Error ? e.message : String(e)
        }
      }
      try {
        result.sound.library = await this.buildSoundLibrary()
        const rootNames = listBankNamesSync(soundPath)
        const required = rootNames.filter(isRequiredBankName)
        const managedPath = modPath ? path.join(modPath, MANAGED_MOD_NAME) : null
        const managedNames = managedPath ? listBankNamesSync(managedPath) : []
        const looseNames = modPath ? listBankNamesSync(modPath) : []
        result.sound.managedPath = managedPath
        result.sound.requiredCount = required.length
        result.sound.rootBankCount = rootNames.length
        result.sound.managedReady = !!managedPath && required.length > 0 && required.every((n) => managedNames.includes(n))
        result.sound.mergedLegacyCount = looseNames.filter((n) => managedNames.includes(n)).length
        result.sound.stageDir = this.stageDir()
        result.sound.stagedBanks = listBankNamesSync(this.stageBanksDir())
        result.sound.stagedDirtyBanks = this.readDirtyMarkers()
      } catch (e) {
        result.sound.error = e instanceof Error ? e.message : String(e)
      }
    }
    return result
  }

  private async buildSoundLibrary(): Promise<SoundLibraryEntry[]> {
    const root = this.requireRoot()
    const soundDir = path.join(root, 'sound')
    const modDir = path.join(soundDir, 'mod')
    const rootNames = listBankNamesSync(soundDir)
    const looseNames = listBankNamesSync(modDir)
    const managedDir = path.join(modDir, MANAGED_MOD_NAME)
    const managedNames = new Set(listBankNamesSync(managedDir))
    const otherMap = new Map<string, string>()
    for (const sub of listSubdirsSync(modDir)) {
      if (sub === MANAGED_MOD_NAME) continue
      const dir = path.join(modDir, sub)
      for (const name of listBankNamesSync(dir)) if (!otherMap.has(name)) otherMap.set(name, path.join(dir, name))
    }
    const names = new Set<string>([...rootNames, ...looseNames, ...managedNames, ...otherMap.keys()])
    const out: SoundLibraryEntry[] = []
    for (const name of [...names].sort((a, b) => a.localeCompare(b))) {
      const rootPath = rootNames.includes(name) ? path.join(soundDir, name) : null
      let chosen: string
      let origin: SoundLibraryEntry['origin']
      if (managedNames.has(name)) { chosen = path.join(managedDir, name); origin = 'managed' }
      else if (looseNames.includes(name)) { chosen = path.join(modDir, name); origin = 'legacy' }
      else if (otherMap.has(name)) { chosen = otherMap.get(name)!; origin = 'other' }
      else { chosen = rootPath!; origin = 'root' }
      try {
        const stat = await fs.stat(chosen)
        out.push({ name, path: chosen, rootPath, size: stat.size, modifiedAt: stat.mtime.toISOString(), origin })
      } catch {
        // a file disappeared during the scan; skip it
      }
    }
    return out
  }

  private async scanBanks(modPath: string): Promise<SoundBankSummary[]> {
    const entries = await fs.readdir(modPath, { withFileTypes: true })
    const names = entries.filter((e) => e.isFile() && SOUND_EXTS.test(e.name)).map((e) => e.name).sort((a, b) => a.localeCompare(b))
    const out: SoundBankSummary[] = []
    for (const name of names) out.push(await this.summarizeBank(modPath, name))
    return out
  }

  private async summarizeBank(modPath: string, name: string): Promise<SoundBankSummary> {
    const full = path.join(modPath, name)
    let stat
    try {
      stat = await fs.stat(full)
      const stamp = `${stat.mtimeMs}:${stat.size}`
      const cached = this.bankCache.get(full)
      if (cached && cached.stamp === stamp) return cached.summary
      const buf = Buffer.from(await fs.readFile(full))
      const modifiedAt = stat.mtime.toISOString()
      let summary: SoundBankSummary = { name, path: full, size: buf.length, modifiedAt, kind: 'unknown', fsb5: [], sampleCount: 0, editableCount: 0 }
      if (buf.length === 0) {
        summary = { ...summary, kind: 'empty' }
      } else if (!isBankHeader(buf)) {
        summary = { ...summary, kind: 'unknown', error: '不是 FMOD RIFF/FEV bank' }
      } else {
        let fsbDocs: Fsb5Document[] = []
        let fsbError: string | null = null
        try { fsbDocs = findFsb5Instances(buf) } catch (e) { fsbError = e instanceof Error ? e.message : String(e) }
        const fsb5: Fsb5Summary[] = fsbDocs.map((d, idx) => ({
          index: idx,
          startOffset: d.start,
          mode: d.mode,
          codecName: d.codec,
          editableSamples: d.samples.filter((s) => this.sampleIsEditable(s)).length,
          samples: d.samples.map((s) => this.sampleSummary(s))
        }))
        summary = {
          ...summary,
          kind: fsb5.length > 0 ? 'fsb5' : 'event',
          fsb5,
          sampleCount: fsb5.reduce((n, f) => n + f.samples.length, 0),
          editableCount: fsb5.reduce((n, f) => n + f.editableSamples, 0),
          error: fsbError ?? undefined
        }
      }
      this.bankCache.set(full, { stamp, summary })
      return summary
    } catch (e) {
      return { name, path: full, size: stat?.size ?? 0, modifiedAt: stat?.mtime.toISOString() ?? '', kind: 'unknown', fsb5: [], sampleCount: 0, editableCount: 0, error: e instanceof Error ? e.message : String(e) }
    }
  }

  private sampleSummary(s: Fsb5Document['samples'][number]): SoundSampleSummary {
    const editable = this.sampleIsEditable(s)
    return {
      index: s.index,
      name: s.hasName ? s.name : `#${s.index}`,
      codec: s.codec,
      codecName: s.codec,
      channels: s.channels,
      sampleRate: s.frequency,
      sampleCount: s.sampleCount,
      duration: s.frequency > 0 ? s.sampleCount / s.frequency : 0,
      dataOffset: s.dataOffsetBytes,
      dataLength: s.dataLength,
      slotLength: s.dataLength,
      editable,
      readonlyReason: editable ? undefined : (s.mode === 15 ? 'Vorbis 解码器不可用' : (s.readonlyReason ?? '只读'))
    }
  }

  private hasVorbisHelper(): boolean {
    try { return existsSync(this.vorbisHelperPath) } catch { return false }
  }

  private sampleIsEditable(s: { mode: number; editable: boolean }): boolean {
    return s.editable || (s.mode === 15 && this.hasVorbisHelper())
  }

  private helperWorkDir(): string {
    return process.env.WTSTUDIO_VORBIS_TMP || path.join(this.userDataDir, 'audio-workspace', 'tmp')
  }

  private requireRoot(): string {
    if (!this.root || !existsSync(this.root)) throw new Error('请先选择有效的 War Thunder 游戏目录')
    return this.root
  }

  private configPath(): string {
    return path.join(this.requireRoot(), 'config.blk')
  }

  private requireConfig(): string {
    const p = this.configPath()
    if (!existsSync(p)) throw new Error('游戏根目录下没有 config.blk')
    return p
  }

  private async backupFile(filePath: string): Promise<string> {
    if (!existsSync(filePath)) throw new Error(`备份失败，文件不存在：${filePath}`)
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const dir = path.join(this.backupsRoot(), stamp)
    mkdirSync(dir, { recursive: true })
    const dest = path.join(dir, path.basename(filePath))
    await fs.copyFile(filePath, dest)
    return dest
  }

  private async atomicWrite(filePath: string, data: Buffer): Promise<void> {
    const tmp = `${filePath}.wtstudio-tmp-${randomBytes(4).toString('hex')}`
    try {
      await fs.writeFile(tmp, data)
      await fs.rename(tmp, filePath)
    } catch (e) {
      await fs.rm(tmp, { force: true }).catch(() => undefined)
      throw e
    }
  }

  async getConfig(): Promise<ConfigReadResult> {
    const p = this.requireConfig()
    const { body, bom } = decodeText(await fs.readFile(p))
    return { path: p, text: body, bom }
  }

  async saveConfig(text: string): Promise<ConfigSaveResult> {
    const p = this.requireConfig()
    const raw = await fs.readFile(p)
    const { body, bom } = decodeText(raw)
    const doc = parseBlk(text)
    if (doc.errors.length) throw new Error(`config.blk 语法错误（第 ${doc.errors[0].line} 行）：${doc.errors[0].message}`)
    if (text === body) return { state: await this.getState(), backupPath: '' }
    const backupPath = await this.backupFile(p)
    await this.atomicWrite(p, Buffer.from((bom ? '\ufeff' : '') + text, 'utf8'))
    this.bankCache.clear()
    return { state: await this.getState(), backupPath }
  }

  async setSwitch(kind: GameSwitchKind, enabled: boolean): Promise<SwitchWriteResult> {
    const p = this.requireConfig()
    const raw = await fs.readFile(p)
    const { body, bom } = decodeText(raw)
    const doc = parseBlk(body)
    if (doc.errors.length) throw new Error(`config.blk 第 ${doc.errors[0].line} 行有语法错误：${doc.errors[0].message}`)
    const block = kind === 'text' ? 'debug' : 'sound'
    const prop = kind === 'text' ? 'testLocalization' : 'enable_mod'
    const current = getBlkProperty(doc, block, prop)
    const currentEnabled = current ? truthyBlk(decodeBlkValue(current)) : false
    if (current && currentEnabled === enabled) return { state: await this.getState(), changed: false, backupPath: null }
    let next: string
    try { next = setBlkProperty(body, block, prop, 'b', enabled ? 'yes' : 'no').text } catch (e) { throw new Error(e instanceof Error ? e.message : String(e)) }
    const checked = parseBlk(next)
    if (checked.errors.length) throw new Error(`生成的 config.blk 语法错误：${checked.errors[0].message}`)
    const backupPath = await this.backupFile(p)
    await this.atomicWrite(p, Buffer.from((bom ? '\ufeff' : '') + next, 'utf8'))
    return { state: await this.getState(), changed: true, backupPath }
  }

  private async effectiveBankPath(bank: string): Promise<string> {
    const root = this.requireRoot()
    const soundDir = path.join(root, 'sound')
    const modDir = path.join(soundDir, 'mod')
    const base = path.basename(bank)
    if (base !== bank || !SOUND_EXTS.test(base)) throw new Error('非法的 bank 文件名')
    const managedFile = path.join(modDir, MANAGED_MOD_NAME, base)
    if (existsSync(managedFile)) return managedFile
    const looseFile = path.join(modDir, base)
    if (existsSync(looseFile)) return looseFile
    for (const sub of listSubdirsSync(modDir)) {
      if (sub === MANAGED_MOD_NAME) continue
      const p = path.join(modDir, sub, base)
      if (existsSync(p)) return p
    }
    const rootFile = path.join(soundDir, base)
    if (existsSync(rootFile)) return rootFile
    throw new Error(`找不到音效 bank：${base}`)
  }

  private async linkOrCopy(src: string, dst: string): Promise<void> {
    try { await fs.link(src, dst) } catch { await fs.copyFile(src, dst) }
  }

  /**
   * Create the managed complete mod folder required by current clients:
   *   sound/mod/WTStudio/ -> all required root banks, overlaid with existing loose
   *   sound/mod/*.bank and other mod folders.
   * Required banks are NTFS hard links to the vanilla files until overwritten (no extra
   * 900 MB copy), so the game sees a complete 47-bank mod while vanilla stays untouched.
   */
  private async ensureManagedBase(): Promise<string> {
    const root = this.requireRoot()
    const soundDir = path.join(root, 'sound')
    const modDir = path.join(soundDir, 'mod')
    const managedDir = path.join(modDir, MANAGED_MOD_NAME)
    mkdirSync(managedDir, { recursive: true })
    // Existing loose/legacy mods win over vanilla; the managed folder wins over all.
    const overlay = new Map<string, string>()
    for (const sub of listSubdirsSync(modDir)) {
      if (sub === MANAGED_MOD_NAME) continue
      const dir = path.join(modDir, sub)
      for (const n of listBankNamesSync(dir)) if (!overlay.has(n)) overlay.set(n, path.join(dir, n))
    }
    for (const n of listBankNamesSync(modDir)) overlay.set(n, path.join(modDir, n))
    for (const [n, src] of overlay) {
      const dst = path.join(managedDir, n)
      if (!existsSync(dst)) await this.linkOrCopy(src, dst)
    }
    const rootNames = listBankNamesSync(soundDir)
    for (const n of rootNames.filter(isRequiredBankName)) {
      const dst = path.join(managedDir, n)
      if (!existsSync(dst)) await this.linkOrCopy(path.join(soundDir, n), dst)
    }
    this.bankCache.clear()
    return managedDir
  }

  /** Lazy inspection of any bank in the effective game library (vanilla or override). */
  async inspectBank(bankName: string): Promise<SoundBankSummary> {
    const p = await this.bankReadPath(bankName)
    return this.summarizeBank(path.dirname(p), path.basename(p))
  }

  private async bankReadPath(bankName: string): Promise<string> {
    const staged = path.join(this.stageBanksDir(), bankName)
    if (existsSync(staged)) return staged
    return this.effectiveBankPath(bankName)
  }

  async readSample(bankName: string, fsbIndex: number, sampleIndex: number): Promise<SampleReadResult> {
    const p = await this.bankReadPath(bankName)
    const buf = Buffer.from(await fs.readFile(p))
    const fsbs = findFsb5Instances(buf)
    const fsb = fsbs[fsbIndex]
    if (!fsb) throw new Error('FSB5 实例不存在')
    const sample = fsb.samples[sampleIndex]
    if (!sample) throw new Error('样本不存在')
    const summary = this.sampleSummary(sample)
    if (!summary.editable) throw new Error(summary.readonlyReason ?? '该样本只读，无法编辑')
    const pcm = sample.mode === 15
      ? await decodeVorbisFsb(this.vorbisHelperPath, Buffer.from(buf.subarray(fsb.start, fsb.start + fsb.length)), sample.index, sample.sampleCount, sample.channels, this.helperWorkDir())
      : decodeSampleToInt16(buf, sample)
    return {
      bank: bankName,
      name: bankName,
      fsbIndex,
      sample: summary,
      pcmBase64: Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength).toString('base64')
    }
  }

  async applySample(req: SoundEditRequest): Promise<SoundApplyResult> {
    const sourcePath = await this.bankReadPath(req.bank)
    const bank = Buffer.from(await fs.readFile(sourcePath))
    const fsbs = findFsb5Instances(bank)
    const fsb = fsbs[req.fsbIndex]
    if (!fsb) throw new Error('FSB5 实例不存在')
    const sample = fsb.samples[req.sampleIndex]
    if (!sample) throw new Error('样本不存在')
    const summary = this.sampleSummary(sample)
    if (!summary.editable) throw new Error(summary.readonlyReason ?? '该样本只读，无法编辑')
    const pcmBuf = Buffer.from(req.pcmBase64, 'base64')
    if (pcmBuf.byteLength % 2 !== 0) throw new Error('PCM 数据长度不是 2 的倍数')
    const ab = new ArrayBuffer(pcmBuf.byteLength)
    new Uint8Array(ab).set(pcmBuf)
    const pcm = new Int16Array(ab)
    if (pcm.length > sample.sampleCount * sample.channels) throw new Error(`PCM 长度 ${pcm.length} 超过样本 ${sample.sampleCount} × ${sample.channels} 声道`)
    let next: Uint8Array
    let bytesChanged: number
    if (sample.mode === 15) {
      if (!this.hasVorbisHelper()) throw new Error('Vorbis 编解码 helper 不可用')
      const newFsb = await replaceVorbisFsb(
        this.vorbisHelperPath,
        Buffer.from(bank.subarray(fsb.start, fsb.start + fsb.length)),
        sample.index, pcm, sample.frequency, sample.channels, sample.sampleCount,
        this.helperWorkDir()
      )
      next = replaceEmbeddedFsb(bank, fsb.start, fsb.length, newFsb)
      bytesChanged = newFsb.length
    } else {
      const slot = encodeSampleForSlot(bank, fsb, sample, pcm)
      next = replaceSampleInBank(bank, fsb.start, sample.index, slot)
      if (next.length !== bank.length) throw new Error('重建后的 bank 长度异常，已中止写入')
      bytesChanged = slot.length
    }
    // Edits go to the app-local scratch copy only. Nothing in the game directory
    // changes until the user commits the draft ("应用到游戏").
    const stagePath = await this.stageBankIfNeeded(req.bank, sourcePath)
    const backupPath = await this.backupFile(stagePath)
    await this.atomicWrite(stagePath, Buffer.from(next))
    await this.markStageDirty(req.bank)
    this.bankCache.delete(stagePath)
    this.bankCache.delete(sourcePath)
    const newSummary = await this.summarizeBank(path.dirname(stagePath), req.bank)
    const newFsb = newSummary.fsb5[req.fsbIndex]
    const newSample = newFsb?.samples.find((s) => s.index === req.sampleIndex) ?? summary
    return { state: await this.getState(), backupPath, sample: newSample, bytesChanged }
  }

  /**
   * Import a mod pack / single bank into the managed complete overlay. Existing vanilla
   * banks are used to fill the required set; loose legacy mods are carried over too.
   */
  async importModFromPath(sourcePath: string): Promise<ModImportResult> {
    this.requireRoot()
    const stat = await fs.stat(sourcePath)
    const imported: string[] = []
    const backups: string[] = []
    const skipped: string[] = []
    let selected: Array<{ name: string; data: Buffer }> = []

    if (stat.isDirectory()) {
      const candidates = [
        path.join(sourcePath, 'sound', 'mod', MANAGED_MOD_NAME),
        path.join(sourcePath, 'sound', 'mod'),
        path.join(sourcePath, MANAGED_MOD_NAME),
        path.join(sourcePath, 'mod', MANAGED_MOD_NAME),
        path.join(sourcePath, 'mod'),
        sourcePath
      ]
      let sourceDir: string | null = null
      for (const c of candidates) {
        if (existsSync(c) && (await fs.stat(c)).isDirectory()) {
          const names = (await fs.readdir(c)).filter((n) => SOUND_EXTS.test(n))
          if (names.length > 0) { sourceDir = c; break }
        }
      }
      if (!sourceDir) throw new Error('没有找到 sound/mod 或 .bank 文件')
      for (const n of (await fs.readdir(sourceDir)).sort()) {
        if (!SOUND_EXTS.test(n)) continue
        selected.push({ name: path.basename(n), data: await fs.readFile(path.join(sourceDir, n)) })
      }
    } else if (sourcePath.toLowerCase().endsWith('.zip')) {
      const entries = await listZipEntries(sourcePath)
      const files = entries.filter((e) => !e.isDirectory && SOUND_EXTS.test(e.name))
      let pool = files.filter((e) => /(^|\/)sound\/mod\/.+\.bank$/i.test(e.name))
      if (!pool.length) pool = files.filter((e) => /(^|\/)mod\/.+\.bank$/i.test(e.name))
      if (!pool.length) pool = files.filter((e) => !e.name.includes('/'))
      if (!pool.length) pool = files.filter((e) => /^sound\/[^/]+\.bank$/i.test(e.name))
      if (!pool.length) throw new Error('ZIP 里没有 sound/mod 或 sound/*.bank 文件')
      const extracted = await extractZipEntries(sourcePath, pool)
      selected = extracted.map((e) => ({ name: path.basename(e.entry.name), data: e.data }))
    } else if (SOUND_EXTS.test(sourcePath)) {
      selected = [{ name: path.basename(sourcePath), data: await fs.readFile(sourcePath) }]
    } else {
      throw new Error('请选择包含 sound/mod 的文件夹、音效 zip 或 .bank 文件')
    }

    const managedDir = await this.ensureManagedBase()
    for (const item of selected) {
      if (!isBankHeader(item.data)) { skipped.push(item.name); continue }
      const dest = path.join(managedDir, item.name)
      if (existsSync(dest)) backups.push(await this.backupFile(dest))
      await this.atomicWrite(dest, item.data)
      this.bankCache.delete(dest)
      await fs.rm(path.join(this.stageBanksDir(), item.name), { force: true }).catch(() => undefined)
      await this.clearStageDirty(item.name)
      imported.push(item.name)
    }
    if (imported.length > 0) {
      const switched = await this.setSwitch('sound', true)
      return { state: switched.state, imported, backups, skipped }
    }
    return { state: await this.getState(), imported, backups, skipped }
  }

  /** Commit all scratch bank copies into sound/mod/WTStudio and enable the sound mod. */
  async commitStaged(): Promise<SoundStageResult> {
    this.requireRoot()
    const names = listBankNamesSync(this.stageBanksDir())
    if (!names.length) return { state: await this.getState(), banks: [], backups: [] }
    const managedDir = await this.ensureManagedBase()
    const backups: string[] = []
    const banks: string[] = []
    for (const name of names) {
      const src = path.join(this.stageBanksDir(), name)
      const dst = path.join(managedDir, name)
      if (existsSync(dst)) backups.push(await this.backupFile(dst))
      await this.atomicWrite(dst, await fs.readFile(src))
      this.bankCache.delete(dst); this.bankCache.delete(src)
      banks.push(name)
    }
    await fs.rm(this.stageBanksDir(), { recursive: true, force: true }).catch(() => undefined)
    await this.clearStageDirty()
    const switched = await this.setSwitch('sound', true)
    return { state: switched.state, banks, backups }
  }

  /** Throw away all local scratch copies; game/mod files are untouched. */
  async discardStaged(): Promise<GameState> {
    await fs.rm(this.stageBanksDir(), { recursive: true, force: true }).catch(() => undefined)
    await this.clearStageDirty()
    this.bankCache.clear()
    return this.getState()
  }

  /** Save the effective (edited/override) bank for external editing or sharing. */
  async exportBank(bank: string, targetPath: string): Promise<string> {
    const src = await this.bankReadPath(bank)
    await fs.copyFile(src, targetPath)
    return targetPath
  }

  /**
   * Export a portable WT Studio sound pack. Only banks that really differ from the
   * vanilla sound/ directory are included (edits, imports, legacy loose overrides).
   * A complete required set is rebuilt automatically when the pack is imported.
   */
  async exportSoundPack(targetPath: string): Promise<SoundPackExportResult> {
    const root = this.requireRoot()
    // The editor works on scratch copies; exporting a pack also commits them so the
    // ZIP contains the edits the user is looking at.
    if (listBankNamesSync(this.stageBanksDir()).length > 0) await this.commitStaged()
    const soundDir = path.join(root, 'sound')
    const managedDir = path.join(soundDir, 'mod', MANAGED_MOD_NAME)
    if (!existsSync(managedDir)) throw new Error('还没有可导出的音效包：请先在音效工作台编辑或导入 bank')
    const overrides: Array<{ name: string; file: string; size: number; mtime: Date }> = []
    for (const name of listBankNamesSync(managedDir)) {
      const managedFile = path.join(managedDir, name)
      const rootFile = path.join(soundDir, name)
      let differs = !existsSync(rootFile)
      if (!differs) {
        const a = await fs.stat(managedFile)
        const b = await fs.stat(rootFile)
        if (a.size !== b.size) differs = true
        else if (!(a.ino && b.ino && a.ino === b.ino)) {
          differs = sha256(await fs.readFile(managedFile)) !== sha256(await fs.readFile(rootFile))
        }
      }
      if (differs) {
        const stat = await fs.stat(managedFile)
        overrides.push({ name, file: managedFile, size: stat.size, mtime: stat.mtime })
      }
    }
    if (!overrides.length) throw new Error('当前没有已修改或导入的音频 bank；请先编辑/导入后再导出音效包')
    const manifest = {
      format: 'wtstudio-soundpack',
      version: 1,
      createdAt: new Date().toISOString(),
      overlay: `sound/mod/${MANAGED_MOD_NAME}`,
      note: 'Import via WT Studio Sound Workbench. Only override banks are stored; the complete 47-bank required set is rebuilt on import.',
      banks: overrides.map((o) => ({ name: o.name, size: o.size }))
    }
    const entries = [
      { name: 'wtstudio-soundpack.json', data: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8') },
      ...overrides.map((o) => ({ name: `sound/mod/${MANAGED_MOD_NAME}/${o.name}`, sourcePath: o.file, modifiedAt: o.mtime }))
    ]
    const bytes = overrides.reduce((n, o) => n + o.size, 0)
    await writeZip(targetPath, entries)
    return { targetPath, files: overrides.map((o) => o.name), bytes }
  }

  listBackups(): Array<{ path: string; name: string; time: string }> {
    const dir = this.backupsRoot()
    if (!existsSync(dir)) return []
    const out: Array<{ path: string; name: string; time: string }> = []
    for (const stamp of (() => { try { return readdirSync(dir) } catch { return [] } })()) {
      const d = path.join(dir, stamp)
      let entries: string[] = []
      try { entries = readdirSync(d) } catch { continue }
      for (const name of entries) out.push({ path: path.join(d, name), name, time: stamp })
    }
    return out.sort((a, b) => b.time.localeCompare(a.time))
  }
}
