/**
 * ptt: the short sound when the microphone goes on (a higher tick) and off (a lower one). Off by default.
 *
 * Played with winmm's PlaySoundW from memory, asynchronously (SND_MEMORY | SND_ASYNC | SND_NODEFAULT),
 * on the Windows default playback device: no window and no file is needed, and the main process never
 * waits for it. The two sounds are made here once (16-bit mono WAV, 70 ms) and kept, because Windows
 * reads the memory while the sound plays.
 */
import koffi from 'koffi'

const SND_ASYNC = 0x0001
const SND_NODEFAULT = 0x0002
const SND_MEMORY = 0x0004

type PlaySoundW = (sound: Buffer | null, module: null, flags: number) => number
let fn: PlaySoundW | null = null

function load(): PlaySoundW {
  if (process.platform !== 'win32') throw new Error('Sounds can only be played this way on Windows')
  if (!fn) fn = koffi.load('winmm.dll').func('int __stdcall PlaySoundW(const void *pszSound, void *hmod, uint32_t fdwSound)') as PlaySoundW
  return fn
}

/** A short sine tick with a soft start and end, as a WAV file in memory. Exported for the tests. */
export function makeTick(frequency: number, ms = 70, rate = 22050, level = 0.22): Buffer {
  const samples = Math.round((rate * ms) / 1000)
  const buf = Buffer.alloc(44 + samples * 2)
  buf.write('RIFF', 0, 'ascii')
  buf.writeUInt32LE(36 + samples * 2, 4)
  buf.write('WAVE', 8, 'ascii')
  buf.write('fmt ', 12, 'ascii')
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20) // PCM
  buf.writeUInt16LE(1, 22) // mono
  buf.writeUInt32LE(rate, 24)
  buf.writeUInt32LE(rate * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36, 'ascii')
  buf.writeUInt32LE(samples * 2, 40)
  const fade = Math.round(rate * 0.008)
  for (let i = 0; i < samples; i++) {
    const env = Math.min(1, i / fade, (samples - 1 - i) / fade)
    const v = Math.sin((2 * Math.PI * frequency * i) / rate) * level * env
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2)
  }
  return buf
}

const TALK = makeTick(880)
const MUTE = makeTick(520)

/** Play the cue. Raises when Windows refused to play it. */
export function playCue(kind: 'talk' | 'mute'): void {
  if (load()(kind === 'talk' ? TALK : MUTE, null, SND_MEMORY | SND_ASYNC | SND_NODEFAULT) === 0) throw new Error('Windows did not play the push-to-talk sound')
}
