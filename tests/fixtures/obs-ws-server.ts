/**
 * obs: a real WebSocket server (RFC 6455, text frames only) in front of the fake OBS, so the tests run
 * Vizor's real client over a real TCP connection. Small on purpose: no extensions, no fragmentation.
 */
import http from 'node:http'
import { createHash } from 'node:crypto'
import type { AddressInfo, Socket } from 'node:net'
import type { FakeObs } from '../../src/main/obs/fake'

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'

function frame(opcode: number, payload: Buffer): Buffer {
  const len = payload.length
  const head = len < 126 ? Buffer.from([0x80 | opcode, len]) : len < 65536 ? Buffer.from([0x80 | opcode, 126, len >> 8, len & 255]) : Buffer.concat([Buffer.from([0x80 | opcode, 127]), (() => {
    const b = Buffer.alloc(8)
    b.writeBigUInt64BE(BigInt(len))
    return b
  })()])
  return Buffer.concat([head, payload])
}

export interface ObsTestServer {
  port: number
  /** Connections accepted so far. */
  accepted: number
  close(): Promise<void>
}

export async function startObsServer(fake: FakeObs, port = 0): Promise<ObsTestServer> {
  const sockets = new Set<Socket>()
  const server = http.createServer((_req, res) => {
    res.writeHead(426)
    res.end()
  })
  const info: ObsTestServer = {
    port: 0,
    accepted: 0,
    close: () =>
      new Promise<void>((resolve) => {
        for (const s of sockets) s.destroy()
        server.close(() => resolve())
      })
  }
  server.on('upgrade', (req, socket: Socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    if (!fake.running) {
      socket.destroy()
      return
    }
    info.accepted++
    const key = String(req.headers['sec-websocket-key'] ?? '')
    const accept = createHash('sha1').update(key + GUID).digest('base64')
    const wanted = String(req.headers['sec-websocket-protocol'] ?? '')
      .split(',')
      .map((p) => p.trim())
    const proto = wanted.includes('obswebsocket.json') ? 'Sec-WebSocket-Protocol: obswebsocket.json\r\n' : ''
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n${proto}\r\n`)
    let open = true
    const conn = fake.attach(
      (text) => {
        if (open) socket.write(frame(1, Buffer.from(text, 'utf8')))
      },
      (code, reason) => {
        if (!open) return
        open = false
        const body = Buffer.alloc(2 + Buffer.byteLength(reason))
        body.writeUInt16BE(code, 0)
        body.write(reason, 2)
        socket.write(frame(8, body))
        socket.end()
      }
    )
    let buf = Buffer.alloc(0)
    socket.on('data', (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk])
      for (;;) {
        if (buf.length < 2) return
        const opcode = (buf[0] as number) & 0x0f
        let len = (buf[1] as number) & 0x7f
        const masked = ((buf[1] as number) & 0x80) !== 0
        let at = 2
        if (len === 126) {
          if (buf.length < 4) return
          len = buf.readUInt16BE(2)
          at = 4
        } else if (len === 127) {
          if (buf.length < 10) return
          len = Number(buf.readBigUInt64BE(2))
          at = 10
        }
        const maskAt = at
        if (masked) at += 4
        if (buf.length < at + len) return
        const payload = Buffer.from(buf.subarray(at, at + len))
        if (masked) for (let i = 0; i < payload.length; i++) payload[i] = (payload[i] as number) ^ (buf[maskAt + (i % 4)] as number)
        buf = buf.subarray(at + len)
        if (opcode === 1) conn.receive(payload.toString('utf8'))
        else if (opcode === 9) socket.write(frame(10, payload))
        else if (opcode === 8) {
          conn.closed()
          if (open) {
            open = false
            socket.write(frame(8, payload.subarray(0, 2)))
          }
          socket.end()
          return
        }
      }
    })
    socket.on('close', () => {
      open = false
      conn.closed()
    })
  })
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', () => resolve()))
  info.port = (server.address() as AddressInfo).port
  return info
}
