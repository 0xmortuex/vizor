// Screenshots and an end-to-end check of Back up and restore (Settings page; the Doctor page shows the same card).
//  - Runs the BUILT app (out/, `pnpm build:app` first) with VIZOR_SAFE_MODE=1, a throwaway data folder and a
//    throwaway dialog folder (VIZOR_DOCTOR_DIR): backups are written to and read from there, no dialog opens.
//    Nothing on this PC is changed and the installed profile is never used.
//  - sessions.json is pre-filled with zero bytes (a torn write) to show that one damaged file does not block a backup.
//  - Starts the app a second time on the same folder to check that the staged restore is applied at the start.
//  - Closes every app it started, by its PID.
// Run: node scripts/g-backup-screenshots.mjs   (--out <dir> saves elsewhere; default docs/screenshots)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const i = process.argv.indexOf('--out')
const outDir = i >= 0 ? process.argv[i + 1] : path.join(root, 'docs', 'screenshots')
fs.mkdirSync(outDir, { recursive: true })
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-g-backup-'))
const docDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-g-backup-dialogs-'))
const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify({ ...demo, settings: { ...demo.settings, theme: 'warm-stone' } }, null, 2))
fs.writeFileSync(path.join(dataDir, 'sessions.json'), Buffer.alloc(2048))
const soundFile = path.join(docDir, 'airhorn.mp3')
fs.writeFileSync(soundFile, Buffer.alloc(180 * 1024, 7))
fs.writeFileSync(
  path.join(dataDir, 'sounds.json'),
  JSON.stringify(
    {
      version: 1,
      sounds: [
        { id: 's1', name: 'Airhorn', categoryId: null, file: { path: soundFile, copied: false }, volume: 1, hotkey: null, loop: false, trimStartMs: null, trimEndMs: null, durationMs: null, color: 'violet', route: 'both', favourite: false }
      ],
      categories: [],
      settings: {
        masterVolume: 0.8,
        cable: { enabled: true, deviceId: 'chromium-device-id', deviceLabel: 'CABLE Input (VB-Audio Virtual Cable)', volume: 1 },
        headphones: { enabled: true, deviceId: null, deviceLabel: null, volume: 0.6 },
        overlap: 'stop-previous',
        hotkeysEnabled: true,
        hotkeysAlways: true,
        stopAllHotkey: null,
        duckVoice: false,
        duckAmountDb: 12,
        duckAttackMs: 80,
        duckReleaseMs: 500,
        copyIntoDataFolder: false
      }
    },
    null,
    2
  )
)

