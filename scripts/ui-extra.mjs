import { _electron as electron } from 'playwright'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
env.WT_LANG_STUDIO_USER_DATA = path.join(root, 'tests', '.userdata-e2e')
const results = []
function check(name, ok, detail = '') { results.push({ name, ok }); console.log(ok ? 'PASS' : 'FAIL', name, detail) }
let app
try {
  app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: ['.', '--no-sandbox'], cwd: root, env })
  const page = await app.firstWindow()
  page.on('dialog', async (d) => { await d.accept() })
  page.on('pageerror', (e) => console.log('[pageerror]', e.message))
  await page.waitForSelector('.welcome')
  const zip = (process.env.WT_STUDIO_LANG_ZIP || path.resolve(root, 'tests', 'fixtures', 'WT_lang_原版.zip'))
  await app.evaluate(({ dialog }, zp) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [zp] }) }, zip)
  await page.getByRole('button', { name: /打开 lang ZIP/ }).click()
  await page.waitForSelector('.workspace-body', { timeout: 60000 })
  await page.waitForSelector('.group-row')
  await page.locator('.segmented button').filter({ hasText: '表格' }).click()
  await page.waitForSelector('.vt-row')
  await page.waitForTimeout(500)

  // Star selected row then restore initial annotation.
  await page.locator('.vt-row').first().click()
  await page.waitForSelector('.inspector-inner')
  const start = await page.evaluate(async () => (await window.langStudio.getSummary()).favoriteCount)
  await page.locator('.inspector .favorite-toggle').click()
  await page.waitForTimeout(600)
  let s = await page.evaluate(async () => await window.langStudio.getSummary())
  check('star via inspector works', s.favoriteCount === start + 1, `favoriteCount ${start} -> ${s.favoriteCount}`)
  await page.locator('.inspector .ann-star-row .btn').filter({ hasText: '恢复初始' }).click()
  await page.waitForTimeout(700)
  s = await page.evaluate(async () => await window.langStudio.getSummary())
  check('restore initial annotation works', s.favoriteCount === start, `favoriteCount ${s.favoriteCount}`)

  // Bulk select + favorite toggle.
  await page.locator('.vt-row input[type=checkbox]').first().check()
  await page.waitForSelector('.bulk-bar')
  const bulkText = await page.locator('.bulk-bar').innerText()
  await page.locator('.bulk-bar .btn').filter({ hasText: '加星' }).click()
  await page.waitForTimeout(700)
  s = await page.evaluate(async () => await window.langStudio.getSummary())
  check('bulk favorite works', s.favoriteCount >= 1 && bulkText.includes('已选'), `favoriteCount=${s.favoriteCount}`)
  // Reset selected row annotation directly through API to keep test data clean.
  const row = await page.evaluate(async () => (await window.langStudio.getFilePage('units.csv', 0, 3, { favoriteOnly: true })).rows[0])
  if (row?.groupBaseId) await page.evaluate(async (g) => { await window.langStudio.resetAnnotation({ target: 'unit', targetId: g }) }, row.groupBaseId)
  await page.waitForTimeout(300)

  // Rule center: duplicate a profile, ensure saved.
  const before = (await page.evaluate(() => window.langStudio.getProfiles())).length
  await page.getByRole('button', { name: /规则中心/ }).click()
  await page.waitForSelector('.modal-rules')
  await page.locator('.modal-rules .modal-foot .btn').filter({ hasText: '复制当前规则' }).click()
  await page.waitForTimeout(900)
  const after = (await page.evaluate(() => window.langStudio.getProfiles())).length
  check('profile duplicate via UI', after === before + 1, `profiles ${before} -> ${after}`)
  // Create a blank custom rule and delete it with the visible list button.
  await page.locator('.modal-rules .modal-foot .btn').filter({ hasText: '新建规则' }).click()
  await page.waitForTimeout(900)
  const afterNew = (await page.evaluate(() => window.langStudio.getProfiles())).length
  check('new custom rule via UI', afterNew === before + 2 && (await page.locator('.profile-item.active .profile-item-name').innerText()).startsWith('我的新规则'), `profiles ${after} -> ${afterNew}`)
  check('new rule shows plain-language summary and presets', await page.locator('.rule-preset').count() === 3 && (await page.locator('.rule-summary').innerText()).includes('当前规则会做什么'))
  await page.locator('.profile-item.active .profile-item-delete').click()
  await page.waitForTimeout(800)
  const afterDelete = (await page.evaluate(() => window.langStudio.getProfiles())).length
  check('delete custom rule via list button', afterDelete === before + 1, `profiles ${afterNew} -> ${afterDelete}`)
  // Check category override controls exist.
  const catRows = await page.locator('.category-rule-row').count()
  check('per-category override controls visible', catRows === 4, `rows=${catRows}`)
  await page.screenshot({ path: path.join(root, 'tests', 'screenshots', '10-rules-edited.png') })
  await page.locator('.modal-rules .modal-head .icon-btn').click()

  // Export / import annotations API.
  const snapBefore = await page.evaluate(async () => {
    const a = await window.langStudio.exportAnnotations()
    return { count: Object.keys(a.unit).length, first: Object.keys(a.unit)[0] }
  })
  check('annotation export has 4,600 unit entries', snapBefore.count === 4600, `count=${snapBefore.count}`)

  console.log(`SUMMARY ${results.filter((r) => r.ok).length}/${results.length}`)
  if (results.some((r) => !r.ok)) process.exitCode = 1
} catch (e) {
  console.log('ERROR', e)
  process.exitCode = 1
} finally {
  if (app) await app.close().catch(() => {})
}
