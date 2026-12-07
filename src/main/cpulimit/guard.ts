/**
 * cpulimit: the guard. A small hidden PowerShell process that holds a copy of every job handle Vizor
 * creates, and turns the CPU cap off when Vizor goes away without doing it (a crash, Task Manager's "End
 * task", Windows logging off).
 *
 * Why it is needed (checked on Windows 11): when the last handle to a job closes while a process is still
 * in it, the job is NOT destroyed and its cap stays until that process exits. Without the guard, a crash
 * would leave a capped browser slow until it is restarted. KILL_ON_JOB_CLOSE is never set, so nothing is
 * ever ended by a job closing.
 *
 * How it works:
 *  - Vizor listens on a named pipe with a random name; the guard connects to it and says "ready <pid>".
 *  - For each job: Vizor copies the handle into the guard (DuplicateHandle), sends "hold <value>" and
 *    waits for "held <value>" BEFORE any process goes into the job. "drop <value>" closes the copy.
 *  - When the pipe breaks (Vizor is gone), the guard sets every job it still holds to "no cap", closes the
 *    handles, writes one line to cpulimit-guard.log and exits. At a normal end Vizor turns the caps off
 *    itself, drops every copy and closes the pipe: the guard then has nothing to do and writes nothing.
 *  - It is started through `cmd /c start /b`: a child Node starts directly is put in libuv's job that
 *    ends the child together with Vizor, which would end the guard exactly when it is needed. The process
 *    `start` creates is outside that job (the job allows silent breakaway). PowerShell is used because it
 *    is on every Windows; it does not run with a detached console, hence `start /b` and not `detached`.
 *  - Its code is the fixed script below (nothing from outside is part of it); the only inputs are the pipe
 *    name and the log path, in environment variables, and handle numbers matched by a regex.
 * What it can not cover: "End process tree" on Vizor in Task Manager ends the guard too. Then the cap
 * stays until the capped programs are restarted.
 */
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import net from 'node:net'
import { duplicateJobInto, type NativeJob } from './native'
import type { JobHolder } from './jobs'

export const GUARD_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "Add-Type -Namespace Vizor -Name JobGuard -MemberDefinition '[DllImport(\"kernel32.dll\", SetLastError = true)] public static extern bool SetInformationJobObject(IntPtr j, int c, uint[] i, uint l); [DllImport(\"kernel32.dll\")] public static extern bool CloseHandle(IntPtr h);'",
  '$held = @{}',
  "$pipe = New-Object System.IO.Pipes.NamedPipeClientStream('.', $env:VIZOR_CPULIMIT_PIPE, [System.IO.Pipes.PipeDirection]::InOut)",
  '$pipe.Connect(15000)',
  '$r = New-Object System.IO.StreamReader($pipe)',
  '$w = New-Object System.IO.StreamWriter($pipe)',
  '$w.AutoFlush = $true',
  '$w.WriteLine("ready $PID")',
  'while ($true) {',
  '  try { $line = $r.ReadLine() } catch { $line = $null }',
  '  if ($null -eq $line) { break }',
  "  if ($line -match '^hold (\\d{1,20})$') { $held[$Matches[1]] = [IntPtr][long]$Matches[1]; $w.WriteLine(\"held $($Matches[1])\") }",
  "  elseif ($line -match '^drop (\\d{1,20})$') { if ($held.ContainsKey($Matches[1])) { [void][Vizor.JobGuard]::CloseHandle($held[$Matches[1]]); $held.Remove($Matches[1]) }; $w.WriteLine(\"dropped $($Matches[1])\") }",
  '}',
  'if ($held.Count -eq 0) { exit 0 }',
  '$lifted = 0; $failed = @()',
  'foreach ($k in @($held.Keys)) {',
  "  if ([Vizor.JobGuard]::SetInformationJobObject($held[$k], 15, [uint32[]](0, 0), 8)) { $lifted++ } else { $failed += [string][Runtime.InteropServices.Marshal]::GetLastWin32Error() }",
  '  [void][Vizor.JobGuard]::CloseHandle($held[$k])',
  '}',
  "Add-Content -LiteralPath $env:VIZOR_CPULIMIT_LOG -Value ('{0} guard {1}: lifted {2} failed {3}' -f (Get-Date).ToString('o'), $PID, $lifted, $failed.Count)"
].join('\n')

/** The guard as the pool sees it. */
export interface CapGuard<J> extends JobHolder<J> {
  start(): Promise<void>
  /** Close the pipe; the guard exits. Resolves when it is gone. */
  stop(): Promise<void>
  pid(): number | null
  /** Called when the guard went away while Vizor still runs (the caps are no longer covered). */
  onLost(cb: (why: string) => void): void
}

export interface GuardDeps {
  logPath: string
  /** The image name of a PID (lower case), to check what connected is a PowerShell; null when gone. */
  nameOf: (pid: number) => string | null
  log: (line: string) => void
  readyTimeoutMs?: number
  ackTimeoutMs?: number
}

const encoded = (script: string): string => Buffer.from(script, 'utf16le').toString('base64')

export class PowerShellGuard implements CapGuard<NativeJob> {
  private server: net.Server | null = null
  private sock: net.Socket | null = null
  private guardPid: number | null = null
  private buffer = ''
  private readonly waiting = new Map<string, () => void>()
  private readonly remote = new Map<NativeJob, string>()
  private lost: ((why: string) => void) | null = null
  private stopping = false

  constructor(private readonly d: GuardDeps) {}

  pid(): number | null {
    return this.guardPid
  }

  onLost(cb: (why: string) => void): void {
    this.lost = cb
  }

