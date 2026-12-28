import type {
  AnnotationBulkUpdate,
  AnnotationExport,
  AnnotationReset,
  AnnotationUpdate,
  AppSettings,
  DeployResult,
  ExportResult,
  FilePage,
  GroupPage,
  OpenProjectResult,
  ProjectSummary,
  RowFilter,
  SaveResult,
  SearchResult,
  UnifyApplyResult,
  UnifyPreview,
  UnifyProfile,
  ValidationIssue
} from './types'
import type {
  ConfigReadResult,
  ConfigSaveResult,
  GameState,
  GameSwitchKind,
  ModImportResult,
  SampleReadResult,
  SoundApplyResult,
  SoundBankSummary,
  SoundEditRequest,
  SoundPackExportResult,
  SoundStageResult,
  SwitchWriteResult
} from './game'

export interface FileTextResult {
  name: string
  text: string
  originalText: string
  editable: boolean
  kind: string
}

export interface LangStudioApi {
  pickAndOpen(kind: 'folder' | 'zip'): Promise<OpenProjectResult | null>
  openPath(path: string): Promise<OpenProjectResult>
  getSummary(): Promise<ProjectSummary>
  getFilePage(file: string, offset: number, limit: number, filters?: RowFilter): Promise<FilePage>
  getGroupPage(offset: number, limit: number, filters?: RowFilter): Promise<GroupPage>
  search(query: string, limit?: number, file?: string): Promise<SearchResult>
  getIssues(file?: string): Promise<ValidationIssue[]>
  applyCellEdit(file: string, rowIndex: number, column: number, value: string): Promise<SaveResult>
  undo(): Promise<SaveResult>
  redo(): Promise<SaveResult>
  updateAnnotation(update: AnnotationUpdate): Promise<SaveResult>
  bulkUpdateAnnotations(update: AnnotationBulkUpdate): Promise<SaveResult>
  resetAnnotation(reset: AnnotationReset): Promise<SaveResult>
  exportAnnotations(): Promise<AnnotationExport>
  importAnnotations(data: AnnotationExport): Promise<SaveResult>
  exportAnnotationsToFile(): Promise<string | null>
  importAnnotationsFromFile(): Promise<SaveResult | null>
  getProfiles(): Promise<UnifyProfile[]>
  saveProfile(profile: UnifyProfile): Promise<{ project: ProjectSummary; profiles: UnifyProfile[] }>
  deleteProfile(id: string): Promise<{ project: ProjectSummary; profiles: UnifyProfile[] }>
  resetProfiles(): Promise<{ project: ProjectSummary; profiles: UnifyProfile[] }>
  previewUnify(profileId: string, options?: { selectedKeys?: string[]; filteredKeys?: string[] }): Promise<UnifyPreview>
  applyUnify(profileId: string, options?: { selectedKeys?: string[]; filteredKeys?: string[] }): Promise<{ result: UnifyApplyResult; project: ProjectSummary }>
  getFileText(name: string): Promise<FileTextResult>
  applyBlkEdit(text: string): Promise<SaveResult>
  exportZip(kind: 'full' | 'units'): Promise<ExportResult | null>
  deployToLang(): Promise<DeployResult | null>
  getSettings(): Promise<AppSettings>
  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings>
  gameGetState(): Promise<GameState>
  gamePickRoot(): Promise<GameState | null>
  gameSetRoot(path: string): Promise<GameState>
  gameSetSwitch(kind: GameSwitchKind, enabled: boolean): Promise<SwitchWriteResult>
  gameGetConfig(): Promise<ConfigReadResult>
  gameSaveConfig(text: string): Promise<ConfigSaveResult>
  soundReadSample(bank: string, fsbIndex: number, sampleIndex: number): Promise<SampleReadResult>
  soundInspectBank(bank: string): Promise<SoundBankSummary>
  soundApplySample(req: SoundEditRequest): Promise<SoundApplyResult>
  soundImportMod(kind?: 'zip' | 'folder'): Promise<ModImportResult | null>
  soundImportSingleBank(): Promise<ModImportResult | null>
  soundExportPack(): Promise<SoundPackExportResult | null>
  soundExportBank(bank: string): Promise<string | null>
  soundBeginStage(bank: string): Promise<SoundBankSummary>
  soundCommitStage(): Promise<SoundStageResult>
  soundDiscardStage(): Promise<GameState>
  soundRefresh(): Promise<GameState>
  pathForFile(file: File): string
}
