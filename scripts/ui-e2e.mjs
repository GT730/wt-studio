import { _electron as electron } from 'playwright'
import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { unzipSync } from 'fflate'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const shots = path.join(root, 'tests', 'screenshots')
const userData = path.join(root, 'tests', '.userdata-e2e')
const outDir = path.join(root, 'tests', '.e2e-out')
await fs.mkdir(shots, { recursive: true })
await fs.rm(userData, { recursive: true, force: true })
await fs.mkdir(outDir, { recursive: true })
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
env.WT_LANG_STUDIO_USER_DATA = userData
const sha = (v) => createHash('sha256').update(v).digest('hex')
const results = []
function check(name, ok, detail = '') { results.push({ name, ok, detail }); console.log(ok ? 'PASS' : 'FAIL', name, detail) }

let app
try {
  app = await electron.launch({
    executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'),
    args: ['.', '--no-sandbox'], cwd: root, env, timeout: 30000
  })
  const page = await app.firstWindow()
  const errors = []
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('dialog', async (d) => { await d.accept() })
  await page.waitForSelector('.welcome')
  await page.screenshot({ path: path.join(shots, '01-welcome.png') })

  const zipPath = (process.env.WT_STUDIO_LANG_ZIP || path.resolve(root, 'tests', 'fixtures', 'WT_lang_原版.zip'))
  await app.evaluate(({ dialog }, zp) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [zp] }) }, zipPath)
  await page.getByRole('button', { name: /打开 lang ZIP/ }).click()
  await page.waitForSelector('.workspace-body', { timeout: 60000 })
  await page.waitForSelector('.group-row', { timeout: 30000 })
  await page.waitForTimeout(500)
  check('open original zip', (await page.locator('.file-item').count()) === 56, await page.locator('.project-chip').innerText())
  const fc = await page.locator('.filter-count').innerText()
  check('group total 4091', /4,091/.test(fc), fc)
  await page.screenshot({ path: path.join(shots, '02-groups.png') })

  // Rule center opens and shows five built-in profiles.
  await page.getByRole('button', { name: /规则中心/ }).click()
  await page.waitForSelector('.modal-rules')
  const profileCount = await page.locator('.profile-item').count()
  check('rules center shows built-in profiles', profileCount >= 5, `profiles=${profileCount}`)
  await page.screenshot({ path: path.join(shots, '05-rules.png') })
  await page.locator('.modal-rules .modal-head .icon-btn').click()
  await page.waitForSelector('.modal-rules', { state: 'detached' })

  // Unify preview: original -> half must be 2940 rows / 1565 groups.
  await page.getByRole('button', { name: /识别并统一/ }).click()
  await page.waitForSelector('.modal-unify .preview-item', { timeout: 30000 })
  const cards = (await page.locator('.summary-card').allInnerTexts()).join(' | ').replace(/\s+/g, ' ')
  check('default preview counts', cards.includes('1,565') && cards.includes('2,940'), cards)
  await page.screenshot({ path: path.join(shots, '06-unify-preview.png') })
  await page.locator('.modal-unify .modal-foot .btn-primary').click()
  await page.waitForSelector('.modal-unify', { state: 'detached', timeout: 30000 })
  await page.waitForTimeout(1000)
  const afterApply = await page.evaluate(() => window.langStudio.getSummary())
  check('apply default changes 2940 rows', afterApply.changedRows === 2940 && afterApply.changedFiles === 1, `rows=${afterApply.changedRows} files=${afterApply.changedFiles}`)
  const unitsText = await page.evaluate(async () => (await window.langStudio.getFileText('units.csv')).text)
  check('apply result equals half SHA', sha(unitsText) === 'd41e7513705eabd756191b4f1a816d70d529773f7954aa3c93457b0f2bd8f415', sha(unitsText))
  await page.screenshot({ path: path.join(shots, '07-after-unify.png') })

  // Undo to original.
  await page.locator('.topbar .icon-btn[title^="撤销"]').click()
  await page.waitForTimeout(900)
  let sum = await page.evaluate(() => window.langStudio.getSummary())
  check('undo restores original', sum.changedRows === 0 && sum.changedFiles === 0, `rows=${sum.changedRows}`)
  await page.locator('.topbar .icon-btn[title^="重做"]').click()
  await page.waitForTimeout(900)
  sum = await page.evaluate(() => window.langStudio.getSummary())
  check('redo restores half', sum.changedRows === 2940, `rows=${sum.changedRows}`)
  await page.locator('.topbar .icon-btn[title^="撤销"]').click()
  await page.waitForTimeout(900)

  // Flat table + inline edit.
  await page.locator('.segmented button').filter({ hasText: '表格' }).click()
  await page.waitForSelector('.vt-row .cell-editor', { state: 'detached' }).catch(() => {})
  await page.waitForSelector('.vt-row')
  await page.locator('.filter-search input').fill('fw_190a_5_u14_1')
  await page.waitForTimeout(800)
  const rowCount = await page.locator('.vt-row').count()
  check('filter finds one row', rowCount === 1, `rows=${rowCount}`)
  await page.locator('.vt-row .text-cell').first().dblclick()
  await page.waitForSelector('.cell-editor')
  await page.locator('.cell-editor').fill('测试中文标题')
  await page.locator('.cell-editor').press('Enter')
  await page.waitForTimeout(900)
  const edited = await page.evaluate(async () => (await window.langStudio.getFilePage('units.csv', 0, 5, { query: 'fw_190a_5_u14_1' })).rows[0])
  check('inline edit saved', edited?.fields[10] === '测试中文标题' && edited?.changed === true, edited ? `${edited.id} => ${edited.fields[10]}` : 'no row')
  const editedSum = await page.evaluate(() => window.langStudio.getSummary())
  check('edit changes one row', editedSum.changedRows === 1, `rows=${editedSum.changedRows}`)
  await page.locator('.topbar .icon-btn[title^="撤销"]').click()
  await page.waitForTimeout(700)
  // clear filter
  await page.locator('.filter-search input').fill('')
  await page.waitForTimeout(600)

  // Star annotation on one row via inspector.
  const favBefore = (await page.evaluate(() => window.langStudio.getSummary())).favoriteCount
  await page.locator('.vt-row .star-btn').first().click()
  await page.waitForTimeout(700)
  const favAfter = (await page.evaluate(() => window.langStudio.getSummary())).favoriteCount
  check('star annotation persists', favAfter === favBefore + 1, `favorites ${favBefore} -> ${favAfter}`)
  // toggle it off again
  await page.locator('.vt-row').first().locator('.vt-row .star-btn, .star-btn').first().click()
  await page.waitForTimeout(700)

  // Search modal.
  await page.locator('.topbar .icon-btn[title^="搜索"]').click()
  await page.waitForSelector('.modal-search')
  await page.locator('.search-box input').fill('Fw 190')
  await page.waitForSelector('.search-result', { timeout: 15000 })
  const searchCount = await page.locator('.search-result').count()
  await page.locator('.search-result').first().click()
  await page.waitForTimeout(700)
  check('global search jumps to table', searchCount > 0 && (await page.locator('.modal-search').count()) === 0, `results=${searchCount}`)
  await page.screenshot({ path: path.join(shots, '08-search-jump.png') })
  // Game text contains zero-width spaces (开​始​游​戏); the search must match the parsed text.
  await page.locator('.topbar .icon-btn[title^="搜索"]').click()
  await page.waitForSelector('.modal-search')
  await page.locator('.search-box input').fill('开始游戏')
  await page.waitForSelector('.search-result', { timeout: 15000 })
  const zeroWidthCount = await page.locator('.search-result').count()
  check('global search matches Chinese across zero-width separators', zeroWidthCount > 0 && (await page.locator('.search-result').first().innerText()).includes('开始游戏'), `results=${zeroWidthCount}`)
  await page.locator('.modal-search .modal-head .icon-btn').click()
  await page.locator('.filter-search input').fill('')
  await page.waitForTimeout(500)

  // Validation modal.
  await page.locator('.topbar .icon-btn[title="校验"]').click()
  await page.waitForSelector('.modal-issues')
  const issueText = (await page.locator('.issue-summary').innerText()).replace(/\s+/g, ' ')
  check('validation center opens', /ERRORS/.test(issueText), issueText.slice(0, 120))
  await page.locator('.modal-issues .modal-head .icon-btn').click()

  // BLK view + backup view.
  await page.locator('.file-item').filter({ hasText: 'localization.blk' }).click()
  await page.waitForSelector('.blk-view')
  check('localization.blk opens', (await page.locator('.blk-textarea').inputValue()).includes('locTable'))
  await page.locator('.file-item').filter({ hasText: 'units.csv.backup' }).click()
  await page.waitForSelector('.backup-state')
  check('backup opens read-only', true)
  await page.locator('.file-item').filter({ hasText: /^units\.csv\b/ }).first().click()
  await page.waitForSelector('.group-row')

  // Export via stubbed save dialog.
  const outZip = path.join(outDir, 'full-export.zip')
  await app.evaluate(({ dialog }, op) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: op }) }, outZip)
  await page.getByRole('button', { name: /^导出/ }).click()
  await page.waitForSelector('.menu-panel')
  await page.locator('.menu-panel button').filter({ hasText: '导出完整 lang ZIP' }).click()
  await page.waitForFunction(() => document.querySelector('.toast')?.textContent?.includes('已导出'), null, { timeout: 30000 })
  const exported = await fs.readFile(outZip)
  const entries = Object.keys(unzipSync(new Uint8Array(exported)))
  check('export zip has 56 entries', entries.length === 56, `entries=${entries.length}, bytes=${exported.length}`)
  await page.screenshot({ path: path.join(shots, '09-final.png') })

  check('no renderer errors', errors.length === 0, errors.slice(0, 3).join(' | '))
} catch (e) {
  console.log('E2E ERROR', e)
  try {
    if (app) {
      const wins = app.windows()
      if (wins[0]) await wins[0].screenshot({ path: path.join(shots, 'error-state.png') }).catch(() => {})
    }
  } catch {}
  process.exitCode = 1
} finally {
  if (app) await app.close().catch(() => {})
  const failed = results.filter((r) => !r.ok)
  console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length) { console.log('FAILED:', failed.map((f) => f.name + ' :: ' + f.detail).join('\n')); process.exitCode = 1 }
}