  async start(): Promise<void> {
    if (this.sock) return
    this.stopping = false
    const name = `vizor-cpulimit-${crypto.randomBytes(16).toString('hex')}`
    const timeoutMs = this.d.readyTimeoutMs ?? 30000
    const sock = await new Promise<net.Socket>((resolve, reject) => {
      const timer = setTimeout(() => {
        server.close()
        reject(new Error(`the guard process did not start within ${Math.round(timeoutMs / 1000)} s`))
      }, timeoutMs)
      const server = net.createServer({ allowHalfOpen: false }, (s) => {
        server.close() // one guard, one connection
        clearTimeout(timer)
        resolve(s)
      })
      server.maxConnections = 1
      server.on('error', (err) => {
        clearTimeout(timer)
        reject(err)
      })
      this.server = server
      server.listen(`\\\\.\\pipe\\${name}`, () => {
        const child = spawn('cmd.exe', ['/d', '/c', 'start', '""', '/b', 'powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded(GUARD_SCRIPT)], {
          windowsVerbatimArguments: true,
          windowsHide: true,
          stdio: 'ignore',
          env: { ...process.env, VIZOR_CPULIMIT_PIPE: name, VIZOR_CPULIMIT_LOG: this.d.logPath }
        })
        child.on('error', (err) => {
          clearTimeout(timer)
          server.close()
          reject(new Error(`the guard process could not be started: ${err.message}`, { cause: err }))
        })
      })
    })
    this.server = null
    this.sock = sock
    sock.setEncoding('utf8')
    sock.on('data', (chunk: string) => this.onData(chunk))
    sock.on('error', (err) => this.d.log(`cpulimit: guard pipe error: ${err.message}`))
    sock.on('close', () => {
      const wasOn = this.sock === sock
      this.sock = null
      this.guardPid = null
      this.remote.clear()
      if (wasOn && !this.stopping) this.lost?.('the guard process stopped')
    })
    const ready = await this.waitFor('ready', timeoutMs)
    const pid = Number(ready)
    const image = Number.isInteger(pid) && pid > 4 ? this.d.nameOf(pid) : null
    if (image !== 'powershell.exe') {
      this.stopping = true
      sock.destroy()
      throw new Error(`the guard pipe was answered by ${image ?? 'an unknown process'} (PID ${ready}), not the guard; nothing was capped`)
    }
    this.guardPid = pid
    this.d.log(`cpulimit: guard running (PID ${pid})`)
  }

  private onData(chunk: string): void {
    this.buffer += chunk
    const lines = this.buffer.split(/\r?\n/)
    this.buffer = lines.pop() ?? ''
    if (this.buffer.length > 4096) this.buffer = ''
    for (const line of lines) {
      const m = /^(ready|held|dropped) (\d{1,20})$/.exec(line.trim())
      if (!m) continue
      const key = m[1] === 'ready' ? 'ready' : `${m[1]} ${m[2]}`
      const w = this.waiting.get(key)
      if (m[1] === 'ready') this.readyValue = m[2] ?? ''
      if (w) {
        this.waiting.delete(key)
        w()
      }
    }
  }

  private readyValue = ''

  private waitFor(key: string, timeoutMs: number): Promise<string> {
    if (key === 'ready' && this.readyValue !== '') return Promise.resolve(this.readyValue)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(key)
        reject(new Error(`the guard process did not answer "${key}" within ${Math.round(timeoutMs / 1000)} s`))
      }, timeoutMs)
      this.waiting.set(key, () => {
        clearTimeout(timer)
        resolve(key === 'ready' ? this.readyValue : key)
      })
    })
  }

  private send(line: string): void {
    if (!this.sock || this.guardPid === null) throw new Error('the guard process is not running')
    this.sock.write(`${line}\n`)
  }

  async hold(job: NativeJob): Promise<void> {
    if (this.guardPid === null) throw new Error('the guard process is not running, so no cap is set')
    const value = duplicateJobInto(job, this.guardPid)
    this.remote.set(job, value)
    const ack = this.waitFor(`held ${value}`, this.d.ackTimeoutMs ?? 10000)
    this.send(`hold ${value}`)
    await ack
  }

  async drop(job: NativeJob): Promise<void> {
    const value = this.remote.get(job)
    if (value === undefined || !this.sock) return
    this.remote.delete(job)
    const ack = this.waitFor(`dropped ${value}`, this.d.ackTimeoutMs ?? 10000)
    this.send(`drop ${value}`)
    await ack
  }

  async stop(): Promise<void> {
    this.stopping = true
    this.server?.close()
    this.server = null
    const sock = this.sock
    if (!sock) return
    await new Promise<void>((resolve) => {
      sock.once('close', () => resolve())
      sock.end()
      setTimeout(() => {
        sock.destroy()
        resolve()
      }, 5000).unref()
    })
    this.readyValue = ''
  }
}

/** Safe mode and tests: holds nothing, can be told to fail or to go away. */
export class MemoryGuard<J> implements CapGuard<J> {
  running = false
  held = new Set<J>()
  failStart: string | null = null
  failHold: string | null = null
  private lost: ((why: string) => void) | null = null

  async start(): Promise<void> {
    if (this.failStart) throw new Error(this.failStart)
    this.running = true
  }

  async stop(): Promise<void> {
    this.running = false
  }

  pid(): number | null {
    return this.running ? 4242 : null
  }

  onLost(cb: (why: string) => void): void {
    this.lost = cb
  }

  async hold(job: J): Promise<void> {
    if (!this.running) throw new Error('the guard process is not running, so no cap is set')
    if (this.failHold) throw new Error(this.failHold)
    this.held.add(job)
  }

  async drop(job: J): Promise<void> {
    this.held.delete(job)
  }

  /** Simulate the guard being ended while a session runs. */
  kill(): void {
    this.running = false
    this.held.clear()
    this.lost?.('the guard process stopped')
  }
}
