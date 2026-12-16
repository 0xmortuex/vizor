// onebypass: screenshots of Bypass › Start automatically with one switch for Roblox and Discord, its profile
// (Advanced) and the site-list line, in English and Turkish; and the Hostlists tab with both host sets.
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1 and a throwaway data folder that
//    holds the OLD files: a version 2 data.json with the built-in Discord profile, a version 1 bypass-auto.json
//    (Roblox off, Discord on), and a fake Zapret import record with the owner's list.txt. So the screenshots also
//    show both migrations. Safe mode never starts or stops the bypass; nothing on this PC is changed.
//  - Closes the app it started, by its PID.
// Run: node scripts/onebypass-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-onebypass-shots-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))
fs.writeFileSync(path.join(dataDir, 'bypass-auto.json'), JSON.stringify({ version: 1, roblox: { enabled: false, profileId: null }, discord: { enabled: true, profileId: null } }))
// The owner's list.txt (Discord works under the Roblox bypass with it), behind a fake import record.
const bin = path.join(dataDir, 'zapret', 'binaries', 'windows-x86_64')
fs.mkdirSync(bin, { recursive: true })
const hosts = ['roblox.com', 'rbxcdn.com', 'discord.com', 'gateway.discord.gg', 'discordapp.com', 'discordapp.net', 'discord.gg', 'discord.media', 'cdn.discordapp.com', 'media.discordapp.net']
fs.writeFileSync(path.join(bin, 'list.txt'), `${hosts.join('\n')}\n`)
const zero = '0'.repeat(64)
const record = {
  importedAt: '2026-12-01T10:00:00.000Z',
  sourceDir: 'C:\\zapret-v72.10',
  destDir: path.join(dataDir, 'zapret'),
  files: [{ name: 'winws.exe', role: 'program', sizeBytes: 1, sha256: zero, version: null }],
  versions: { zapretFromFolderName: '72.10', winws: null, windivert: null }
}
fs.writeFileSync(path.join(dataDir, 'bypass-extra.json'), JSON.stringify({ version: 1, bundle: record, hostlistHistory: [], autostart: null }))

const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, VIZOR_AUTOBACKUP_NO_AUTO: '1', VIZOR_DRIFT_NO_AUTO: '1' }
delete env.ELECTRON_RENDERER_URL
const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
const pid = app.process().pid
console.log('started app, PID', pid)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const isAlive = (p) => {
  try {
    process.kill(p, 0)
    return true
  } catch {
    return false
  }
}

try {
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1440, height: 900 })
  await win.waitForSelector('.nav-item', { timeout: 20000 })
  await sleep(3000)
  const invoke = (channel, ...args) => win.evaluate(([c, a]) => globalThis.vizor.invoke(c, ...a), [channel, args])
  const set = async (patch) => {
    await invoke('settings:update', patch)
    await sleep(700)
  }
  const go = async (page) => {
    await win.locator(`.nav-item[data-nav="${page}"]`).click()
    await sleep(2500)
  }
  console.log('bypass-auto after migration:', JSON.stringify(fs.readFileSync(path.join(dataDir, 'bypass-auto.json'), 'utf8')))
  const data = JSON.parse(fs.readFileSync(path.join(dataDir, 'data.json'), 'utf8'))
  console.log('data.json after migration: version', data.version, 'profiles', JSON.stringify(data.bypassProfiles.map((p) => [p.id, p.name, p.builtIn])))

  for (const [lang, level] of [
    ['en', 'basic'],
    ['en', 'advanced'],
    ['tr', 'advanced']
  ]) {
    await set({ theme: 'warm-stone', language: lang, uiLevel: level, navLayout: 'grouped' })
    await go('dashboard')
    await go('bypass')
    const card = win.locator('[data-search-id="dashwarn.auto"]')
    await card.scrollIntoViewIfNeeded()
    await sleep(800)
    await card.screenshot({ path: path.join(outDir, `onebypass-auto-${level}-${lang}.png`) })
    console.log('saved card', lang, level)
  }
} finally {
  await app.close().catch((e) => console.error('close failed:', e.message))
  await sleep(1500)
  if (pid !== undefined && isAlive(pid)) console.log('app still running, PID', pid, '(not killed; close it from the tray)')
  fs.rmSync(dataDir, { recursive: true, force: true })
}
