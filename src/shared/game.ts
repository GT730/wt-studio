export type GameSwitchKind = 'text' | 'sound'

export interface BlkSwitchState {
  present: boolean
  enabled: boolean
  valueRaw: string | null
  line: number | null
}

export interface GameState {
  root: string | null
  valid: boolean
  config: {
    path: string | null
    exists: boolean
    size: number
    sha256: string | null
    hasBom: boolean
    newline: string
    parseErrors: number
    flags: {
      testLocalization: BlkSwitchState
      enableMod: BlkSwitchState
      language: string | null
      hangarBlk: string | null
      fmodSoundEnable: boolean
    }
  }
  lang: {
    path: string | null
    exists: boolean
    csvCount: number
    ready: boolean
    message: string
  }
  sound: {
    path: string | null
    exists: boolean
    modPath: string | null
    modExists: boolean
    /** Legacy loose /overrides under sound/mod (scanned eagerly; small files only). */
    banks: SoundBankSummary[]
    /** Every game bank (sound/*.bank) plus any override, with effective source. */
    library: SoundLibraryEntry[]
    /** Managed complete mod folder: sound/mod/WTStudio. */
    managedPath: string | null
    managedReady: boolean
    requiredCount: number
    rootBankCount: number
    /** How many legacy loose files were merged into the managed overlay. */
    mergedLegacyCount: number
    /** Per-game-root scratch workspace: banks copied out before editing. */
    stageDir: string | null
    stagedBanks: string[]
    stagedDirtyBanks: string[]
    error?: string
  }
  backupsDir: string | null
}

export type BankKind = 'fsb5' | 'event' | 'empty' | 'unknown'

export interface SoundSampleSummary {
  index: number
  name: string
  codec: string
  codecName: string
  channels: number
  sampleRate: number
  sampleCount: number
  duration: number
  dataOffset: number
  dataLength: number
  slotLength: number
  editable: boolean
  readonlyReason?: string
}

export interface Fsb5Summary {
  index: number
  startOffset: number
  mode: number
  codecName: string
  samples: SoundSampleSummary[]
  editableSamples: number
}

export interface SoundBankSummary {
  name: string
  path: string
  size: number
  modifiedAt: string
  kind: BankKind
  fsb5: Fsb5Summary[]
  sampleCount: number
  editableCount: number
  error?: string
}

export interface SoundLibraryEntry {
  name: string
  /** File that will be read/edited for this bank right now (managed > loose > other mod dir > vanilla). */
  path: string
  rootPath: string | null
  size: number
  modifiedAt: string
  /** 'managed' wins over 'legacy' loose files, other mod subfolders, then vanilla. */
  origin: 'root' | 'legacy' | 'managed' | 'other'
}

export interface ConfigReadResult {
  path: string
  text: string
  bom: boolean
}

export interface ConfigSaveResult {
  state: GameState
  backupPath: string
}

export interface SwitchWriteResult {
  state: GameState
  changed: boolean
  backupPath: string | null
}

export interface SampleReadResult {
  bank: string
  name: string
  fsbIndex: number
  sample: SoundSampleSummary
  pcmBase64: string
}

export interface SoundEditRequest {
  bank: string
  fsbIndex: number
  sampleIndex: number
  /** Int16 little-endian PCM mono/stereo data, base64 encoded. */
  pcmBase64: string
  label?: string
}

export interface SoundApplyResult {
  state: GameState
  backupPath: string
  sample: SoundSampleSummary
  bytesChanged: number
}

export interface ModImportResult {
  state: GameState
  imported: string[]
  backups: string[]
  skipped: string[]
}

export interface SoundPackExportResult {
  targetPath: string
  files: string[]
  bytes: number
}

export interface SoundStageResult {
  state: GameState
  banks: string[]
  backups: string[]
}
