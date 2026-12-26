import { describe, expect, it } from 'vitest'
import { buildDiagnostics, tailLines } from '../src/main/doctor/diagnostics'
import { createRedactor } from '../src/main/doctor/redact'
import type { DoctorReport } from '../src/shared/doctor'

const redact = createRedactor({ userName: 'Fadi', homeDir: 'C:\\Users\\Fadi', computerName: 'FADI-PC' })

describe('redaction', () => {
  it('replaces the home folder in every slash style and case', () => {
    expect(redact('C:\\Users\\Fadi\\AppData\\Roaming\\vizor\\data.json')).toBe('%USERPROFILE%\\AppData\\Roaming\\vizor\\data.json')
    expect(redact('c:/users/fadi/Documents')).toBe('%USERPROFILE%/Documents')
    expect(redact('{"p":"C:\\\\Users\\\\Fadi\\\\x"}')).toBe('{"p":"%USERPROFILE%\\\\x"}')
  })

  it('hides other profile names under C:\\Users', () => {
    expect(redact('C:\\Users\\Sister\\Desktop\\a.txt')).toBe('C:\\Users\\<user>\\Desktop\\a.txt')
    expect(redact("C:\\Users\\Anna O'Neil\\Desktop\\a.txt")).toBe('C:\\Users\\<user>\\Desktop\\a.txt')
  })

  it('keeps public and system folders', () => {
    expect(redact('C:\\Users\\Public\\Documents')).toBe('C:\\Users\\Public\\Documents')
    expect(redact('C:\\Program Files\\PresentMon\\PresentMon.exe')).toBe('C:\\Program Files\\PresentMon\\PresentMon.exe')
  })

  it('replaces the user name as a word, not inside other words', () => {
    expect(redact('Hello Fadi, owner=fadi')).toBe('Hello <user>, owner=<user>')
    expect(redact('Fadiloop stays')).toBe('Fadiloop stays')
  })

  it('replaces the computer name', () => {
    expect(redact('host FADI-PC answered')).toBe('host <pc> answered')
  })

  it('masks tokens: long hex, base64, bearer and key=value secrets', () => {
    const hex = 'a1b2c3d4'.repeat(8)
    expect(redact(`session token ${hex} sent`)).not.toContain(hex)
    const b64 = 'Zm9vYmFyQmF6UXV4MTIzNDU2Nzg5MEFCQ0RFRkdISUo='
    expect(redact(`blob ${b64}`)).not.toContain(b64)
    expect(redact('Authorization: Bearer abcDEF123456')).toBe('Authorization: Bearer <secret>')
    expect(redact('{"password":"hunter2","token": "xyz"}')).toBe('{"password":"<secret>","token": "<secret>"}')
    expect(redact('api_key=abc123')).toBe('api_key=<secret>')
  })

  it('masks e-mail addresses', () => {
    expect(redact('contact me@example.com now')).toBe('contact <email> now')
    expect(redact('to=anna@x.com%2Cbob@y.com')).toBe('to=<email><email>')
  })

  it('leaves normal log text alone', () => {
    const line = '12:00:01 [app] helper connected, winws pid 4321, bypass profile roblox started'
    expect(redact(line)).toBe(line)
    expect(redact('binaries/windows-x86_64/winws.exe')).toBe('binaries/windows-x86_64/winws.exe')
  })

  it('a short user name is not replaced everywhere', () => {
    const r = createRedactor({ userName: 'Al', homeDir: 'C:\\Users\\Al', computerName: null })
    expect(r('Alpha Al C:\\Users\\Al\\x')).toBe('Alpha Al %USERPROFILE%\\x')
  })
})

