import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron'
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { cpSync, existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { ProjectService } from './project-service'
import { GameService } from './game-service'
import type { AnnotationExport, AppSettings, UnifyProfile } from '../shared/types'

let service: ProjectService
let gameService: GameService
let mainWindow: BrowserWindow | null = null

app.setName('WT Studio')
// Keep userData under the product name even when launched from an unpackaged
// build, so dev and release share the same workspace conventions.
try {
  if (process.env.WT_LANG_STUDIO_USER_DATA) {
    app.setPath('userData', path.resolve(process.env.WT_LANG_STUDIO_USER_DATA))
  } else {
    app.setPath('userData', path.join(app.getPath('appData'), 'WT Studio'))
  }
} catch {
  // ignore path setup failures
}

function resourceDir(): string {
  return path.join(__dirname, '../../resources')
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#0B0F14',
    show: false,
    title: 'WT Studio',
    icon: path.join(resourceDir(), 'icons', 'app.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#0B0F14',
      symbolColor: '#E6EDF3',
      height: 40
    },
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  mainWindow.setMenuBarVisibility(false)
  mainWindow.once('ready-to-show', () => mainWindow?.show())

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://') && !url.startsWith('http://localhost')) event.preventDefault()
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    void mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

function dialogWindow(event: Electron.IpcMainInvokeEvent): BrowserWindow | undefined {
  return BrowserWindow.fromWebContents(event.sender) ?? mainWindow ?? undefined
}

async function adoptGameRootFromLangPath(sourcePath: string): Promise<void> {
  try {
    if (!sourcePath || sourcePath.toLowerCase().endsWith('.zip')) return
    if (path.basename(sourcePath).toLowerCase() !== 'lang') return
    const root = path.dirname(sourcePath)
    if (existsSync(path.join(root, 'config.blk')) && existsSync(path.join(root, 'sound'))) {
      await gameService.setRoot(root)
    }
  } catch {
    // detecting the game root from a lang folder is optional
  }
}

function registerIpc(): void {
  ipcMain.handle('project:pickAndOpen', async (event, kind: 'folder' | 'zip') => {
    const win = dialogWindow(event)
    const result = await dialog.showOpenDialog(win!, {
      title: kind === 'folder' ? '选择 War Thunder lang 文件夹' : '选择 lang 快照 ZIP',
      properties: kind === 'folder' ? ['openDirectory'] : ['openFile'],
      filters: kind === 'zip' ? [{ name: 'lang ZIP', extensions: ['zip'] }] : undefined
    })
    if (result.canceled || !result.filePaths[0]) return null
    const opened = await service.openProject(result.filePaths[0])
    await adoptGameRootFromLangPath(result.filePaths[0])
    return opened
  })

  ipcMain.handle('project:openPath', async (_event, sourcePath: string) => {
    const opened = await service.openProject(sourcePath)
    await adoptGameRootFromLangPath(sourcePath)
    return opened
  })

  ipcMain.handle('project:summary', () => service.getSummary())
  ipcMain.handle('file:page', (_event, file, offset, limit, filters) => service.getFilePage(file, offset, limit, filters))
  ipcMain.handle('units:groupPage', (_event, offset, limit, filters) => service.getGroupPage(offset, limit, filters))
  ipcMain.handle('search:query', (_event, q, limit, file) => service.search(q, limit, file))
  ipcMain.handle('validation:list', (_event, file?: string) => service.getIssues(file))
  ipcMain.handle('edit:cell', (_event, file, rowIndex, column, value) => service.applyCellEdit(file, rowIndex, column, value))
  ipcMain.handle('edit:blk', (_event, text) => service.applyBlkEdit(text))
  ipcMain.handle('edit:undo', () => service.undo())
  ipcMain.handle('edit:redo', () => service.redo())
  ipcMain.handle('annotation:update', (_event, update) => service.updateAnnotation(update))
  ipcMain.handle('annotation:bulk', (_event, update) => service.bulkUpdateAnnotations(update))
  ipcMain.handle('annotation:reset', (_event, reset) => service.resetAnnotation(reset))
  ipcMain.handle('annotation:export', () => service.exportAnnotations())
  ipcMain.handle('annotation:import', (_event, data) => service.importAnnotations(data))
  ipcMain.handle('annotation:exportFile', async (event) => {
    const d = await dialog.showSaveDialog(dialogWindow(event)!, {
      title: '导出标注',
      defaultPath: path.join(app.getPath('documents'), 'wt_lang_annotations.json'),
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (d.canceled || !d.filePath) return null
    await fs.writeFile(d.filePath, JSON.stringify(service.exportAnnotations(), null, 2), 'utf8')
    return d.filePath
  })
  ipcMain.handle('annotation:importFile', async (event) => {
    const d = await dialog.showOpenDialog(dialogWindow(event)!, {
      title: '导入标注',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (d.canceled || !d.filePaths[0]) return null
    const data = JSON.parse(await fs.readFile(d.filePaths[0], 'utf8')) as AnnotationExport
    return service.importAnnotations(data)
  })
  ipcMain.handle('rule:list', () => service.getProfiles())
  ipcMain.handle('rule:save', (_event, profile: UnifyProfile) => service.saveProfile(profile))
  ipcMain.handle('rule:delete', (_event, id: string) => service.deleteProfile(id))
  ipcMain.handle('rule:reset', () => service.resetProfiles())
  ipcMain.handle('rule:preview', (_event, id, options) => service.previewUnify(id, options))
  ipcMain.handle('rule:apply', (_event, id, options) => service.applyUnify(id, options))
  ipcMain.handle('file:text', (_event, name) => service.getFileText(name))
  ipcMain.handle('export:zip', async (event, kind: 'full' | 'units') => {
    const d = await dialog.showSaveDialog(dialogWindow(event)!, {
      title: kind === 'full' ? '导出完整 lang ZIP' : '导出仅 units.csv ZIP',
      defaultPath: path.join(app.getPath('documents'), kind === 'full' ? 'WT_lang_custom.zip' : 'units_custom.zip'),
      filters: [{ name: 'ZIP', extensions: ['zip'] }]
    })
    if (d.canceled || !d.filePath) return null
    let target = d.filePath
    if (!target.toLowerCase().endsWith('.zip')) target += '.zip'
    return service.exportZip(kind, target)
  })
  ipcMain.handle('deploy:lang', async (event) => {
    // The game root is chosen once in Game Hub; a normal deploy must not ask again.
    // Use the remembered <root>/lang directly. Only fall back to a picker when the
    // folder was never selected or the lang folder disappeared.
    const known = await gameService.getState()
    if (known.root && known.lang.exists && known.lang.path) return service.deployToLang(known.lang.path)
    const d = await dialog.showOpenDialog(dialogWindow(event)!, {
      title: '选择要部署到的 War Thunder lang 目录',
      properties: ['openDirectory']
    })
    if (d.canceled || !d.filePaths[0]) return null
    const target = d.filePaths[0]
    if (path.basename(target).toLowerCase() === 'lang' && existsSync(path.join(path.dirname(target), 'config.blk'))) {
      await gameService.setRoot(path.dirname(target))
    }
    return service.deployToLang(target)
  })
  ipcMain.handle('settings:get', () => service.getSettings())
  ipcMain.handle('settings:update', (_event, patch: Partial<AppSettings>) => service.updateSettings(patch))
  ipcMain.handle('game:getState', () => gameService.getState())
  ipcMain.handle('game:setRoot', (_event, root: string) => gameService.setRoot(root))
  ipcMain.handle('game:pickRoot', async (event) => {
    const d = await dialog.showOpenDialog(dialogWindow(event)!, {
      title: '选择 War Thunder 游戏根目录（包含 config.blk 的那一层）',
      properties: ['openDirectory']
    })
    if (d.canceled || !d.filePaths[0]) return null
    return gameService.setRoot(d.filePaths[0])
  })
  ipcMain.handle('game:setSwitch', (_event, kind: 'text' | 'sound', enabled: boolean) => gameService.setSwitch(kind, enabled))
  ipcMain.handle('game:getConfig', () => gameService.getConfig())
  ipcMain.handle('game:saveConfig', (_event, text: string) => gameService.saveConfig(text))
  ipcMain.handle('sound:readSample', (_event, bank: string, fsbIndex: number, sampleIndex: number) => gameService.readSample(bank, fsbIndex, sampleIndex))
  ipcMain.handle('sound:inspectBank', (_event, bank: string) => gameService.inspectBank(bank))
  ipcMain.handle('sound:applySample', (_event, req) => gameService.applySample(req))
  ipcMain.handle('sound:importMod', async (event, kind: 'zip' | 'folder' = 'zip') => {
    const d = await dialog.showOpenDialog(dialogWindow(event)!, kind === 'folder'
      ? { title: '选择 sound/mod 或包含 mod 的音效文件夹', properties: ['openDirectory'] }
      : { title: '选择音效包 ZIP', properties: ['openFile'], filters: [{ name: '音效 ZIP', extensions: ['zip'] }] })
    if (d.canceled || !d.filePaths[0]) return null
    return gameService.importModFromPath(d.filePaths[0])
  })
  ipcMain.handle('sound:importSingleBank', async (event) => {
    const d = await dialog.showOpenDialog(dialogWindow(event)!, {
      title: '选择要替换/导入的 FMOD bank',
      properties: ['openFile'],
      filters: [{ name: 'FMOD bank', extensions: ['bank'] }]
    })
    if (d.canceled || !d.filePaths[0]) return null
    return gameService.importModFromPath(d.filePaths[0])
  })
  ipcMain.handle('sound:exportPack', async (event) => {
    const d = await dialog.showSaveDialog(dialogWindow(event)!, {
      title: '导出 WT Studio 音效包（只含已修改/导入的 bank）',
      defaultPath: path.join(app.getPath('documents'), 'WTStudio-SoundPack.zip'),
      filters: [{ name: 'WT Studio 音效包', extensions: ['zip'] }]
    })
    if (d.canceled || !d.filePath) return null
    let target = d.filePath
    if (!target.toLowerCase().endsWith('.zip')) target += '.zip'
    return gameService.exportSoundPack(target)
  })
  ipcMain.handle('sound:exportBank', async (event, bank: string) => {
    const base = path.basename(bank)
    if (!/\.bank$/i.test(base)) throw new Error('非法的 bank 名称')
    const d = await dialog.showSaveDialog(dialogWindow(event)!, {
      title: `导出当前 bank：${base}`,
      defaultPath: path.join(app.getPath('documents'), base),
      filters: [{ name: 'FMOD bank', extensions: ['bank'] }]
    })
    if (d.canceled || !d.filePath) return null
    let target = d.filePath
    if (!target.toLowerCase().endsWith('.bank')) target += '.bank'
    return gameService.exportBank(base, target)
  })
  ipcMain.handle('sound:beginStage', (_event, bank: string) => gameService.beginStage(bank))
  ipcMain.handle('sound:commitStage', () => gameService.commitStaged())
  ipcMain.handle('sound:discardStage', () => gameService.discardStaged())
  ipcMain.handle('app:info', () => ({ version: app.getVersion(), userData: app.getPath('userData') }))
}

app.whenReady().then(() => {
  // One-time migration from the old product name; keep existing lang projects,
  // annotations, rules and settings available after renaming to WT Studio.
  try {
    if (!process.env.WT_LANG_STUDIO_USER_DATA) {
      const newDir = app.getPath('userData')
      const oldDir = path.join(app.getPath('appData'), 'WT Lang Studio')
      if (path.basename(newDir) === 'WT Studio' && !existsSync(newDir) && existsSync(oldDir)) {
        cpSync(oldDir, newDir, { recursive: true })
      }
    }
  } catch {
    // migration is best-effort; a fresh data dir still works
  }
  // AppData is the normal home for projects, but some locked-down machines
  // refuse writes there. Probe it before trusting it, and fall back to temp.
  const candidates = [app.getPath('userData'), path.join(app.getPath('temp'), 'WT Studio')]
  let dataDir = candidates[0]
  for (const candidate of candidates) {
    try {
      if (!existsSync(candidate)) mkdirSync(candidate, { recursive: true })
      const probe = path.join(candidate, '.wtls-write-probe')
      writeFileSync(probe, 'ok')
      unlinkSync(probe)
      dataDir = candidate
      break
    } catch {
      // try the next candidate
    }
  }
  app.setPath('userData', dataDir)
  service = new ProjectService(dataDir, resourceDir())
  const vorbisHelper = app.isPackaged
    ? path.join(process.resourcesPath, 'fsb5-vorbis', 'wtstudio-fsb5-vorbis.exe')
    : path.join(resourceDir(), 'fsb5-vorbis', 'wtstudio-fsb5-vorbis.exe')
  gameService = new GameService(dataDir, vorbisHelper)
  Menu.setApplicationMenu(null)
  registerIpc()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

process.on('uncaughtException', (e) => {
  console.error('[WT Studio] uncaught', e)
})
