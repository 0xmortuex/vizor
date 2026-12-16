/**
 * The helper's real pipe client (koffi, overlapped I/O) against a real named pipe on this PC, served by this
 * test process: who serves it, two-way traffic with a write while a read is waiting, and both ways of closing.
 * Also reads real folder permissions. Needs no admin rights and changes nothing on the system.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { openPipe, processImagePath, sameExePath } from '../src/helper/pipe-client'
import { readSddl, sddlWriter } from '../src/main/helper/folder-acl'

const pipeName = (): string => `\\\\.\\pipe\\vizor-pipe-real-${crypto.randomBytes(6).toString('hex')}`

function serve(onSocket: (s: net.Socket) => void): Promise<{ pipe: string; close: () => Promise<void> }> {
  const pipe = pipeName()
  const sockets: net.Socket[] = []
  const server = net.createServer((s) => {
    sockets.push(s)
    s.on('error', () => undefined)
    onSocket(s)
  })
  return new Promise((resolve) =>
    server.listen(pipe, () =>
      resolve({
        pipe,
        close: () =>
          new Promise<void>((r) => {
            for (const s of sockets) s.destroy()
            server.close(() => r())
          })
      })
    )
  )
}

describe('real pipe client', () => {
  it('names this process as the server, and its exe as process.execPath', async () => {
    const app = await serve(() => undefined)
    const { stream, serverPid } = openPipe(app.pipe)
    expect(serverPid).toBe(process.pid)
    expect(sameExePath(processImagePath(serverPid), process.execPath)).toBe(true)
    stream.destroy()
    await new Promise((r) => stream.once('close', r))
    await app.close()
  })

  it('writes while a read is waiting, and reads what the server sends later', async () => {
    const app = await serve((s) => {
      s.setEncoding('utf8')
      let buf = ''
      s.on('data', (d: string) => {
        buf += d
        for (;;) {
          const i = buf.indexOf('\n')
          if (i < 0) break
          const line = buf.slice(0, i)
          buf = buf.slice(i + 1)
          setTimeout(() => s.write(`pong:${line}\n`), 150) // answer later, so the client's read is pending meanwhile
        }
      })
      setTimeout(() => s.write('event\n'), 400)
    })
    const { stream } = openPipe(app.pipe)
    stream.setEncoding('utf8')
    let got = ''
    stream.on('data', (d: string) => (got += d))
    const writeDone = (text: string): Promise<number> => {
      const t0 = Date.now()
      return new Promise((resolve, reject) => stream.write(text, (err) => (err ? reject(err) : resolve(Date.now() - t0))))
    }
    await new Promise((r) => setTimeout(r, 50)) // the read is now waiting
    expect(await writeDone('a\n')).toBeLessThan(100) // not held up by the waiting read
    expect(await writeDone(`${'x'.repeat(200_000)}\n`)).toBeLessThan(5000) // bigger than the pipe buffer
    await expect.poll(() => got.split('\n').filter(Boolean).sort()).toEqual(['event', 'pong:a', `pong:${'x'.repeat(200_000)}`].sort())
    stream.destroy()
    await new Promise((r) => stream.once('close', r))
    await app.close()
  })

  it('ends when the server closes, and closes cleanly when destroyed with a read waiting', async () => {
    let serverSide: net.Socket | null = null
    const app = await serve((s) => (serverSide = s))
    const a = openPipe(app.pipe)
    a.stream.resume()
    await expect.poll(() => serverSide).not.toBeNull()
    const closed = new Promise((r) => a.stream.once('close', r))
    ;(serverSide as unknown as net.Socket).destroy()
    await closed

    const b = openPipe(app.pipe)
    b.stream.resume()
    await new Promise((r) => setTimeout(r, 50))
    const bClosed = new Promise((r) => b.stream.once('close', r))
    b.stream.destroy()
    await bClosed
    await app.close()
  })

  it('reports ENOENT for a pipe that does not exist', () => {
    let code: string | undefined
    try {
      openPipe(pipeName())
    } catch (err) {
      code = (err as NodeJS.ErrnoException).code
    }
    expect(code).toBe('ENOENT')
  })
})

describe('real folder permissions', () => {
  it('a folder of the user (temp) is writable by normal programs; the Windows folder is not', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-acl-'))
    try {
      expect(sddlWriter(readSddl(dir))).not.toBeNull()
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
    const windir = process.env['SystemRoot'] ?? 'C:\\Windows'
    expect(sddlWriter(readSddl(path.join(windir, 'System32', 'whoami.exe')))).toBeNull()
  })

  it('a missing path cannot be read (and so counts as writable)', () => {
    expect(() => readSddl(path.join(os.tmpdir(), `vizor-missing-${crypto.randomBytes(4).toString('hex')}`))).toThrow(/could not read the permissions/)
  })
})
