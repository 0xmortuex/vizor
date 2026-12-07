// Measures Vizor's own CPU and memory use (docs/perf-baseline.md).
//
//  - Starts ONE safe-mode app at a time from the build (`pnpm build:app` first; electron-vite preview
//    --skipBuild, VIZOR_SAFE_MODE=1) against a throwaway data folder, the fake mic engine and the fixtures
//    the e2e run uses. Nothing on this PC is changed; the mic and voice engines are never started.
//  - The main process is opened with --inspect on a loopback port; the probe only READS through it
//    (app.getAppMetrics) and counts every child process the app starts (ChildProcess.prototype.spawn and
//    the child_process sync calls are wrapped, in the probe's run only).
//  - From outside, one PowerShell loop reads the whole process tree below the Electron main process every
//    2 s (Win32_Process: working set, private bytes, CPU time), so helper processes the app keeps running
//    (typeperf, engines) are counted too.
//  - States: dashboard (window open on the Dashboard), tray (window hidden to the tray, as the close
//    button does), game (a dummy "game", a copy of PING.EXE named like the demo profile's exe, runs and
//    the stats overlay is shown; the main window is hidden).
//  - Ends what it started one PID at a time (scripts/lib/probe-stop.mjs), after asking the app to quit.
//
// Run: pnpm build:app && node scripts/perf-probe.mjs [--states dashboard,tray,game] [--seconds 120]
//        [--label before] [--out <file.json>]
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { endPidIfExe, stopDevApp } from './lib/probe-stop.mjs'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const argValue = (name) => {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}
const states = (argValue('--states') ?? 'dashboard,tray,game').split(',')
const seconds = Number(argValue('--seconds') ?? 120)
const label = argValue('--label') ?? 'run'
const outFile = argValue('--out') ?? path.join(os.tmpdir(), `vizor-perf-${label}.json`)
const port = Number(argValue('--port') ?? 9461)
const inspectPort = Number(argValue('--inspect-port') ?? 9462)
const cli = path.join(root, 'node_modules', 'electron-vite', 'bin', 'electron-vite.js')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const GAME_EXE = 'DemoPerfGame.exe'

// ---- throwaway environment (as scripts/e2e.mjs) ------------------------------------------------------
const made = []
function mkdtemp(prefix) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  made.push(d)
  return d
}
function makeEnvironment() {
  const dataDir = mkdtemp('vizor-perf-')
  const fx = path.join(dataDir, 'fixture')
  fs.mkdirSync(fx, { recursive: true })
  const demo = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'demo-data.json'), 'utf8'))
  demo.games[0].exe = GAME_EXE
  demo.games[0].name = 'Demo Perf Game'
  fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(demo, null, 2))
  const fakeEngine = path.join(root, 'tests', 'fixtures', 'fake-mic-engine.mjs')
  fs.writeFileSync(
    path.join(dataDir, 'mic.json'),
    JSON.stringify({ version: 1, app: { startProcessing: false, startMinimised: false, enginePath: fakeEngine, importPath: null }, settings: { auto_level: true, target: -14, drive: 3, clarity: 7, denoise: 0.7, gain: 10, threshold: -24, ratio: 3, makeup: 6, gate: true, gate_threshold: -52, gate_range: 60, highpass: 80, release: 80, ceiling: -1, max_boost: 45, level_speed: 1200, call_safe: false, preset: 'Clear', input_name: null, output_name: null, monitor_name: null }, extra: {} })
  )
  const toolsFx = mkdtemp('vizor-perf-tools-')
  const steamapps = path.join(fx, 'lib', 'Steam', 'steamapps')
  fs.mkdirSync(steamapps, { recursive: true })
  fs.writeFileSync(path.join(steamapps, 'libraryfolders.vdf'), '"libraryfolders"\n{\n}\n')
  fs.writeFileSync(path.join(fx, 'zapret-fixture.json'), JSON.stringify({ tasksXml: '<Tasks></Tasks>', startupItems: [], runKeys: [], winwsProcesses: [], files: {}, autostartXml: null, goodbyeDpiPids: [] }))
  const dead = { host: '127.0.0.1', port: 9 }
  fs.writeFileSync(
    path.join(fx, 'netq-fixture.json'),
    JSON.stringify({ presetServers: { cloudflare: ['127.0.0.1'], google: ['127.0.0.1'], quad9: ['127.0.0.1'] }, systemDns: ['127.0.0.1'], ispServers: ['127.0.0.1'], gateway: null, internet: dead, httpsUrl: 'http://127.0.0.1:9/' })
  )
  const docDir = path.join(fx, 'doctor')
  fs.mkdirSync(docDir)
  const env = {
    ...process.env,
    VIZOR_SAFE_MODE: '1',
    VIZOR_DATA_DIR: dataDir,
    VIZOR_TOOLS_FIXTURE: toolsFx,
    VIZOR_ZAPRET_FIXTURE: path.join(fx, 'zapret-fixture.json'),
    VIZOR_LIBRARY_FIXTURE: path.join(fx, 'lib'),
    VIZOR_NETQ_FIXTURE: path.join(fx, 'netq-fixture.json'),
    VIZOR_DOCTOR_DIR: docDir
  }
  return { dataDir, env }
}