describe('redaction of a report that may be posted in public', () => {
  const pub = createRedactor({ userName: 'Al', homeDir: 'C:\\Users\\Al', computerName: 'AL-PC', forPublic: true })

  it.each([
    ['folder set to D:\\Anna Smith\\My backups', 'folder set to D:\\<folder>'],
    ['folder set to D:\\Anna Smith', 'folder set to D:\\<folder>'],
    ['started "D:\\Al\\Games\\game.exe" (PID 4)', 'started "D:\\<folder>\\game.exe" (PID 4)'],
    ['{"p":"D:\\\\Anna\\\\clips\\\\anna.mp4"}', '{"p":"D:\\<folder>"}'],
    ['zapret-dir=D:\\Anna Smith zapret-pin=0123456789ab...', 'zapret-dir=D:\\<folder>'],
    ['zapret-dir="D:\\Anna Smith" zapret-pin=0123456789ab...', 'zapret-dir="D:\\<folder>" zapret-pin=0123456789ab...'],
    ['kept D:\\Anna Smith (at 10:30)', 'kept D:\\<folder> (at 10:30)'],
    ['kept D:\\Anna Smith size=5:30', 'kept D:\\<folder> size=5:30'],
    ['tools: "D:\\Anna Smith" read from the disk index', 'tools: "D:\\<folder>" read from the disk index'],
    ['ENOENT: scandir \'D:\\Anna\'s old files\' again', 'ENOENT: scandir \'D:\\<folder>\' again'],
    ['EPERM: rename \'D:\\Anna Smith\\my a.json\' -> \'D:\\Anna Smith\\b c\'', 'EPERM: rename \'D:\\<folder>\' -> \'D:\\<folder>\''],
    ['scandir \'C:\\Users\\Anna Smith\' failed', 'scandir \'C:\\Users\\<user>\' failed'],
    ['started in "C:\\Users\\Anna Smith" now', 'started in "C:\\Users\\<user>" now'],
    ['autobackup: folder set to D:\\Anna J. Smith', 'autobackup: folder set to D:\\<folder>'],
    ['backup: written to D:\\copies\\Anna Smith.json (3 files)', 'backup: written to D:\\<folder> (3 files)'],
    ['D:\\Al\\game.exe started, D:\\Al\\b.json too', 'D:\\<folder>\\game.exe started, D:\\<folder>\\b.json too'],
    ['read "\\\\NAS\\media\\Anna Smith" again', 'read "<network share>" again'],
    ['clips go to \\\\NAS\\media\\Anna Smith', 'clips go to <network share>'],
    ['mic: started (input Kulaklık (Mehmet Ali Yılmaz adl)', 'mic: started (input Kulaklık (<name>)'],
    ['mic: started (input Headphones (Christopher Anderso)', 'mic: started (input Headphones (<name>)'],
    ['mic: started (input Kulaklık (Mehmet Ali Yılmaz adl, output Kulaklık (Mehmet Ali Yılmaz adl)', 'mic: started (input Kulaklık (<name>, output Kulaklık (<name>)'],
    ['mic: started (input Headset (Christopher Anderson S, output Headphones (Christopher Anderso)', 'mic: started (input Headset (<name>, output Headphones (<name>)'],
    ['mic: started (output Headset (Headphones (Anna Smith)', 'mic: started (output Headset (<name>)'],
    ['mic: no sound from Headset (Christopher Anderson S for 12 s while running', 'mic: no sound from Headset (<name> for 12 s while running'],
    ['mic: not plugged in yet: Headset (Christopher Anderson S. Microphone processing starts', 'mic: not plugged in yet: Headset (<name>. Microphone processing starts'],
    ['Windows can’t open Headset (Christopher Anderson S for apps', 'Windows can’t open Headset (<name> for apps'],
    ['Windows, Headset (Christopher Anderson S cihazını uygulamalar için açamıyor', 'Windows, Headset (<name> cihazını uygulamalar için açamıyor'],
    ['muting Kulaklıklı Mikrofon (Mehmet Ali (reason)', 'muting Kulaklıklı Mikrofon (<name> (reason)'],
    ['started D:\\Al\\GAME.EXE (PID 3)', 'started D:\\<folder>\\GAME.EXE (PID 3)'],
    ['could not read D:\\clips\\Anna Smith: EPERM', 'could not read D:\\<folder>: EPERM'],
    ['mic: started (input Headphones (Anna Smith\'s AirPo)', 'mic: started (input Headphones (<name>\'s AirPo)'],
    ['Kulaklık (Anna Smith adlı kullan', 'Kulaklık (<name> adlı kullan'],
    ['clip saved: \\\\NAS-ANNA\\media\\Anna Smith\\a.mp4', 'clip saved: <network share>'],
    ['input Headset (Anna Smith\'s AirPods Hands-Free)', 'input Headset (<name>\'s AirPods Hands-Free)'],
    ['muting Anna’nın Galaxy Buds2', 'muting <name>’nın Galaxy Buds2'],
    ['Kulaklık (Anna adlı kullanıcının AirPods\'u)', 'Kulaklık (<name> adlı kullanıcının AirPods\'u)'],
    ['connect to ws://192.168.1.20:4455 failed', 'connect to ws://<ip>:4455 failed'],
    ['connect to ws://annas-laptop:4455 failed: getaddrinfo ENOTFOUND annas-laptop', 'connect to ws://<host>:4455 failed: getaddrinfo ENOTFOUND <host>'],
    ['router fe80::1c2b:3a4d, 2a02:ff0:12:3:4:5:6:7, a1:b2:c3:d4:e5:f6', 'router <ip>, <ip>, <address>'],
    ['BTHENUM\\DEV_A1B2C3D4E5F6\\7&1a2b&0&A1B2C3D4E5F6_C00000000', 'BTHENUM\\DEV_<address>\\7&1a2b&0&<address>_C00000000'],
    ['power saving off for USB\\VID_046D&PID_0AAA\\0123SERIAL: done', 'power saving off for USB\\VID_046D&PID_0AAA\\<serial>: done']
  ])('%s', (text, masked) => {
    expect(pub(text)).toBe(masked)
  })

  it.each([
    'C:\\Program Files (x86)\\Steam\\steam.exe and C:\\Windows\\System32\\wpr.exe',
    'D:\\SteamLibrary\\steamapps\\common\\Rust\\Rust.exe',
    'C: has 80.0 GB free.',
    'mic: no sound from Microphone (Realtek High Definition Audio) or Headset (2- HyperX Cloud II Wireless Game Audio) yet',
    'mic: started (input Microphone (Realtek(R) Audio), output Speakers (USB Audio Device))',
    '%USERPROFILE%\\AppData\\Roaming\\vizor\\helper.log',
    'connect to ws://127.0.0.1:4455 failed: connect ECONNREFUSED 127.0.0.1:4455',
    'getaddrinfo ENOTFOUND api.github.com',
    '2026-12-26T10:05:00.000Z [app pid=12] listening on the pipe \\\\.\\pipe\\vizor',
    'USB\\VID_046D&PID_0AAA&MI_00\\7&1a2b3c&0&0000',
    'power plan 381b4222-f694-41f0-9685-ff5bb260df2e, Windows 10.0.26340, driver 32.0.15.6094',
    'Vizor\'s window, Windows\'un ses ayarları, "Vizor\'un" motoru'
  ])('keeps %s', (text) => {
    expect(pub(text)).toBe(text)
  })

  it('a long unbroken token does not freeze the app', () => {
    for (const text of ['a'.repeat(300_000), 'a.'.repeat(150_000), 'D:\\'.repeat(100_000), "'D:\\".repeat(75_000), "(a'".repeat(100_000), '\\\\a\\'.repeat(75_000), 'headset ('.repeat(35_000), 'headset '.repeat(37_000), 'mikrofon'.repeat(37_000), 'D:\\a .'.repeat(45_000)]) {
      const from = performance.now()
      pub(text)
      expect(performance.now() - from, text.slice(0, 6)).toBeLessThan(3000)
    }
  })

  it('leaves the other reports as they were: the ISP report needs its addresses', () => {
    expect(redact('copied C:\\Users\\Anna to "E:\\x"')).toBe('copied C:\\Users\\<user> to "E:\\x"')
    expect(redact('hop 192.168.1.1 D:\\Games\\a.exe')).toBe('hop 192.168.1.1 D:\\Games\\a.exe')
  })
})

