/**
 * stayingame: the Windows keys off while a game is in front, with the low-level keyboard hook Microsoft
 * documents for games ("Disabling shortcut keys in games").
 *
 * Where the hook lives: a WH_KEYBOARD_LL hook is called on the thread that set it, and only while that thread
 * waits in its message loop; Windows holds EVERY key press of the PC until the hook returns (up to the
 * LowLevelHooksTimeout, then it skips the hook, and drops it after repeated time-outs). Electron's main thread
 * runs the whole app and can be busy for many milliseconds, and the helper is a plain Node process without a
 * Win32 message loop, so neither is used. The hook gets its own worker thread that does nothing else: it sets
 * the hook, then waits in GetMessageW until it is told to stop (WM_QUIT). The hook itself only reads the key
 * code, and for a Windows key, which process owns the window in front: a few microseconds per key.
 * The hook ends with the thread, so a crash of Vizor leaves nothing behind.
 */
import { Worker } from 'node:worker_threads'
import { t } from '../i18n'

const VK_LWIN = 0x5b
const VK_RWIN = 0x5c
export const WIN_KEYS: readonly number[] = [VK_LWIN, VK_RWIN]

// Plain JavaScript run with `eval`, so it needs no separate bundle entry; koffi is required by its full path.
// shortcut: a game that runs as administrator gets no help (Windows does not pass its keys to a hook of a
// normal-rights program), upgrade by setting the hook from the admin helper with its own message-loop thread.
const WORKER_JS = `
const { parentPort, workerData } = require('node:worker_threads')
function main() {
  const koffi = require(workerData.koffi)
  const user32 = koffi.load('user32.dll')
  const kernel32 = koffi.load('kernel32.dll')
  const Proc = koffi.proto('intptr_t __stdcall VizorStayKeyProc(int nCode, uintptr_t wParam, void *lParam)')
  const SetWindowsHookExW = user32.func('void * __stdcall SetWindowsHookExW(int id, VizorStayKeyProc *fn, void *hmod, uint32_t tid)')
  const CallNextHookEx = user32.func('intptr_t __stdcall CallNextHookEx(void *hhk, int nCode, uintptr_t wParam, void *lParam)')
  const UnhookWindowsHookEx = user32.func('int __stdcall UnhookWindowsHookEx(void *hhk)')
  const GetMessageW = user32.func('int __stdcall GetMessageW(_Out_ uint8_t *msg, void *hwnd, uint32_t a, uint32_t b)')
  const PeekMessageW = user32.func('int __stdcall PeekMessageW(_Out_ uint8_t *msg, void *hwnd, uint32_t a, uint32_t b, uint32_t r)')
  const GetForegroundWindow = user32.func('void * __stdcall GetForegroundWindow()')
  const GetWindowThreadProcessId = user32.func('uint32_t __stdcall GetWindowThreadProcessId(void *h, _Out_ uint32_t *pid)')
  const GetCurrentThreadId = kernel32.func('uint32_t __stdcall GetCurrentThreadId()')
  const GetModuleHandleW = kernel32.func('void * __stdcall GetModuleHandleW(void *name)')
  const GetLastError = kernel32.func('uint32_t __stdcall GetLastError()')
  const block = new Set(workerData.vks)
  const pids = new Set(workerData.pids)
  const pid = new Uint32Array(1)
  const proc = koffi.register((nCode, wParam, lParam) => {
    // HC_ACTION and a blocked key: swallowed only while one of the game's processes owns the window in front.
    if (nCode === 0 && block.has(koffi.decode(lParam, 'uint32_t'))) {
      const h = GetForegroundWindow()
      if (h && GetWindowThreadProcessId(h, pid) !== 0 && pids.has(pid[0])) return 1
    }
    return CallNextHookEx(null, nCode, wParam, lParam)
  }, koffi.pointer(Proc))
  const msg = new Uint8Array(48)
  PeekMessageW(msg, null, 0, 0, 0) // gives this thread its message queue before anyone posts to it
  const hook = SetWindowsHookExW(13, proc, GetModuleHandleW(null), 0) // WH_KEYBOARD_LL
  if (!hook) {
    parentPort.postMessage({ type: 'error', error: 'SetWindowsHookExW failed (Win32 error ' + GetLastError() + ')' })
    return
  }
  parentPort.postMessage({ type: 'ready', threadId: GetCurrentThreadId() })
  let r
  while ((r = GetMessageW(msg, null, 0, 0)) > 0) {}
  UnhookWindowsHookEx(hook)
  koffi.unregister(proc)
  if (r < 0) parentPort.postMessage({ type: 'error', error: 'GetMessageW failed (Win32 error ' + GetLastError() + ')' })
}
main()
`

export interface WinKeyHookDeps {
  /** koffi's entry file, required by the worker. */
  koffiPath: string
  /** PostThreadMessageW(WM_QUIT): ends the hook thread's message loop. */
  postQuit: (threadId: number) => void
  problem: (message: string) => void
  log: (line: string) => void
  /** The keys to block; the Windows keys unless a test says otherwise. */
  keys?: readonly number[]
}

interface Running {
  worker: Worker
  threadId: number | null
  stopping: boolean
}

/** One hook thread at a time; `set(pids)` replaces it, `set(null)` ends it. */
export class WinKeyHook {
  private current: Running | null = null

  constructor(private readonly d: WinKeyHookDeps) {}

  set(pids: readonly number[] | null): void {
    this.stop()
    if (pids !== null) this.start(pids)
  }

  private start(pids: readonly number[]): void {
    const worker = new Worker(WORKER_JS, { eval: true, workerData: { koffi: this.d.koffiPath, vks: [...(this.d.keys ?? WIN_KEYS)], pids: [...pids] } })
    const r: Running = { worker, threadId: null, stopping: false }
    worker.on('message', (m: { type: string; threadId?: number; error?: string }) => {
      if (m.type === 'ready' && typeof m.threadId === 'number') {
        r.threadId = m.threadId
        this.d.log(`stayingame: Windows key hook on (thread ${m.threadId})`)
        if (r.stopping) this.quit(r)
      } else if (m.type === 'error') this.d.problem(t('games.stay.err.hook', { error: m.error ?? '' }))
    })
    worker.on('error', (err) => this.d.problem(t('games.stay.err.hook', { error: err.message })))
    worker.on('exit', (code) => {
      if (!r.stopping) this.d.problem(t('games.stay.err.hookEnded', { code }))
      else this.d.log('stayingame: Windows key hook off')
      if (this.current === r) this.current = null
    })
    this.current = r
  }

  private stop(): void {
    const r = this.current
    this.current = null
    if (!r) return
    r.stopping = true
    if (r.threadId !== null) this.quit(r) // else: as soon as it reports ready
  }

  private quit(r: Running): void {
    try {
      this.d.postQuit(r.threadId as number)
    } catch (err) {
      this.d.problem(t('games.stay.err.hook', { error: (err as Error).message }))
      // shortcut: terminate cannot interrupt the thread while it waits in GetMessageW, so the hook may stay until Vizor
      // ends (it still only swallows the key while the game's window is in front); upgrade with a waitable quit event if seen
      void r.worker.terminate()
    }
  }
}
