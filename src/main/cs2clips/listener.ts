/**
 * cs2clips: the HTTP listener CS2's Game State Integration posts to. It binds 127.0.0.1 only (nothing
 * on the network can reach it), takes POSTs of at most 64 KB, and refuses a post without the right
 * token (401) before anything in it is used.
 */
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { readGsi, type GsiFrame } from './gsi'

export const GSI_MAX_BODY = 64 * 1024

export interface GsiListenerDeps {
  token: string
  frame: (f: GsiFrame) => void
  /** A post was refused (wrong token, not JSON): for the log. */
  refused: (reason: string) => void
}

export class GsiListener {
  private server: http.Server | null = null

  constructor(private readonly d: GsiListenerDeps) {}

  /** Listen on 127.0.0.1:port (0 = any free port, for tests). Raises when the port cannot be used. */
  async listen(port: number): Promise<number> {
    const server = http.createServer((req, res) => this.handle(req, res))
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(port, '127.0.0.1', () => {
        server.off('error', reject)
        resolve()
      })
    })
    this.server = server
    return (server.address() as AddressInfo).port
  }

  close(): void {
    this.server?.close()
    this.server = null
  }

  private handle(req: http.IncomingMessage, res: http.ServerResponse): void {
    if (req.method !== 'POST') {
      res.writeHead(405).end()
      return
    }
    const chunks: Buffer[] = []
    let size = 0
    let tooBig = false
    req.on('data', (c: Buffer) => {
      size += c.length
      if (tooBig) return
      if (size > GSI_MAX_BODY) {
        tooBig = true
        this.d.refused(`larger than ${GSI_MAX_BODY} bytes`)
        res.writeHead(413).end()
        req.destroy()
        return
      }
      chunks.push(c)
    })
    req.on('end', () => {
      if (tooBig) return
      let raw: unknown
      try {
        raw = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      } catch {
        this.d.refused('not JSON')
        res.writeHead(400).end()
        return
      }
      const r = readGsi(raw, this.d.token)
      if (!r.ok) {
        this.d.refused(r.reason)
        res.writeHead(r.reason === 'token' ? 401 : 400).end()
        return
      }
      res.writeHead(200).end()
      this.d.frame(r.frame)
    })
    req.on('error', (err) => {
      if (!tooBig) this.d.refused(`request failed: ${err.message}`)
    })
  }
}
