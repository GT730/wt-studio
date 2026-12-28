import { _electron as electron } from 'playwright'
import path from 'node:path'
import { promises as fs } from 'node:fs'

const root = path.resolve(import.meta.dirname, '..')
const exe = path.join(root, 'release', 'win-unpacked', 'WT Studio.exe')
const userData = path.join(root, 'tests', '.userdata-packaged')
await fs.rm(userData, { recursive: true, force: true })
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
env.WT_LANG_STUDIO_USER_DATA = userData
let app
try {
  app = await electron.launch({ executablePath: exe, args: ['--no-sandbox'], cwd: path.dirname(exe), env, timeout: 30000 })
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('dialog', async (d) => { await d.accept() })
  await page.waitForSelector('.welcome', { timeout: 30000 })
  const info = await app.evaluate(({ app }) => ({ isPackaged: app.isPackaged, version: app.getVersion(), name: app.getName(), resourcesPath: process.resourcesPath }))
  console.log('packaged info', JSON.stringify(info))
  const zip = (process.env.WT_STUDIO_LANG_ZIP || path.resolve(root, 'tests', 'fixtures', 'WT_lang_原版.zip'))
  await app.evaluate(({ dialog }, zp) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [zp] }) }, zip)
  await page.getByRole('button', { name: /打开 lang ZIP/ }).click()
  await page.waitForSelector('.workspace-body', { timeout: 60000 })
  await page.waitForSelector('.group-row', { timeout: 30000 })
  await page.waitForTimeout(500)
  console.log('file items', await page.locator('.file-item').count())
  console.log('group rows rendered', await page.locator('.group-row').count(), 'filter', await page.locator('.filter-count').innerText())
  console.log('brand', await page.locator('.brand-name').innerText())
  await page.screenshot({ path: path.join(root, 'tests', 'screenshots', '11-packaged.png') })
  console.log('errors', errors.length, errors.slice(0, 2).join(' | '))
  if (await page.locator('.file-item').count() !== 56 || errors.length || info.version !== '2.3.0') process.exitCode = 1
  else console.log('PACKAGED SMOKE OK')
} catch (e) {
  console.log('PACKAGED SMOKE ERROR', e)
  process.exitCode = 1
} finally {
  if (app) await app.close().catch(() => {})
}