const failures = []
const check = (ok, what) => {
  console.log(ok ? 'ok  ' : 'FAIL', what)
  if (!ok) failures.push(what)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const env = { ...process.env, VIZOR_SAFE_MODE: '1', VIZOR_DATA_DIR: dataDir, VIZOR_DOCTOR_DIR: docDir }
delete env.ELECTRON_RENDERER_URL

async function launch() {
  const app = await electron.launch({ executablePath: path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'), args: [root], env, cwd: root })
  const pid = app.process().pid
  console.log('started app, PID', pid)
  const win = await app.firstWindow()
  await win.setViewportSize({ width: 1440, height: 900 })
  await win.waitForSelector('.nav-item', { timeout: 30000 })
  await sleep(2500)
  return { app, pid, win }
}
async function close({ app, pid }) {
  await app.close().catch(() => undefined)
  try {
    process.kill(pid)
  } catch {
    // already gone
  }
}

let run = await launch()
try {
  const { win } = run
  const set = async (patch) => {
    await win.evaluate((p) => globalThis.vizor.invoke('settings:update', p), patch)
    await sleep(700)
  }
  const card = () => win.locator('[data-search-id="settings.backup"]').first()
  const shotCard = async (name) => {
    await card().scrollIntoViewIfNeeded()
    await sleep(500)
    await card().screenshot({ path: path.join(outDir, `backup-${name}.png`) })
    console.log('saved', name)
  }
  const shotDialog = async (name) => {
    await win.getByRole('dialog').waitFor({ timeout: 15000 })
    await sleep(500)
    await win.screenshot({ path: path.join(outDir, `backup-${name}.png`) })
    console.log('saved', name)
  }
  const openSettings = async () => {
    await win.locator('.nav-item', { hasText: /Settings|Ayarlar/ }).first().click()
    await sleep(1200)
  }

  await set({ theme: 'nvidia', uiStyle: 'soft', uiSize: 'normal', uiLevel: 'basic', uiDebug: false, navLayout: 'grouped', language: 'en' })
  await openSettings()
  await shotCard('basic')

  // ---- back up (Basic: two buttons)
  await card().getByRole('button', { name: 'Back up my settings' }).click()
  await card().getByText('Backup saved').waitFor({ timeout: 15000 })
  const saved = fs.readdirSync(docDir).find((f) => f.endsWith('.vizor-backup.json'))
  check(Boolean(saved), `a .vizor-backup.json was written (${saved})`)
  const b = JSON.parse(fs.readFileSync(path.join(docDir, saved), 'utf8'))
  check(b.format === 'vizor-settings-backup' && /^[0-9a-f]{64}$/.test(b.hash), 'the backup has its format and a SHA-256 hash')
  check(!b.files.some((f) => f.name === 'sessions.json'), 'play history (unticked by default) is not in the backup')
  check(b.soundFiles.length === 1, 'the sound file is in the backup')
  check(!JSON.stringify(b).includes('chromium-device-id'), 'no device id is in the backup')
  await shotCard('saved')

  // ---- Advanced, history ticked: the zero-filled sessions.json is left out and named, the rest is backed up
  await set({ uiLevel: 'advanced' })
  await card().getByLabel('Play history').check()
  fs.rmSync(path.join(docDir, saved))
  await card().getByRole('button', { name: 'Back up my settings' }).click()
  await card().getByText('Not included: sessions.json is damaged.').waitFor({ timeout: 15000 })
  const saved2 = fs.readdirSync(docDir).find((f) => f.endsWith('.vizor-backup.json'))
  const b2 = JSON.parse(fs.readFileSync(path.join(docDir, saved2), 'utf8'))
  check(!b2.files.some((f) => f.name === 'sessions.json') && b2.files.some((f) => f.name === 'data.json'), 'the damaged sessions.json is left out, the healthy files are in')
  await shotCard('saved-damaged')
  await set({ uiLevel: 'basic' })

  // ---- preview (dark, Basic)
  fs.copyFileSync(path.join(docDir, saved2), path.join(docDir, 'restore.vizor-backup.json'))
  // A setting changed after the backup, so the preview has something to replace.
  await set({ startMinimized: !demo.settings.startMinimized })
  await card().getByRole('button', { name: 'Restore from a backup' }).click()
  await shotDialog('preview-dark')
  await win.getByRole('button', { name: 'Cancel' }).click()
  await sleep(500)
  check(!fs.existsSync(path.join(dataDir, 'restore-staged')), 'cancelling the preview staged nothing')

  // ---- Advanced: per-area ticks; preview with ticks
  await set({ uiLevel: 'advanced' })
  await shotCard('advanced')
  await card().getByRole('button', { name: 'Restore from a backup' }).click()
  await shotDialog('preview-advanced')
  await win.getByRole('button', { name: 'Cancel' }).click()

  // ---- Debug: the file list
  await set({ uiDebug: true })
  await card().locator('summary').click()
  await sleep(400)
  // The card is taller than the window with the list open: the window is captured with the list at the top.
  await card().locator('.backup-files').evaluate((el) => el.scrollIntoView({ block: 'start' }))
  await sleep(500)
  await win.screenshot({ path: path.join(outDir, 'backup-debug.png') })
  console.log('saved debug')
  await set({ uiDebug: false, uiLevel: 'basic' })

  // ---- light theme and Turkish
  await set({ theme: 'light-blue' })
  await card().getByRole('button', { name: 'Restore from a backup' }).click()
  await shotDialog('preview-light')
  await win.getByRole('button', { name: 'Cancel' }).click()
  await set({ language: 'tr', theme: 'nvidia' })
  await card().getByRole('button', { name: 'Bir yedekten geri yükle' }).click()
  await shotDialog('preview-tr')

  // ---- restore: auto-backup, staged, asks to restart
  await win.getByRole('dialog').getByRole('button', { name: 'Geri yükle' }).click()
  await card().getByText('Bitirmek için Vizor’u yeniden başlatın').waitFor({ timeout: 15000 })
  await shotCard('restart-tr')
  const autos = fs.existsSync(path.join(dataDir, 'backups')) ? fs.readdirSync(path.join(dataDir, 'backups')) : []
  check(autos.length === 1 && autos[0].startsWith('before-restore-'), `the current data was saved first (${autos.join(', ')})`)
  check(fs.existsSync(path.join(dataDir, 'restore-staged', 'data.json')), 'the restore is staged for the next start')
  await set({ language: 'en' })
} finally {
  await close(run)
}

// ---- the next start applies it
run = await launch()
try {
  check(!fs.existsSync(path.join(dataDir, 'restore-staged')), 'the staged folder is gone after the start')
  const d = JSON.parse(fs.readFileSync(path.join(dataDir, 'data.json'), 'utf8'))
  check(d.settings.startMinimized === demo.settings.startMinimized, 'data.json has the backed-up value again')
  check(fs.existsSync(path.join(dataDir, 'backups')), 'the automatic backup is still there')
} finally {
  await close(run)
  fs.rmSync(dataDir, { recursive: true, force: true })
  fs.rmSync(docDir, { recursive: true, force: true })
}
if (failures.length > 0) {
  console.log(`${failures.length} check(s) failed`)
  process.exit(1)
}
console.log('all checks passed')
