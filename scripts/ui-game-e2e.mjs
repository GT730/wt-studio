import { _electron as electron } from 'playwright'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

const root = path.resolve(import.meta.dirname, '..')
const fixtures = path.join(root, 'tests', 'fixtures')
const modelRoot = path.join(root, 'tests', '.game-root-e2e')
const userData = path.join(root, 'tests', '.userdata-game-e2e')
const shots = path.join(root, 'tests', 'screenshots')
const sha = (b) => createHash('sha256').update(b).digest('hex')
const results = []
function check(name, ok, detail = '') { results.push({ name, ok, detail }); console.log(ok ? 'PASS' : 'FAIL', name, detail) }

await fs.rm(modelRoot, { recursive: true, force: true })
await fs.rm(userData, { recursive: true, force: true })
await fs.mkdir(path.join(modelRoot, 'sound', 'mod'), { recursive: true })
await fs.copyFile(path.join(fixtures, 'config_original.blk'), path.join(modelRoot, 'config.blk'))
for (const n of ['masterbank.bank', 'masterbank.assets.bank', 'crew_dialogs_ground.bank', 'crew_dialogs_ground.assets.bank']) {
  await fs.copyFile(path.join(fixtures, 'sound_mod', n), path.join(modelRoot, 'sound', 'mod', n))
}
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
env.WT_LANG_STUDIO_USER_DATA = userData
let app
try {
  const packaged = process.env.WT_STUDIO_PACKAGED === '1'
  const launchExe = packaged ? path.join(root, 'release', 'win-unpacked', 'WT Studio.exe') : path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe')
  const launchArgs = packaged ? ['--no-sandbox'] : ['.', '--no-sandbox']
  app = await electron.launch({ executablePath: launchExe, args: launchArgs, cwd: packaged ? path.dirname(launchExe) : root, env })
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('dialog', async (d) => { await d.accept() })
  await page.waitForSelector('.welcome')
  await page.getByRole('button', { name: /游戏接入 \/ Mod 开关/ }).click()
  await page.waitForSelector('.gamehub-shell')
  check('game hub opens from welcome', await page.locator('.root-picker-card').count() === 1)
  await page.screenshot({ path: path.join(shots, '20-gamehub-rootpicker.png') })

  await app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }) }, modelRoot)
  await page.locator('.root-picker-card button').click()
  await page.waitForSelector('.game-root-card', { timeout: 20000 })
  const st = await page.evaluate(() => window.langStudio.gameGetState())
  check('root detected and original config flags absent', st.valid && st.config.sha256 === 'cd25aefedde47cb25d8b39dbd2c0ec7dc82182288d55c3db8aaaa7de1d604174' && !st.config.flags.testLocalization.enabled && !st.config.flags.enableMod.enabled)
  check('sound/mod 4 banks and 10 editable samples', st.sound.modExists && st.sound.banks.length === 4 && st.sound.banks.some((b) => b.editableCount === 10), JSON.stringify(st.sound.banks.map((b) => [b.name, b.kind, b.sampleCount, b.editableCount])))
  check('sound library lists all effective banks', st.sound.library.length === 4 && st.sound.library.every((b) => b.origin === 'legacy'))
  await page.screenshot({ path: path.join(shots, '21-gamehub-initial.png') })

  const switches = page.locator('.mod-card .switch')
  await switches.nth(0).click()
  await page.waitForTimeout(700)
  let now = await page.evaluate(() => window.langStudio.gameGetState())
  check('text switch writes testLocalization', now.config.flags.testLocalization.enabled && now.config.flags.testLocalization.present)
  check('pending language message appears', await page.locator('.mod-pending').count() >= 1)
  await switches.nth(1).click()
  await page.waitForTimeout(700)
  now = await page.evaluate(() => window.langStudio.gameGetState())
  check('sound switch writes enable_mod', now.config.flags.enableMod.enabled && now.config.flags.enableMod.present)
  const cfgAfter = await fs.readFile(path.join(modelRoot, 'config.blk'), 'utf8')
  check('config changed by exactly two inserted lines', cfgAfter.split('\r\n').length === 147 && cfgAfter.includes('testLocalization:b=yes') && cfgAfter.includes('enable_mod:b=yes'))
  check('backup files exist', (await fs.readdir(st.backupsDir).catch(() => [])).length > 0)

  // Simulate game-generated lang directory, then refresh.
  await fs.mkdir(path.join(modelRoot, 'lang'), { recursive: true })
  await fs.writeFile(path.join(modelRoot, 'lang', 'units.csv'), 'x\n')
  await page.locator('.game-root-actions button').filter({ hasText: '刷新状态' }).click()
  await page.waitForTimeout(700)
  now = await page.evaluate(() => window.langStudio.gameGetState())
  check('lang detection after game-generated folder', now.lang.exists && now.lang.csvCount === 1 && now.lang.ready)
  check('open lang button enabled after lang exists', !(await page.getByRole('button', { name: /打开文本工作台/ }).isDisabled()))

  // Config editor: edit resolution span and save.
  await page.getByRole('button', { name: /编辑 config\.blk/ }).click()
  await page.waitForSelector('.config-editor')
  check('config editor displays all blocks', await page.locator('.cfg-block').count() === 10, `blocks=${await page.locator('.cfg-block').count()}`)
  check('config editor shows curated labels/help and search', (await page.locator('.cfg-label').allInnerTexts()).includes('分辨率') && await page.locator('.cfg-search input').count() === 1)
  const resRow = page.locator('.cfg-prop').filter({ has: page.locator('.cfg-key', { hasText: /^resolution$/ }) }).first()
  const resInput = resRow.locator('.cfg-input')
  const beforeVal = await resInput.inputValue()
  await resInput.fill('1920 x 1080')
  await resInput.press('Enter')
  await page.waitForTimeout(500)
  check('config tree edit marks dirty', await page.locator('.config-dirty').count() === 1, `was ${beforeVal}`)
  await page.getByRole('button', { name: /保存 config\.blk/ }).click()
  await page.waitForTimeout(900)
  const cfgEdited = await fs.readFile(path.join(modelRoot, 'config.blk'), 'utf8')
  const st2 = await page.evaluate(() => window.langStudio.gameGetState())
  check('config editor saved only value span', cfgEdited.includes('resolution:t="1920 x 1080"') && cfgEdited.includes('testLocalization:b=yes') && st2.config.flags.testLocalization.enabled)
  await page.locator('.cfg-search input').fill('垂直同步')
  await page.waitForTimeout(300)
  check('config search finds Chinese label', await page.locator('.cfg-prop').count() >= 1 && (await page.locator('.cfg-prop').allInnerTexts()).some((t) => t.includes('vsync')))
  await page.screenshot({ path: path.join(shots, '22-config-editor.png') })
  await page.locator('.topbar-actions button').filter({ hasText: '游戏接入' }).click()
  await page.waitForSelector('.gh-hero')

  // Sound workbench.
  await page.getByRole('button', { name: /打开音效工作台/ }).click()
  await page.waitForSelector('.sound-workbench')
  await page.waitForSelector('.sw-sample.active', { timeout: 20000 })
  await page.waitForSelector('.timeline-clip', { timeout: 20000 })
  const sampleTitle = await page.locator('.sw-sample-title').innerText()
  check('sound workbench selects editable FADPCM bank/sample with timeline clip', /radio_click/.test(sampleTitle) && await page.locator('.timeline-canvas').count() === 1 && await page.locator('.timeline-clip').count() >= 1, sampleTitle)
  await page.locator('.timeline-canvas').click({ position: { x: 170, y: 60 } })
  await page.getByRole('button', { name: /在播放头拆分/ }).click()
  check('timeline split creates two clips', await page.locator('.timeline-clip').count() === 2)
  await page.getByRole('button', { name: /复制片段/ }).click()
  check('timeline duplicate creates a third clip', await page.locator('.timeline-clip').count() === 3)
  await page.locator('button[title="删除所选片段"]').click()
  check('timeline delete removes selected clip', await page.locator('.timeline-clip').count() === 2)
  await page.getByRole('button', { name: /原样本片段/ }).click()
  check('add original segment appends clip', await page.locator('.timeline-clip').count() === 3)
  await page.getByRole('button', { name: /还原所选样本/ }).click()
  await page.waitForTimeout(300)
  check('reset returns timeline to one full original clip', await page.locator('.timeline-clip').count() === 1)
  await page.screenshot({ path: path.join(shots, '23-sound-workbench.png') })
  const beforeBank = await fs.readFile(path.join(modelRoot, 'sound', 'mod', 'masterbank.assets.bank'))
  const beforeSample = await page.evaluate(() => window.langStudio.soundReadSample('masterbank.assets.bank', 0, 0))
  const gainInput = page.locator('.sw-params label').filter({ hasText: '增益 dB' }).locator('input')
  await gainInput.fill('3')
  await page.waitForTimeout(600)
  const editedBtn = page.getByRole('button', { name: /写入本地草稿/ })
  await editedBtn.click()
  await page.waitForFunction(() => document.querySelector('.toast')?.textContent?.includes('已写入本地草稿'), null, { timeout: 30000 })
  await page.waitForTimeout(500)
  const stagedState = await page.evaluate(() => window.langStudio.gameGetState())
  const afterBank = await fs.readFile(path.join(stagedState.sound.stageDir, 'banks', 'masterbank.assets.bank'))
  const afterSample = await page.evaluate(() => window.langStudio.soundReadSample('masterbank.assets.bank', 0, 0))
  check('draft edit keeps bank length and changes PCM in scratch copy only', afterBank.length === beforeBank.length && afterSample.pcmBase64 !== beforeSample.pcmBase64 && stagedState.sound.stagedDirtyBanks.includes('masterbank.assets.bank'), `bank ${beforeBank.length}->${afterBank.length}, pcm ${beforeSample.pcmBase64.length}->${afterSample.pcmBase64.length}`)
  check('game mod is untouched before explicit apply', await fs.stat(path.join(modelRoot, 'sound', 'mod', 'WTStudio', 'masterbank.assets.bank')).then(() => false).catch(() => true))
  check('legacy loose mod file and vanilla stay untouched', sha(await fs.readFile(path.join(modelRoot, 'sound', 'mod', 'masterbank.assets.bank'))) === sha(beforeBank))
  check('sound write-back backup exists', (await fs.readdir(await page.evaluate(() => window.langStudio.gameGetState()).then((s) => s.backupsDir)).catch(() => [])).length > 0)
  await page.getByRole('button', { name: /应用到游戏/ }).click()
  await page.waitForFunction(() => document.querySelector('.toast')?.textContent?.includes('已应用'), null, { timeout: 30000 })
  await page.waitForTimeout(700)
  check('apply draft writes managed overlay and enables sound mod', sha(await fs.readFile(path.join(modelRoot, 'sound', 'mod', 'WTStudio', 'masterbank.assets.bank'))) === sha(afterBank) && await page.evaluate(() => window.langStudio.gameGetState()).then((s) => s.config.flags.enableMod.enabled))
  const otherSame = sha(await fs.readFile(path.join(modelRoot, 'sound', 'mod', 'masterbank.bank'))) === sha(await fs.readFile(path.join(fixtures, 'sound_mod', 'masterbank.bank')))
  check('event bank untouched', otherSame)
  await page.screenshot({ path: path.join(shots, '24-sound-after-edit.png') })

  check('no renderer errors', errors.length === 0, errors.slice(0, 2).join(' | '))
} catch (e) {
  console.log('E2E ERROR', e)
  try { if (app) await app.windows()[0].screenshot({ path: path.join(shots, 'game-error.png') }) } catch {}
  process.exitCode = 1
} finally {
  if (app) await app.close().catch(() => {})
  const failed = results.filter((r) => !r.ok)
  console.log(`SUMMARY: ${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length) { console.log('FAILED:', failed.map((f) => f.name + ' :: ' + f.detail).join('\n')); process.exitCode = 1 }
}
