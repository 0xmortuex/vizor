/**
 * Runs a JavaScript mic engine (the safe-mode fake, LaunchSpec.script) in an Electron utility process, so
 * the app never starts its own exe as plain Node: the packaged build has the RunAsNode fuse off.
 * A utility process has no stdin: each line the manager writes goes over postMessage as a string, and
 * the end of stdin as { end: true } (tests/fixtures/fake-mic-engine.mjs reads both). stdout and stderr are
 * real pipes, so the manager reads them as before.
 */
import { EventEmitter } from 'node:events'
import { Writable, type Readable } from 'node:stream'
import { utilityProcess } from 'electron'
import type { EngineChild, LaunchSpec } from './engine-manager'

export function forkScriptEngine(spec: LaunchSpec): EngineChild {
  const [modulePath, ...args] = spec.args
  if (!spec.script || modulePath === undefined) throw new Error('not a script engine launch')
  const child = utilityProcess.fork(modulePath, args, { stdio: 'pipe', env: spec.env ?? process.env, serviceName: 'Vizor mic engine (script)' })
  const events = new EventEmitter()
  const stdin = new Writable({
    decodeStrings: false,
    write(chunk: string | Buffer, _encoding, done) {
      try {
        child.postMessage(chunk.toString())
        done()
      } catch (err) {
        done(err as Error)
      }
    },
    final(done) {
      try {
        child.postMessage({ end: true })
        done()
      } catch (err) {
        done(err as Error)
      }
    }
  })
  child.on('exit', (code) => events.emit('exit', code, null))
  child.on('error', (type, location) => events.emit('error', new Error(`${type} at ${location}`)))
  const engine = {
    get pid() {
      return child.pid
    },
    stdin,
    stdout: child.stdout as Readable | null,
    stderr: child.stderr as Readable | null,
    on(event: string, listener: (...a: any[]) => void) { // eslint-disable-line @typescript-eslint/no-explicit-any -- typed by EngineChild
      events.on(event, listener)
      return engine
    },
    kill: () => child.kill()
  }
  return engine as EngineChild
}