// ---- the main-process inspector (read-only use) -----------------------------------------------------
class Inspector {
  constructor(ws) {
    this.ws = ws
    this.id = 0
    this.pending = new Map()
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data))
      if (msg.id && this.pending.has(msg.id)) {
        this.pending.get(msg.id)(msg)
        this.pending.delete(msg.id)
      }
    })
  }
  static async connect() {
    for (let i = 0; i < 120; i++) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${inspectPort}/json/list`)).json()
        if (list.length > 0) {
          const ws = new WebSocket(list[0].webSocketDebuggerUrl)
          await new Promise((res, rej) => {
            ws.addEventListener('open', res, { once: true })
            ws.addEventListener('error', rej, { once: true })
          })
          return new Inspector(ws)
        }
      } catch {
        // not up yet
      }
      await sleep(500)
    }
    throw new Error(`the main process did not open the inspector port ${inspectPort}`)
  }
  async eval(expression) {
    const id = ++this.id
    const done = new Promise((res) => this.pending.set(id, res))
    this.ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, includeCommandLineAPI: true, awaitPromise: true, returnByValue: true } }))
    const msg = await done
    if (msg.error) throw new Error(`inspector: ${msg.error.message}`)
    if (msg.result.exceptionDetails) throw new Error(`inspector: ${msg.result.exceptionDetails.exception?.description ?? msg.result.exceptionDetails.text}`)
    return msg.result.result.value
  }
  close() {
    this.ws.close()
  }
}

// Counts the child processes the app starts from now on (async spawns all go through ChildProcess.prototype.spawn).
const HOOK = `(() => {
  const cp = require('node:child_process')
  if (globalThis.__perfSpawns) return 'already'
  const log = []
  globalThis.__perfSpawns = log
  const base = (f) => String(f || '?').split(/[\\\\/]/).pop().toLowerCase()
  const origSpawn = cp.ChildProcess.prototype.spawn
  cp.ChildProcess.prototype.spawn = function (opts) {
    const args = (opts && opts.args) || []
    log.push({ t: Date.now(), file: base(opts && opts.file), arg: args.slice(1).join(' ').slice(0, 400) })
    return origSpawn.call(this, opts)
  }
  for (const name of ['spawnSync', 'execSync', 'execFileSync']) {
    const orig = cp[name]
    cp[name] = function (file, ...rest) {
      const a = Array.isArray(rest[0]) ? rest[0] : []
      log.push({ t: Date.now(), file: base(String(file).split(' ')[0]), arg: a.join(' ').slice(0, 400), sync: true })
      return orig.call(this, file, ...rest)
    }
  }
  return 'hooked'
})()`

const METRICS = `(() => {
  const { app } = require('electron')
  return app.getAppMetrics().map((m) => ({ pid: m.pid, type: m.type, name: m.name || m.serviceName || '', cpu: m.cpu.percentCPUUsage, ws: m.memory.workingSetSize, priv: m.memory.privateBytes }))
})()`

const WINDOWS = `(() => require('electron').BrowserWindow.getAllWindows().map((w) => ({ id: w.id, title: w.getTitle(), visible: w.isVisible(), url: w.webContents.getURL().split('/').pop() })))()`

// ---- outside view: the process tree under the Electron main process ---------------------------------
function startTreeSampler(mainPid, outPath) {
  const ps = `
$root = ${Number(mainPid)}
while ($true) {
  $all = Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name,WorkingSetSize,PrivatePageCount,KernelModeTime,UserModeTime
  $kids = @{}
  foreach ($p in $all) { if (-not $kids.ContainsKey([int]$p.ParentProcessId)) { $kids[[int]$p.ParentProcessId] = @() }; $kids[[int]$p.ParentProcessId] += $p }
  $byId = @{}; foreach ($p in $all) { $byId[[int]$p.ProcessId] = $p }
  if (-not $byId.ContainsKey($root)) { break }
  $out = @(); $queue = @($root)
  while ($queue.Count -gt 0) {
    $id = $queue[0]; $queue = @($queue | Select-Object -Skip 1)
    $p = $byId[$id]
    if ($p) { $out += [pscustomobject]@{ pid = [int]$p.ProcessId; name = $p.Name; ws = [int64]$p.WorkingSetSize; priv = [int64]$p.PrivatePageCount; cpu100ns = [int64]$p.KernelModeTime + [int64]$p.UserModeTime } }
    if ($kids.ContainsKey($id)) { foreach ($k in $kids[$id]) { $queue += [int]$k.ProcessId } }
  }
  $line = [pscustomobject]@{ t = [DateTimeOffset]::Now.ToUnixTimeMilliseconds(); procs = $out } | ConvertTo-Json -Compress -Depth 4
  Add-Content -LiteralPath '${outPath.replace(/'/g, "''")}' -Value $line
  Start-Sleep -Milliseconds 2000
}`
  return spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: 'ignore', windowsHide: true })
}

// ---- a Windows job object around the app: CPU and process counts INCLUDING short-lived children ------
// The dev server is put in the job right after it starts (before it starts Electron), so every process
// the app starts is in it. The job's accounting keeps the CPU time of processes that have ended.
const JOB_PS = `
Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
public static class PerfJob {
  [DllImport("kernel32.dll", SetLastError=true)] public static extern IntPtr CreateJobObject(IntPtr a, string n);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern IntPtr OpenProcess(uint acc, bool inh, int pid);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool AssignProcessToJobObject(IntPtr job, IntPtr proc);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool QueryInformationJobObject(IntPtr job, int cls, long[] info, int len, IntPtr ret);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool IsProcessInJob(IntPtr proc, IntPtr job, out bool result);
}
"@
$job = [PerfJob]::CreateJobObject([IntPtr]::Zero, $null)
[Console]::Out.WriteLine('ready'); [Console]::Out.Flush()
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null -or $line -eq 'exit') { break }
  $parts = $line.Split(' ')
  if ($parts[0] -eq 'assign') {
    $h = [PerfJob]::OpenProcess(0x1F0FFF, $false, [int]$parts[1])
    $ok = [PerfJob]::AssignProcessToJobObject($job, $h)
    [Console]::Out.WriteLine("assigned $ok")
  } elseif ($parts[0] -eq 'injob') {
    $h = [PerfJob]::OpenProcess(0x1000, $false, [int]$parts[1])
    $r = $false; [void][PerfJob]::IsProcessInJob($h, $job, [ref]$r)
    [Console]::Out.WriteLine("injob $r")
  } else {
    $i = New-Object long[] 6
    [void][PerfJob]::QueryInformationJobObject($job, 1, $i, 48, [IntPtr]::Zero)
    $total = [int64]($i[4] -shr 32); $active = [int64]($i[5] -band 0xffffffffL)
    [Console]::Out.WriteLine("acct $($i[0] + $i[1]) $total $active")
  }
  [Console]::Out.Flush()
}`
class JobHelper {
  constructor() {
    const file = path.join(mkdtemp('vizor-perf-job-'), 'job.ps1')
    fs.writeFileSync(file, JOB_PS)
    this.proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true })
    this.buf = ''
    this.waiters = []
    this.proc.stdout.on('data', (d) => {
      this.buf += d
      let i
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim()
        this.buf = this.buf.slice(i + 1)
        if (line && this.waiters.length > 0) this.waiters.shift()(line)
      }
    })
    this.ready = this.next()
  }
  next() {
    return new Promise((r) => this.waiters.push(r))
  }
  async ask(cmd) {
    const p = this.next()
    this.proc.stdin.write(cmd + '\r\n')
    return p
  }
  async acct() {
    const [, cpu, total, active] = (await this.ask('acct')).split(' ')
    return { cpuSec: Number(cpu) / 1e7, total: Number(total), active: Number(active) }
  }
  close() {
    this.proc.stdin.write('exit\r\n')
  }
}

/** CPU time a bare PowerShell start costs (the app's repeated reads pay it every time). */
function powershellStartCost() {
  const runs = []
  for (let i = 0; i < 3; i++) {
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[int](Get-Process -Id $PID).TotalProcessorTime.TotalMilliseconds'], { encoding: 'utf8' })
    runs.push(Number(r.stdout.trim()))
  }
  runs.sort((a, b) => a - b)
  return runs[1]
}

// ---- one state ---------------------------------------------------------------------------------------
function summarize(state, samples, appMetrics, spawns, secs, cores) {
  // samples: [{t, procs:[{pid,name,ws,priv,cpu100ns}]}]
  const first = samples[0]
  const last = samples[samples.length - 1]
  const cpuOf = (s) => new Map(s.procs.map((p) => [p.pid, p.cpu100ns]))
  const wall = (last.t - first.t) / 1000
  const a = cpuOf(first)
  const b = cpuOf(last)
  let cpuSec = 0
  for (const [pid, v] of b) cpuSec += (v - (a.get(pid) ?? 0)) / 1e7
  // per-interval CPU (only processes seen in both samples)
  const steps = []
  for (let i = 1; i < samples.length; i++) {
    const p = cpuOf(samples[i - 1])
    let d = 0
    for (const [pid, v] of cpuOf(samples[i])) if (p.has(pid)) d += (v - p.get(pid)) / 1e7
    steps.push((d / ((samples[i].t - samples[i - 1].t) / 1000)) * 100)
  }
  const mb = (x) => Math.round((x / 1048576) * 10) / 10
  const wsAvg = samples.reduce((s, x) => s + x.procs.reduce((q, p) => q + p.ws, 0), 0) / samples.length
  const privAvg = samples.reduce((s, x) => s + x.procs.reduce((q, p) => q + p.priv, 0), 0) / samples.length
  const byName = {}
  for (const p of last.procs) {
    const k = p.name.toLowerCase()
    byName[k] = byName[k] ?? { count: 0, wsMB: 0, privMB: 0 }
    byName[k].count++
    byName[k].wsMB = Math.round((byName[k].wsMB + p.ws / 1048576) * 10) / 10
    byName[k].privMB = Math.round((byName[k].privMB + p.priv / 1048576) * 10) / 10
  }
  // getAppMetrics: average CPU per process type, last memory per type
  const types = {}
  for (const snap of appMetrics) for (const m of snap) {
    const k = m.type + (m.name ? `:${m.name}` : '')
    types[k] = types[k] ?? { cpuSum: 0, n: 0, wsKB: 0, privKB: 0 }
    types[k].cpuSum += m.cpu
    types[k].n++
  }
  for (const m of appMetrics[appMetrics.length - 1] ?? []) {
    const k = m.type + (m.name ? `:${m.name}` : '')
    types[k].wsKB = m.ws
    types[k].privKB = m.priv ?? 0
  }
  const electron = Object.fromEntries(Object.entries(types).map(([k, v]) => [k, { cpuAvgPctOfCore: Math.round((v.cpuSum / v.n) * 100) / 100, wsMB: Math.round(v.wsKB / 102.4) / 10, privMB: Math.round(v.privKB / 102.4) / 10 }]))
  const spawnByFile = {}
  for (const s of spawns) {
    const k = s.file + (s.file.startsWith('powershell') ? ` ${s.arg.slice(0, 70)}` : '')
    spawnByFile[k] = (spawnByFile[k] ?? 0) + 1
  }
  const minutes = secs / 60
  return {
    state,
    seconds: Math.round(wall),
    processes: last.procs.length,
    workingSetMB: { avg: mb(wsAvg), last: mb(last.procs.reduce((q, p) => q + p.ws, 0)) },
    privateMB: { avg: mb(privAvg), last: mb(last.procs.reduce((q, p) => q + p.priv, 0)) },
    cpu: {
      avgPctOfCore: Math.round((cpuSec / wall) * 1000) / 10,
      peakPctOfCore: Math.round(Math.max(...steps) * 10) / 10,
      avgPctOfMachine: Math.round((cpuSec / wall / cores) * 1000) / 10,
      peakPctOfMachine: Math.round((Math.max(...steps) / cores) * 10) / 10
    },
    spawnsPerMinute: Math.round((spawns.length / minutes) * 10) / 10,
    spawnsByProgram: Object.fromEntries(Object.entries(spawnByFile).sort((x, y) => y[1] - x[1])),
    tree: byName,
    electron
  }
}

async function measureState(state) {
  const { dataDir, env } = makeEnvironment()
  let dummy = null
  let dummyExe = null
  if (state === 'game') {
    const dummyDir = mkdtemp('vizor-perf-game-')
    dummyExe = path.join(dummyDir, GAME_EXE)
    fs.copyFileSync('C:\\Windows\\System32\\PING.EXE', dummyExe)
    dummy = spawn(dummyExe, ['-n', '100000', '127.0.0.1'], { windowsHide: true, stdio: 'ignore' })
    console.log('dummy game PID', dummy.pid)
  }
  const job = new JobHelper()
  await job.ready
  const child = spawn(process.execPath, [cli, 'preview', '--skipBuild', '--', `--remote-debugging-port=${port}`, `--inspect=127.0.0.1:${inspectPort}`], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  let log = ''
  child.stdout.on('data', (d) => (log += d))
  child.stderr.on('data', (d) => (log += d))
  const assigned = await job.ask(`assign ${child.pid}`)
  console.log(`[${state}] dev app PID ${child.pid} (${assigned}), data ${dataDir}`)
  const samplePath = path.join(dataDir, 'tree-samples.jsonl')
  let sampler = null
  let insp = null
  try {
    insp = await Inspector.connect()
    await insp.eval(HOOK)
    // The Electron main process: the electron.exe child of the dev server.
    let mainPid = null
    for (let i = 0; i < 60 && mainPid === null; i++) {
      mainPid = await insp.eval('process.pid')
    }
    // Wait for the main window to finish loading.
    for (let i = 0; i < 120; i++) {
      const wins = await insp.eval(WINDOWS)
      if (wins.some((w) => w.url.startsWith('index.html') && w.visible)) break
      await sleep(500)
    }
    console.log(`[${state}] main PID ${mainPid}; settling 20 s`)
    if (state === 'tray' || state === 'game') {
      // As the close button does: hide the window to the tray.
      await insp.eval(`require('electron').BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('index.html')).close()`)
    }
    if (state === 'game') {
      await sleep(4000)
      await insp.eval(`require('electron').BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('index.html')).webContents.executeJavaScript("window.vizor.invoke('overlay:toggle')")`)
    }
    await sleep(20000)
    const wins = await insp.eval(WINDOWS)
    console.log(`[${state}] windows:`, JSON.stringify(wins))
    await insp.eval('globalThis.__perfSpawns.length = 0')
    const rendererPid = (await insp.eval(METRICS)).find((m) => m.type === 'Tab')?.pid
    console.log(`[${state}] main ${await job.ask(`injob ${mainPid}`)}, renderer ${await job.ask(`injob ${rendererPid}`)}`)
    const acct0 = await job.acct()
    sampler = startTreeSampler(mainPid, samplePath)
    const appMetrics = []
    await insp.eval(METRICS) // resets getAppMetrics' CPU window
    const t0 = Date.now()
    while (Date.now() - t0 < seconds * 1000) {
      await sleep(5000)
      appMetrics.push(await insp.eval(METRICS))
    }
    const spawns = await insp.eval('globalThis.__perfSpawns.slice()')
    const acct1 = await job.acct()
    const jobWall = (Date.now() - t0) / 1000
    const winsAfter = await insp.eval(WINDOWS)
    sampler.kill()
    sampler = null
    const lines = fs.readFileSync(samplePath, 'utf8').trim().split(/\r?\n/).map((l) => JSON.parse(l))
    for (const l of lines) l.procs = Array.isArray(l.procs) ? l.procs : [l.procs]
    const result = summarize(state, lines, appMetrics, spawns, seconds, os.cpus().length)
    result.windows = winsAfter
    // The job: every process of the app, including the ones that started and ended between two samples.
    result.job = {
      cpuAvgPctOfCore: Math.round(((acct1.cpuSec - acct0.cpuSec) / jobWall) * 1000) / 10,
      cpuAvgPctOfMachine: Math.round(((acct1.cpuSec - acct0.cpuSec) / jobWall / os.cpus().length) * 1000) / 10,
      processesStartedPerMinute: Math.round(((acct1.total - acct0.total) / (jobWall / 60)) * 10) / 10,
      activeAtEnd: acct1.active
    }
    // Every distinct program and command line other than the pings, with how often and when (s into the window).
    const distinct = new Map()
    for (const sp of spawns) {
      if (sp.file === 'ping.exe') continue
      const key = `${sp.file} ${sp.arg}`
      const d = distinct.get(key) ?? { cmd: key.slice(0, 400), count: 0, atSec: [] }
      d.count++
      d.atSec.push(Math.round((sp.t - t0) / 1000))
      distinct.set(key, d)
    }
    result.otherSpawns = [...distinct.values()]
    // What the overlay shows at the end (the readings must still be live), and the Dashboard's ping row.
    if (state === 'game') result.overlayText = await insp.eval(`require('electron').BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('overlay.html')).webContents.executeJavaScript('document.body.innerText')`)
    if (state === 'dashboard') result.dashboardText = await insp.eval(`require('electron').BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('index.html')).webContents.executeJavaScript('document.querySelector("main")?.innerText ?? ""')`)
    // Quit the way the tray's Quit does, so helper processes are ended by the app itself.
    await insp.eval(`require('electron').app.quit()`).catch(() => undefined)
    return result
  } finally {
    if (sampler) sampler.kill()
    insp?.close()
    job.close()
    await sleep(4000)
    const res = stopDevApp({ pid: child.pid, port, cli, dataDir, root })
    if (res.notKilled.length > 0) console.log('PIDs NOT ended:', res.notKilled.join(', '))
    if (dummy) console.log('dummy game:', endPidIfExe(dummy.pid, dummyExe).reason)
    await sleep(1500)
    if (log.includes('Error') && process.env.PERF_SHOW_LOG) console.log(log.slice(-3000))
  }
}

const psCost = powershellStartCost()
console.log(`a bare PowerShell start costs ${psCost} ms of CPU`)
const results = { label, when: new Date().toISOString(), cores: os.cpus().length, powershellStartCpuMs: psCost, states: [] }
for (const s of states) {
  const r = await measureState(s)
  results.states.push(r)
  console.log(JSON.stringify({ state: r.state, ws: r.workingSetMB, priv: r.privateMB, cpu: r.cpu, spawnsPerMinute: r.spawnsPerMinute, spawns: r.spawnsByProgram }, null, 1))
}
fs.writeFileSync(outFile, JSON.stringify(results, null, 2))
console.log('wrote', outFile)
for (const d of made) fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 })