describe('tailLines', () => {
  it('keeps the last N lines and drops a trailing empty line', () => {
    expect(tailLines('a\r\nb\r\nc\r\nd\r\n', 2)).toEqual(['c', 'd'])
    expect(tailLines('', 5)).toEqual([])
  })
})

const report: DoctorReport = {
  at: '2026-10-13T10:00:00.000Z',
  appVersion: '0.1.0',
  safeMode: false,
  counts: { pass: 1, warn: 1, fail: 0 },
  restoreStaged: false,
  checks: [
    { id: 'a', group: 'system', title: 'Free space', status: 'pass', detail: 'C: has 80.0 GB free.', todo: null },
    { id: 'b', group: 'data', title: 'data.json', status: 'warn', detail: 'file is at C:\\Users\\Fadi\\AppData\\Roaming\\x\\data.json', todo: 'Do the thing.' }
  ]
}

describe('the report text', () => {
  const text = buildDiagnostics({
    report,
    env: { appName: 'Vizor', electron: '44.0.0', node: '24.0.0', os: 'Windows_NT 10.0.26300', arch: 'x64' },
    log: { lines: ['12:00 token=abc123secret ok', 'C:\\Users\\Fadi\\x started'], lineLimit: 200, source: 'helper.log' },
    now: new Date('2026-10-13T10:05:00Z'),
    redact
  })

  it('has versions, check results and the log tail', () => {
    expect(text).toContain('Vizor diagnostics')
    expect(text).toContain('App version: 0.1.0')
    expect(text).toContain('Electron: 44.0.0')
    expect(text).toContain('[PASS] Free space')
    expect(text).toContain('[WARN] data.json')
    expect(text).toContain('Do the thing.')
    expect(text).toContain('Log (helper.log')
  })

  it('contains no user name, profile path or secret', () => {
    expect(text).not.toMatch(/Fadi/i)
    expect(text).not.toContain('abc123secret')
    expect(text).toContain('%USERPROFILE%')
  })

  it('says it was not uploaded anywhere', () => {
    expect(text).toMatch(/not (been )?(sent|uploaded)|nothing was uploaded|never uploaded/i)
  })
})
