import { _electron as electron } from 'playwright'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

const root = path.resolve(import.meta.dirname, '..')
const fixtures = path.join(root, 'tests', 'fixtures')
const modelRoot = path.join(root, 'tests', '.fix-game-root-e2e')
const userData = path.join(root, 'tests', '.fix-userdata-e2e')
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
await fs.copyFile(path.join(fixtures, 'sound_mod', 'masterbank_base.assets.bank'), path.join(modelRoot, 'sound', 'aircraft_common.assets.bank'))
await fs.copyFile(path.join(fixtures, 'sound_mod', 'masterbank.bank'), path.join(modelRoot, 'sound', 'masterbank.bank'))
await fs.cp(path.join(fixtures, 'lang_actual'), path.join(modelRoot, 'lang'), { recursive: true })

const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
env.WT_LANG_STUDIO_USER_DATA = userData
env.WT_GAME_DIR = modelRoot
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
  await page.waitForSelector('.game-root-card', { timeout: 20000 })
  check('game root auto-detected without picking again', await page.locator('.root-picker-card').count() === 0)
  const initial = await page.evaluate(() => window.langStudio.gameGetState())
  check('auto-detected root has actual lang + all sound library', initial.root === modelRoot && initial.lang.ready && initial.lang.csvCount === 54 && initial.sound.library.length >= 5, `root=${initial.root} lang=${initial.lang.csvCount} lib=${initial.sound.library.length}`)
  check('vanilla-only bank + legacy mod override are both listed', initial.sound.library.some((b) => b.name === 'masterbank.assets.bank' && b.origin === 'legacy') && initial.sound.library.some((b) => b.name === 'aircraft_common.assets.bank' && b.origin === 'root') && initial.sound.rootBankCount === 2, JSON.stringify(initial.sound.library.map((b) => [b.name, b.origin])))

  await page.getByRole('button', { name: /打开文本工作台/ }).click()
  await page.waitForSelector('.workspace-body', { timeout: 120000 })
  await page.waitForSelector('.group-row', { timeout: 30000 })
  await page.waitForTimeout(500)
  check('actual 54 CSV text workspace opens with no validation errors', await page.locator('.project-chip').innerText().then((s) => s.includes('54 CSV')).catch(() => false))
  const initialSummary = await page.evaluate(() => window.langStudio.getSummary())
  check('actual original opens 0 errors / 0 warnings', initialSummary.issues.errors === 0 && initialSummary.issues.warnings === 0, JSON.stringify(initialSummary.issues))

  await page.locator('.segmented button').filter({ hasText: '表格' }).click()
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: /识别并统一/ }).click()
  await page.waitForSelector('.modal-unify .preview-item', { timeout: 30000 })
  console.log('preview', (await page.locator('.summary-card').allInnerTexts()).join(' | ').replace(/\s+/g, ' '))
  await page.locator('.modal-unify .modal-foot .btn-primary').click()
  await page.waitForSelector('.modal-unify', { state: 'detached', timeout: 30000 })
  await page.waitForTimeout(1500)
  const afterSummary = await page.evaluate(() => window.langStudio.getSummary())
  check('unify applies with 0 errors / 0 warnings (no warning flood)', afterSummary.issues.errors === 0 && afterSummary.issues.warnings === 0 && afterSummary.changedRows === 2940, JSON.stringify({ issues: afterSummary.issues, changed: afterSummary.changedRows }))
  const workText = await page.evaluate(() => window.langStudio.getFileText('units.csv').then((r) => r.text))
  check('unify result matches golden half SHA', sha(Buffer.from(workText, 'utf8')) === 'd41e7513705eabd756191b4f1a816d70d529773f7954aa3c93457b0f2bd8f415')
  await page.screenshot({ path: path.join(shots, '31-actual-unified-clean.png') })

  // Deployment must reuse the remembered game root/lang; a dialog here is a failure.
  await app.evaluate(({ dialog }) => { globalThis.__dialogCalls = 0; dialog.showOpenDialog = async () => { globalThis.__dialogCalls++; throw new Error('unexpected folder picker') } })
  await page.locator('.topbar-actions .menu-wrap > button').filter({ hasText: '导出' }).click()
  await page.locator('.menu-panel button').filter({ hasText: '部署到游戏 lang 目录' }).click()
  await page.waitForFunction(() => document.querySelector('.toast')?.textContent?.includes('已部署到'), null, { timeout: 60000 })
  await page.waitForTimeout(600)
  const dialogCalls = await app.evaluate(() => globalThis.__dialogCalls)
  const deployed = await fs.readFile(path.join(modelRoot, 'lang', 'units.csv'))
  check('deploy reuses remembered game root/lang without folder dialog', dialogCalls === 0 && sha(deployed) === 'd41e7513705eabd756191b4f1a816d70d529773f7954aa3c93457b0f2bd8f415', `dialogs=${dialogCalls}, sha=${sha(deployed).slice(0, 12)}`)
  check('no renderer errors', errors.length === 0, errors.slice(0, 2).join(' | '))
} catch (e) {
  console.log('E2E ERROR', e)
  try { if (app) await app.windows()[0].screenshot({ path: path.join(shots, 'fix-error.png') }) } catch {}
  process.exitCode = 1
} finally {
  if (app) await app.close().catch(() => {})
  const failed = results.filter((r) => !r.ok)
  console.log(`SUMMARY: ${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length) { console.log('FAILED:', failed.map((f) => f.name + ' :: ' + f.detail).join('\n')); process.exitCode = 1 }
}
